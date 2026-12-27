import fs from 'node:fs/promises'
import path from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import { build, inspectEFI } from '../src/build.js'
import { compile } from '../src/compiler/index.js'
import { example, preview, scratch, simulate } from './support.js'
import { makeTrack, samples } from './compressed.js'
import { PreviewCache } from '../src/dev/cache.js'
import { makeAvi } from './avi.js'

const movie = `<script setup>
 const film=ref(null)
 const sound=ref(null)
</script>
<template><main>
  <video id="film" ref="film" direct src="./cove.mp4" controls />
  <audio ref="sound" direct controls><source src="./cove.mp4" /></audio>
  <p>{{film.currentFrame+1}} / {{film.frameCount}} frames</p>
  <p>{{film.durationMs}} / {{sound.durationMs}}</p>
  <button @click="film.play()">Play</button>
  <button @click="film.pause();film.seekMs(6000);sound.seekMs(6000);sound.play()">Sound only</button>
  <button @click="sound.pause();film.play()">Movie</button>
</main></template>`
const cove = path.join(example('library'), 'cove.mp4')
async function loadMovie(t, source = movie) {
  const dir = await scratch(t, source)
  await fs.copyFile(cove, path.join(dir, 'cove.mp4'))
  return dir
}
function exercise(ui) {
  assert.ok(ui.find('1 / 288 frames'), ui.texts())
  assert.ok(ui.find('12000 / 12000'), ui.texts())
  const { x, y, w, h } = ui.id('film')
  const crop = () =>
    Array.from({ length: h }, (_, j) => ui.rgb.slice((y + j) * 800 + x, (y + j) * 800 + x + w))
  const first = crop()
  ui.click('Play')
  ui.app.advance(500)
  assert.ok(ui.find('13 / 288 frames'))
  assert.notDeepEqual(first, crop())
  ui.click('Sound only')
  assert.ok(ui.find('145 / 288 frames'))
  const sound = samples(ui.app, 4096).slice()
  assert.ok(sound.some((n) => n !== 0))
  ui.click('Movie')
  assert.deepEqual(samples(ui.app, 4096), sound)
  assert.equal(ui.fault(), '')
}

test('direct MP4 keeps one original in a standalone EFI for video and sound players', async (t) => {
  const dir = await loadMovie(t)
  const original = await fs.readFile(cove)
  const app = compile(dir)
  assert.equal(app.clips.size, 1)
  assert.equal(app.checks.length, 2)
  const { data, assets, iso } = await build(dir)
  inspectEFI(data)
  assert.ok(data.includes(original))
  assert.equal(data.indexOf(original), data.lastIndexOf(original))
  assert.deepEqual(assets, [])
  assert.ok((await fs.readFile(iso)).includes(data))
  exercise(await preview(dir, 800, 600))
})

test('direct sources honor the external override and reopen the same bytes from the volume', async (t) => {
  const dir = await loadMovie(t)
  const original = await fs.readFile(cove)
  const opts = { mediaStorage: 'external' }
  const { data, assets, iso } = await build(dir, opts)
  assert.ok(!data.includes(original))
  assert.equal(assets.length, 1)
  assert.match(path.basename(assets[0]), /^COVE_[0-9A-F]{16}\.MP4$/)
  assert.deepEqual(await fs.readFile(assets[0]), original)
  assert.ok((await fs.readFile(iso)).includes(original))
  const host = await build(dir, { ...opts, preview: true })
  exercise(await simulate(host.data, 800, 600))
})

test('the direct reader checks inactive sources before writing an image or starting user code', async (t) => {
  const dir = await loadMovie(
    t,
    `<script setup>
    const active=ref(false)
    onMounted(()=>{ active.value=true })
  </script>
  <template><main>
    <video direct v-if="active" src="./cove.mp4" controls />
    <audio direct v-else src="./broken.wav"/>
  </main></template>`
  )
  await fs.writeFile(path.join(dir, 'broken.wav'), 'not a RIFF file')
  await assert.rejects(build(dir), /App\.vue[\s\S]*WAV \(PCM or float\).+remove direct/)
  await assert.rejects(fs.stat(path.join(dir, 'dist')), { code: 'ENOENT' })
  await fs.writeFile(path.join(dir, 'App.vue'), '<template><video direct src="./high.mp4"/></template>')
  await fs.copyFile(path.join(example('cinema'), 'flight.mp4'), path.join(dir, 'high.mp4'))
  await assert.rejects(preview(dir), /H\.264 Baseline or Motion JPEG.+remove direct/)
})

