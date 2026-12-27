import fs from 'node:fs/promises'
import path from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from '../src/build.js'
import { manifest, planMovie, partSize } from '../src/media/parts.js'
import { planISO } from '../src/media/iso.js'
import { writePayload } from '../src/media/extent.js'
import { encodeMovie, exportMovie } from '../src/media/film.js'
import { identify } from '../src/media/convert.js'
import { example, preview, scratch } from './support.js'
import { makeLongMovie, makeLargeFilm } from './large-film.js'
import { ffmpeg } from './film.js'

test('two hours · AAC at 1:05:00 and video frame 71999 stay on their original timeline', async (t) => {
  const dir = await scratch(t)
  await makeLongMovie(dir)
  const ui = await preview(dir, 800, 600)
  assert.equal(ui.id('info').text, '0 / 72000 · 7200000 ms')
  ui.tap('mark')
  assert.equal(ui.id('clock').text, '3900000')
  ui.app.advance(100)
  assert.equal(ui.id('info').text, '39001 / 72000 · 7200000 ms')
  const ptr = ui.app.pcm(4096, 0)
  assert.ok(ptr)
  const pcm = new Int16Array(ui.app.memory.buffer, ptr, 8192)
  assert.ok(Math.max(...pcm) > 2000)
  ui.tap('last')
  assert.equal(ui.id('info').text, '71999 / 72000 · 7200000 ms')
  ui.app.advance(100)
  assert.equal(ui.id('clock').text, '7200000')
  assert.ok(ui.rgb.includes(0x61d9af))
  assert.equal(ui.fault(), '')
})

test('1080p · larger sources transcode to H.264 and AAC, using the same profile at build and play', async (t) => {
  const dir = await scratch(
    t,
    `<script setup>const v=ref(null)</script>
  <template><main><video ref="v" src="./sky.mkv" quality="fullhd" fps="5" controls/>
  <p>{{ v.videoWidth }}×{{ v.videoHeight }} · {{ v.frameCount }}</p></main></template>`
  )
  await ffmpeg(dir, [
    '-f',
    'lavfi',
    '-i',
    'color=green:s=1920x1080:r=5:d=1',
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=600:duration=1',
    '-c:v',
    'ffv1',
    '-threads',
    '2',
    '-c:a',
    'flac',
    'sky.mkv'
  ])
  const ui = await preview(dir, 1280, 800)
  t.after(ui.close)
  assert.equal(ui.fault(), '')
  assert.ok(ui.find('1920×1080 · 5'), ui.texts().join(' '))
  const stages = []
  const result = await build(dir, { onStage: (s) => stages.push(s) })
  assert.ok(stages.some((s) => s.includes('Reusing H.264')))
  assert.ok(result.assets[0].endsWith('.MP4'))
  assert.ok((await fs.readFile(result.iso)).includes(await fs.readFile(result.assets[0])))
})

test('H.264 conversion keeps a delayed video on the audio timeline, including cached builds', async (t) => {
  const dir = await scratch(
    t,
    `<script setup>const v=ref(null)</script>
    <template><main>
      <video id="film" ref="v" compression="h264" width="160" height="90">
        <source src="./offset.mp4" type="video/mp4"/>
      </video>
      <p id="frames">{{ v.frameCount }}</p>
      <button id="before" @click="v.value.currentTimeMs=700">Before</button>
      <button id="after" @click="v.value.currentTimeMs=800">After</button>
    </main></template>`
  )
  // Sound starts at zero. Red starts at 250 ms and blue at 750 ms.
  await ffmpeg(dir, [
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=600:sample_rate=48000:duration=1.25',
    '-itsoffset',
    '0.25',
    '-f',
    'lavfi',
    '-i',
    'color=red:s=160x90:r=24:d=0.5[a];color=blue:s=160x90:r=24:d=0.5[b];[a][b]concat=n=2:v=1:a=0',
    '-map',
    '0:a',
    '-map',
    '1:v',
    '-fps_mode',
    'passthrough',
    '-c:v',
    'libx264',
    '-threads',
    '1',
    '-c:a',
    'aac',
    'offset.mp4'
  ])
  const result = await build(dir)
  assert.ok(result.assets[0].endsWith('.MP4'))
  const ui = await preview(dir, 800, 600)
  t.after(ui.close)
  assert.equal(ui.fault(), '')
  assert.equal(ui.id('frames').text, '30')
  const { x, y } = ui.id('film')
  const pixel = () => ui.rgb[(y + 15) * 800 + x + 15]
  assert.ok(pixel() >> 16 > 200)
  ui.tap('before')
  assert.ok(pixel() >> 16 > 200)
  ui.tap('after')
  assert.ok((pixel() & 255) > 200)
  assert.ok(pixel() >> 16 < 40)
})

