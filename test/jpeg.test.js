import fs from 'node:fs/promises'
import path from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import { scratch, preview } from './support.js'
import { ffmpeg, makeFilm } from './film.js'
import { compile } from '../src/compiler/index.js'
import { convert, identify, packMedia } from '../src/media/convert.js'
import { jpegFrames } from '../src/media/jpeg.js'

test('image2pipe split markers, embedded thumbnails, restart markers and short reads', () => {
  const frame = Buffer.from('ffd8ffe00008ffd8ff00ffd9ffda000246ff0036ffd77fffd9', 'hex')
  const many = Buffer.concat(Array(9).fill(frame))
  for (let size = 1; size <= many.length; size++) {
    let count = 0
    const stream = jpegFrames(frame.length * 2 + 11, (data) => {
      assert.deepEqual(data, frame)
      count++
    })
    for (let i = 0; i < many.length; i += size) stream.write(many.subarray(i, i + size))
    stream.end()
    assert.equal(count, 9)
  }
  for (const hex of ['00', 'ff0000', 'ffd8ffd9', 'ffd8ffdb0001', 'ffd8ffda0002ffd8']) {
    assert.throws(() => jpegFrames(100, assert.fail).write(Buffer.from(hex, 'hex')), /Invalid/)
  }
  assert.throws(() => jpegFrames(12, assert.fail).write(frame), /limit/)
  const short = jpegFrames(128, assert.fail)
  short.write(frame.subarray(0, -1))
  assert.throws(() => short.end(), /Truncated/)
})

test('JPEG is opt-in and does not change the default source, duration or PCM samples', async (t) => {
  const dir = await scratch(t)
  await makeFilm(dir)
  const file = path.join(dir, 'clip.mp4')
  const plain = identify(file, true)
  const media = identify(file, true, { compression: 'jpeg' })
  const [a, b] = await Promise.all([convert(plain), convert(media)])
  assert.equal(b.duration, a.duration)
  assert.equal(a.samples, b.samples)
  assert.deepEqual(a.data.subarray(0, 4 * a.samples), b.data.subarray(0, 4 * b.samples))
  assert.equal(a.offsets.length, b.offsets.length)
  assert.equal(b.offsets.length, 48)
  assert.ok(new Set(b.offsets).size < 48, 'repeated frames should share storage')
  assert.ok(b.offsets.every((n) => !(n & 1) && b.data.readUInt16BE(n) === 0xffd8))
  assert.equal(packMedia(media, b).toString('ascii', 0, 4), 'VFM3')
  assert.equal(compile(dir).wuffs, false)
  const app = (tag) => fs.writeFile(path.join(dir, 'App.vue'), '<template>' + tag + '</template>')
  await app('<main><video src="./clip.mp4"/><video src="./clip.mp4" compression="jpeg"/></main>')
  const build = compile(dir)
  assert.equal(build.clips.size, 2)
  assert.match(build.body, /#define USE_MJPEG 1/)
  for (const tag of [
    '<video compression="invalid" src="./clip.mp4"/>',
    '<video compression src="./clip.mp4"/>',
    '<video compression="jpeg" :file="\'\'"/>',
    '<audio src="./clip.mp4" compression="jpeg"/>'
  ]) {
    await app(tag)
    assert.throws(
      () => compile(dir),
      (e) => e.line === 1 && /compression/.test(e.message)
    )
  }
})

test('embedded and file-backed JPEG match during random seeks and looping, including odd image sizes', async (t) => {
  const dir = await scratch(t)
  await ffmpeg(dir, [
    '-f',
    'lavfi',
    '-i',
    'testsrc=size=191x107:rate=10:duration=1',
    '-threads',
    '1',
    '-c:v',
    'png',
    'detail.mov'
  ])
  const info = identify(path.join(dir, 'detail.mov'), true, { compression: 'jpeg', fps: 10 })
  const clip = await convert(info)
  const file = packMedia(info, clip)
  await fs.writeFile(path.join(dir, 'detail.vfm'), file)
  await fs.writeFile(path.join(dir, 'frames.mjpg'), clip.data)
  await ffmpeg(dir, [
    '-f',
    'mjpeg',
    '-i',
    'frames.mjpg',
    '-vf',
    'scale=iw:ih:flags=neighbor:in_range=pc:out_range=pc',
    '-threads',
    '1',
    '-pix_fmt',
    'rgb24',
    '-f',
    'rawvideo',
    'reference.rgb'
  ])
  const ref = await fs.readFile(path.join(dir, 'reference.rgb'))
  const w = 191,
    h = 107
  assert.equal(ref.length, w * h * 3 * 10)
  await fs.writeFile(
    path.join(dir, 'App.vue'),
    `<script setup>
  const a=ref(null)
  const b=ref(null)
  function seek(t){a.value.seekMs(t);b.value.seekMs(t)}
  </script>
  <template><main>
  <link rel="attachment" href="./detail.vfm"/>
  <video id="left" ref="a" autoplay loop src="./detail.mov" storage="embedded" fps="10" compression="jpeg"/>
  <video id="right" ref="b" autoplay loop :file="'\\\\EFI\\\\DETAIL.VFM'"/>
  <p>{{a.currentFrame}} / {{b.currentFrame}} · {{a.error}}{{b.error}}</p>
  <button @click="seek(800)">Forward</button><button @click="seek(200)">Back</button>
  </main></template>`
  )
  const ui = await preview(dir, 640, 480)
  const left = ui.id('left'),
    right = ui.id('right')
  for (const box of [left, right]) assert.deepEqual([box.w, box.h], [w, h])
  function check(frame) {
    assert.ok(ui.find(frame + ' / ' + frame + ' ·'), ui.texts())
    let error = 0,
      i = frame * w * h * 3
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const c = ui.rgb[(left.y + y) * 640 + left.x + x]
        assert.equal(c, ui.rgb[(right.y + y) * 640 + right.x + x])
        for (const shift of [16, 8, 0]) error += Math.abs(((c >> shift) & 255) - ref[i++])
      }
    const mae = error / (w * h * 3)
    assert.ok(mae < 7, 'mean absolute channel difference ' + mae)
  }
  check(0)
  for (let n = 1; n < 12; n++) {
    ui.app.advance(100)
    check(n % 10)
  }
  ui.click('Forward')
  check(8)
  ui.click('Back')
  check(2)
})