test('direct playback rejects conversion parameters and unsupported sources at the tag', async (t) => {
  const dir = await loadMovie(t)
  const app = path.join(dir, 'App.vue')
  await fs.writeFile(path.join(dir, 'quiet.mp3'), '')
  await fs.writeFile(path.join(dir, 'clip.webm'), 'not supported in direct mode')
  for (const [source, pattern] of [
    ['<video direct quality="hd" src="./cove.mp4"/>', /Remove direct to change quality/],
    ['<video direct fps="24" src="./cove.mp4"/>', /Remove direct/],
    ['<video direct compression="jpeg" src="./cove.mp4"/>', /Remove direct/],
    ['<video direct="0" src="./cove.mp4"/>', /boolean attribute direct/],
    [`<audio direct :file="''"/>`, /:file already opens/],
    ['<audio direct src="./quiet.mp3"/>', /nonempty/],
    ['<video direct src="./clip.webm"/>', /Remove direct for automatic conversion/],
    ['<video direct formats="mov" src="./cove.mp4"/>', /only with :file/],
    ['<video ref="v" direct src="./cove.mp4"/><p>{{v.peakAt(0,1)}}</p>', /no peak index/],
    [`<video :direct="true" src="./cove.mp4"/>`, /direct/]
  ]) {
    await fs.writeFile(
      app,
      `${source.includes('peakAt') ? '<script setup>const v=ref(null)</script>' : ''}<template><main>${source}</main></template>`
    )
    assert.throws(() => compile(dir), pattern, source)
  }
})

test('compressed project tracks and an AVI load without a converter and share no playback state', async (t) => {
  const dir = await scratch(t)
  const formats = ['ogg', 'mp3', 'aac', 'm4a']
  for (const ext of formats) await makeTrack(dir, ext)
  await makeAvi(dir, 'detail.avi', { audio: false })
  const choices = formats.map((ext, i) => `i === ${i} ? './tone.${ext}' : `).join('') + "'./tone.m4a'"
  await fs.writeFile(
    path.join(dir, 'App.vue'),
    `<script setup>
    const i=ref(0)
    const v=ref(null)
    const s=ref(null)
  </script>
  <template><main>
    <video direct ref="v" src="./detail.avi" width="192" height="108"/>
    <audio direct ref="s" :src="${choices}" autoplay />
    <p>{{ v.frameCount }} pictures {{ s.durationMs }} ms</p>
    <button @click="i = (i + 1) % 4">Next</button>
    <button @click="s.load()">Reload</button>
  </main></template>`
  )
  const ui = await preview(dir)
  for (const [i, ext] of [...formats, ...formats].entries()) {
    if (i) ui.click('Next')
    const duration = ext === 'aac' ? 5039 : 5000
    assert.ok(ui.find(`60 pictures ${duration} ms`), ui.texts())
    const sound = samples(ui.app, 4096).slice()
    assert.ok(sound.some((n) => n))
    ui.click('Reload')
    assert.deepEqual(samples(ui.app, 4096), sound)
  }
})

test('style edits reuse the validated object while equal-size byte changes invalidate it', async (t) => {
  const dir = await scratch(t)
  const app = path.join(dir, 'App.vue')
  await fs.writeFile(
    app,
    '<template><audio src="./switch.wav" direct autoplay/></template><style>audio{color:red}</style>'
  )
  const data = await fs.readFile(path.join(example('cinema'), 'switch.wav'))
  const wav = path.join(dir, 'switch.wav')
  await fs.writeFile(wav, data)
  const previewCache = new PreviewCache()
  t.after(() => previewCache.close())
  const compilePreview = () => build(dir, { preview: true, previewCache })
  const old = await compilePreview()
  assert.equal(old.relinked, false)
  await fs.writeFile(app, (await fs.readFile(app, 'utf8')).replace('red', 'blue'))
  assert.equal((await compilePreview()).relinked, true)
  const broken = Buffer.from(data)
  broken[0] = 0
  await fs.writeFile(wav, broken)
  await assert.rejects(compilePreview(), /WAV \(PCM or float\).+remove direct/)
  await assert.rejects(compilePreview(), /remove direct/)
  const fresh = Buffer.from(data)
  fresh[fresh.length - 1] ^= 1
  await fs.writeFile(wav, fresh)
  const next = await compilePreview()
  assert.equal(next.relinked, false)
  assert.notEqual(old.styleCode, next.styleCode)
  assert.ok(next.data.includes(fresh))
})

