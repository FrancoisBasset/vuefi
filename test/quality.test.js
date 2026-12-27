import fs from 'node:fs/promises'
import path from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import { scratch, preview } from './support.js'
import { ffmpeg, makeFilm } from './film.js'
import { compile } from '../src/compiler/index.js'
import { convert, identify } from '../src/media/convert.js'
import { profile, videoSize } from '../src/media/profile.js'

test('quality presets preserve orientation, pixel aspect and source dimensions', () => {
  const landscape = { width: 1920, height: 1080 }
  const portrait = { ...landscape, side_data_list: [{ rotation: -90 }] }
  for (const [quality, width, height] of [
    ['compact', 320, 180],
    ['standard', 480, 270],
    ['high', 800, 450],
    ['hd', 1280, 720]
  ]) {
    assert.deepEqual(videoSize(landscape, quality), { width, height })
    assert.deepEqual(videoSize(portrait, quality), { width: height, height: width })
  }
  assert.deepEqual(videoSize({ width: 192, height: 108 }, 'hd'), { width: 192, height: 108 })
  assert.deepEqual(videoSize({ width: 144, height: 108, sample_aspect_ratio: '4:3' }, 'hd'), {
    width: 192,
    height: 108
  })
  assert.throws(() => videoSize({ ...landscape, tags: { rotate: 45 } }, 'standard'), /quarter turns/)
  assert.throws(() => profile({ fps: 51 }), /fps/)
})
async function wide(dir) {
  await ffmpeg(dir, [
    '-f',
    'lavfi',
    '-i',
    'color=red:s=160x96:r=24:d=1,drawbox=x=80:w=80:h=96:color=blue:t=fill,setsar=2/1',
    '-threads',
    '1',
    '-c:v',
    'mpeg4',
    'wide.mp4'
  ])
}
test('rotated anamorphic video reports its decoded size on the first frame and when removed', async (t) => {
  const dir = await scratch(
    t,
    `
    <script setup>
    const camera=ref(null)
    const show=ref(true)
    </script>
    <template><main>
      <output>{{ camera.videoWidth }}x{{ camera.videoHeight }} @{{ camera.frameRate }}</output>
      <video id="v" ref="camera" v-if="show" src="./portrait.mp4" quality="high" fps="25" storage="external"/>
      <button @click="show=!show">Toggle</button>
    </main></template>`
  )
  await wide(dir)
  await ffmpeg(dir, ['-display_rotation:v:0', '90', '-i', 'wide.mp4', '-c', 'copy', 'portrait.mp4'])
  const ui = await preview(dir, 640, 480)
  assert.ok(ui.find('96x320 @25'), ui.texts())
  const { x, y, w, h } = ui.id('v')
  const color = (y) => ui.rgb[y * 640 + x + (w >> 1)]
  assert.equal(color(y + 10), 0xff)
  assert.equal(color(y + h - 10), 0xff0000)
  ui.click('Toggle')
  assert.ok(ui.find('0x0 @0'))
  ui.click('Toggle')
  assert.ok(ui.find('96x320 @25'))
})
test('presentation timestamps preserve delayed audio and video in both directions', async (t) => {
  const dir = await scratch(t)
  await wide(dir)
  for (const [name, delayAudio] of [
    ['sound.mov', true],
    ['video.mov', false]
  ]) {
    const video = ['-i', 'wide.mp4']
    const sound = ['-f', 'lavfi', '-i', 'sine=frequency=600:sample_rate=48000:duration=1']
    await ffmpeg(dir, [
      ...(delayAudio ? [] : ['-itsoffset', '0.25']),
      ...video,
      ...(delayAudio ? ['-itsoffset', '0.4'] : []),
      ...sound,
      '-map',
      '0:v:0',
      '-map',
      '1:a:0',
      '-c:v',
      'copy',
      '-c:a',
      'pcm_s16le',
      name
    ])
    const info = identify(path.join(dir, name), true)
    const clip = await convert(info)
    assert.equal(clip.duration, delayAudio ? 1400 : 1250)
    const firstSound = clip.data.subarray(0, clip.samples * 4).findIndex((b) => b !== 0)
    assert.ok(firstSound >= 0)
    assert.ok(Math.abs((delayAudio ? 400 : 0) - firstSound / 192) < 1)
    const jpeg = await convert({ ...info, compression: 'jpeg' })
    assert.deepEqual(jpeg.data.subarray(0, jpeg.samples * 4), clip.data.subarray(0, clip.samples * 4))
    assert.equal(jpeg.duration, clip.duration)
    assert.equal(jpeg.offsets.length, clip.offsets.length)
    if (!delayAudio) {
      assert.ok(jpeg.offsets.slice(0, 6).every((offset) => offset === jpeg.offsets[0]))
      assert.ok(jpeg.offsets[6] > jpeg.offsets[0])
    }
  }
  await fs.writeFile(
    path.join(dir, 'App.vue'),
    `
    <script setup>const audioFirst=ref(false)
    const v=ref(null)</script>
    <template><main>
      <p>{{ v.durationMs }} ms</p>
      <video id="v" ref="v" autoplay storage="external" :src="audioFirst ? './video.mov' : './sound.mov'"/>
      <button @click="audioFirst=true">Next</button>
    </main></template>`
  )
  const ui = await preview(dir, 640, 480)
  const { x, y } = ui.id('v')
  const firstPixel = () => ui.rgb[(y + 2) * 640 + x + 2]
  function sound() {
    const address = ui.app.pcm(480, 0)
    return address && Math.max(...new Int16Array(ui.app.memory.buffer, address, 960))
  }
  assert.ok(ui.find('1400 ms'))
  assert.equal(firstPixel(), 0xff0000)
  assert.equal(sound(), 0)
  ui.app.advance(420)
  assert.ok(sound() > 500)
  ui.click('Next')
  assert.ok(ui.find('1250 ms'))
  assert.equal(firstPixel(), 0)
  assert.ok(sound() > 500)
  ui.app.advance(260)
  assert.equal(firstPixel(), 0xff0000)
})
test('video options are validated before conversion and frame capacity follows the selected sources', async (t) => {
  const dir = await scratch(t)
  await makeFilm(dir)
  const put = (tag) => fs.writeFile(path.join(dir, 'App.vue'), '<template>' + tag + '</template>')
  for (const [source, message] of [
    ['<video src="./clip.mp4" quality="max"/>', /quality/],
    ['<video src="./clip.mp4" fps="0"/>', /fps/],
    ['<video src="./clip.mp4" fps="23.98"/>', /fps/],
    ['<audio src="./clip.mp4" quality="compact"/>', /video/],
    ['<video :file="\'\'" fps="24"/>', /video/]
  ]) {
    await put(source)
    assert.throws(
      () => compile(dir),
      (e) => e.line === 1 && message.test(e.message)
    )
  }
  await put('<video src="./clip.mp4" quality="hd" fps="50"/>')
  assert.match(compile(dir).body, /#define VIDEO_CAPACITY 14400\n/)
  await put('<video :file="\'\'"/>')
  assert.match(compile(dir).body, /#define VIDEO_CAPACITY 2073600\n/)
  await put('<main><video src="./clip.mp4" fps="25"/><video src="./clip.mp4" fps="30"/></main>')
  assert.equal(compile(dir).clips.size, 2)
})