test('a bad JPEG packet or directory cannot prevent reopening the next VFM', async (t) => {
  const dir = await scratch(t)
  await makeFilm(dir)
  const m = identify(path.join(dir, 'clip.mp4'), true, { compression: 'jpeg' })
  const clip = await convert(m)
  const pristine = packMedia(m, clip)
  const payload = 32 + clip.offsets.length * 4
  const start = payload + clip.offsets[0]
  const end = payload + clip.offsets.find((p) => p > clip.offsets[0])
  const cases = {
    valid: () => {},
    odd: (d) => d.writeUInt32LE(clip.offsets[1] + 1, 36),
    size: (d) => d.writeUInt32LE(m.width - 1, 8),
    first: (d) => (d[start + 1] = 0),
    last: (d) => (d[end - 2] = 0),
    body: (d) => d.fill(0, start + 2, end - 2)
  }
  for (const [name, mutate] of Object.entries(cases)) {
    const data = Buffer.from(pristine)
    mutate(data)
    await fs.writeFile(path.join(dir, name + '.vfm'), data)
  }
  const names = Object.keys(cases)
  const file = (name) => '\\\\EFI\\\\' + name.toUpperCase() + '.VFM'
  await fs.writeFile(
    path.join(dir, 'App.vue'),
    `<script setup>
  const file=ref('${file('valid')}')
  const v=ref(null)
  const errors=ref(0)
  </script><template><main>
  ${names.map((n) => `<link rel="attachment" href="./${n}.vfm"/>`).join('')}
  <video ref="v" :file="file" @error="errors++"/>
  <p>{{errors}} {{v.error}} / {{v.durationMs}}</p>
  ${names.map((n) => `<button @click="file='${file(n)}'">${n}</button>`).join('')}
  </main></template>`
  )
  const ui = await preview(dir)
  for (const [i, n] of names.entries()) {
    if (!i) continue
    ui.click(n)
    ui.app.advance(20)
    assert.ok(ui.find(i + (n === 'odd' ? ' Invalid VFM media / 0' : ' Media read failed / 2000')), ui.texts())
    ui.click('valid')
    assert.ok(ui.find(i + ' / 2000') && ui.rgb.includes(0xff0000), ui.texts())
  }
})

test('a sound-only reader can mix VFM3 PCM without linking JPEG', async (t) => {
  const dir = await scratch(t)
  await makeFilm(dir)
  const info = identify(path.join(dir, 'clip.mp4'), true, { compression: 'jpeg' })
  const clip = await convert(info)
  await fs.writeFile(path.join(dir, 'clip.vfm'), packMedia(info, clip))
  await fs.writeFile(
    path.join(dir, 'App.vue'),
    `<script setup>const a=ref(null)</script>
  <template><main>
    <link rel="attachment" href="./clip.vfm"/>
    <audio ref="a" :file="'\\\\EFI\\\\CLIP.VFM'" autoplay/>
    <p>{{a.error}} Duration {{a.durationMs}}</p>
  </main></template>`
  )
  assert.equal(compile(dir).wuffs, false)
  const ui = await preview(dir)
  assert.ok(ui.find('Duration 2000'), ui.texts())
  const out = ui.app.pcm(480, 0)
  assert.ok(out)
  const samples = new Int16Array(ui.app.memory.buffer, out, 960)
  assert.ok(Math.max(...samples) > 500)
})