test('Signal check plays alternating AAC clicks and measures frames, keys, pointer and isolated WAV channels', async () => {
  const ui = await preview(example('testcard'), 800, 600)
  const { app } = ui
  function channel(expected) {
    const block = samples(app, 4096)
    const energy = [0, 0]
    for (let i = 0; i < block.length; i++) energy[i % 2] += Math.abs(block[i])
    assert.deepEqual(
      energy.map((e) => e > 1000000),
      expected,
      energy.join(' / ')
    )
    if (!expected[0]) assert.ok(energy[0] < 20000)
    if (!expected[1]) assert.ok(energy[1] < 20000)
  }
  assert.ok(ui.find('Frame 1 / 144'))
  app.key(118)
  channel([true, false])
  for (let i = 0; i < 50; i++) app.advance(20)
  assert.ok(ui.find('Frame 25 / 144'))
  assert.match(ui.texts().join(' '), /2[34] \/ 24 fps/)
  channel([false, true])
  assert.ok(ui.find('Key 118 Moves 0'))
  app.key(108)
  channel([true, false])
  app.advance(250)
  assert.ok(ui.find('Frame 25 / 144'))
  ui.tap('right')
  channel([false, true])
  assert.ok(ui.find('Key 108 Moves 1'))
  assert.ok(ui.find('Left 1 Right 0 Wheel 0'))
  const { x, y } = ui.id('right')
  assert.equal(ui.rgb[(y + 9) * 800 + x + 9], 0xb93923)
  app.key(98)
  channel([true, true])
  app.advance(1600)
  assert.equal(app.pcm(4096, 0), 0)
  ui.tap('speed', 0.85)
  assert.ok(Number(ui.id('speed').text) > 350)
  assert.ok(ui.find(ui.id('speed').text + '%'))
  ui.tap('reset')
  assert.ok(ui.find('100%') && ui.find('Frame 1 / 144'))
  assert.ok(ui.find('Left 0 Right 0 Wheel 0'))
  assert.ok(ui.find('Key 0 Moves 0'))
  assert.equal(ui.fault(), '')
})

test('Signal check makes one turn per six-second loop with six synchronized stereo pulses', async () => {
  const ui = await preview(example('testcard'), 800, 600)
  const { x, y, w, h } = ui.id('card')
  assert.deepEqual([w, h], [384, 216])
  const pixel = (dx, dy) => ui.rgb[(y + 108 + dy) * 800 + x + 192 + dx]
  ui.app.key(118)
  let elapsed = 0
  for (let frame = 0; frame <= 144; frame++) {
    // Sample the middle of each frame, including the first after the loop.
    const ms = Math.floor(((frame + 0.5) * 1000) / 24)
    ui.app.advance(ms - elapsed)
    elapsed = ms
    assert.ok(ui.find(`Frame ${(frame % 144) + 1} / 144`))
    const angle = (frame * Math.PI) / 72
    const tip = pixel(Math.round(86 * Math.sin(angle)), Math.round(-86 * Math.cos(angle)))
    assert.ok(
      tip >> 16 > 180 && ((tip >> 8) & 255) < 125 && (tip & 255) < 100,
      `missing red hand at frame ${frame}`
    )
    const pulse = frame % 24 < 3
    assert.equal(pixel(0, -30) >> 16 > 180, pulse, `flash at frame ${frame}`)
    const block = samples(ui.app, 480)
    const peaks = [0, 0]
    for (let i = 0; i < block.length; i++) peaks[i % 2] = Math.max(peaks[i % 2], Math.abs(block[i]))
    const channel = Math.floor(frame / 24) % 2
    for (let side = 0; side < 2; side++)
      assert.ok(
        pulse && side === channel ? peaks[side] > 2000 : peaks[side] < 100,
        `audio at frame ${frame} · ${peaks.join(' / ')}`
      )
  }
})