test('a broken cached conversion never suggests removing direct from a normal video', async (t) => {
  const dir = await scratch(t, '<template><video src="./sample.mp4" compression="h264"/></template>')
  const file = path.join(dir, 'sample.mp4')
  await fs.copyFile(path.join(example('library'), 'cove.mp4'), file)
  const cached = await encodeMovie(file, identify(file, true, { compression: 'h264' }))
  await fs.truncate(cached.file, 24)
  await assert.rejects(build(dir), (error) => {
    assert.match(error.message, /converted MP4/)
    assert.doesNotMatch(error.message, /remove direct/i)
    return true
  })
})

test('file ranges · 4 GiB plus 425000 bytes is verified without growing the VM to the film size', async (t) => {
  const dir = await scratch(t)
  const size = 2 ** 32 + 425000
  const file = await makeLargeFilm(dir, size)
  const ui = await preview(dir, 800, 600)
  t.after(ui.close)
  assert.equal(ui.id('info').text, '0 / 288 · 12000 ms')
  ui.app.key('s'.charCodeAt(0))
  assert.equal(ui.id('info').text, '216 / 288 · 12000 ms')
  assert.ok(ui.app.memory.buffer.byteLength < 160 * 1024 ** 2)
  assert.ok((await fs.stat(file)).size === size)
  await assert.rejects(build(dir, { mediaStorage: 'embedded' }), /48 MiB/)
  assert.throws(() => manifest(128 * 1024 ** 3 + 1), /128 GiB/)
})

test('disk extents, FAT32 metadata and standalone split export preserve content and existing files', async (t) => {
  const dir = await scratch(t)
  const source = path.join(dir, 'sample.mp4')
  const small = await fs.readFile(path.join(example('library'), 'cove.mp4'))
  await fs.writeFile(source, small)
  const target = await exportMovie(source, source, small.length, true)
  const header = await fs.readFile(target)
  assert.equal(header.readBigUInt64LE(8), BigInt(small.length))
  assert.equal(header.readUInt32LE(16), partSize)
  const part = path.join(dir, 'sample.vuefi.V00')
  await assert.rejects(exportMovie(source, source, small.length, true), { code: 'EEXIST' })
  assert.deepEqual(await fs.readFile(part), small)
  const size = 513 * 1024 * 1024
  await fs.truncate(source, size)
  const { entries } = await planMovie(source, 'mp4', size)
  const image = planISO(Buffer.alloc(1024, 1), entries)
  const file = path.join(dir, 'fat32.iso')
  await writePayload(file, image)
  const fd = await fs.open(file, 'r')
  try {
    const data = Buffer.alloc(1024 ** 2 + 32 * 512)
    await fd.read(data, 0, data.length, 0)
    const first = data.readUInt32LE(454) * 512
    assert.equal(first + data.readUInt32LE(458) * 512, image.length)
    const bpb = data.subarray(first)
    assert.equal(bpb.toString('ascii', 82, 90), 'FAT32   ')
    assert.ok(bpb.subarray(0, 1536).equals(bpb.subarray(3072, 4608)))
    assert.equal(bpb.readUInt32LE(512), 0x41615252)
    assert.equal(bpb.readUInt32LE(44), 2)
    assert.equal(bpb.readUInt32LE(512 + 484), 0x61417272)
  } finally {
    await fd.close()
  }
  await fs.truncate(source, 0)
  await assert.rejects(writePayload(path.join(dir, 'changed.mp4'), entries[0].data), /changed/)
})

test('Long distance starter seeks through the supplied local clip with a player handle', async () => {
  const ui = await preview(example('large-video'), 800, 600)
  assert.ok(ui.find('Frame 1 / 144'), ui.texts())
  ui.tap('mid')
  assert.ok(ui.find('Frame 73 / 144'), ui.texts())
  ui.tap('back')
  assert.ok(ui.find('Frame 1 / 144'))
  ui.tap('forward')
  assert.ok(ui.find('Frame 144 / 144'))
  assert.equal(ui.fault(), '')
})

test('direct MP4 · audio and video share an input at 10, 100, 500, 1024 and 2048 MiB', async (t) => {
  const dir = await scratch(t)
  for (const size of [10, 100, 500, 1024, 2048]) {
    const source = await makeLargeFilm(dir, size * 1024 ** 2)
    const page = await fs.readFile(path.join(dir, 'App.vue'), 'utf8')
    await fs.writeFile(
      path.join(dir, 'App.vue'),
      page.replace('<h1>', '<audio direct src="./wide.mp4" controls/><h1>')
    )
    const ui = await preview(dir, 800, 600)
    try {
      assert.equal(ui.fault(), '')
      ui.app.key('s'.charCodeAt(0))
      assert.equal(ui.id('info').text, '216 / 288 · 12000 ms')
      assert.equal((await fs.stat(source)).size, size * 1024 ** 2)
      t.diagnostic(
        size + ' MiB · ' + (ui.app.memory.buffer.byteLength / 1024 ** 2).toFixed(2) + ' MiB preview memory'
      )
    } finally {
      await ui.close?.()
    }
  }
})
