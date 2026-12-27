import fs from 'node:fs/promises'
import path from 'node:path'
import { createHash } from 'node:crypto'
import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from '../src/build.js'
import { simulate, preview, scratch, root } from './support.js'
import { makeTrack, reader, samples, checkSeeks } from './compressed.js'
import { ffmpeg } from './film.js'

test('Ogg Vorbis mono and stereo at six rates match independent PCM after seeks and looping', async (t) => {
  const dir = await scratch(t)
  const tracks = []
  for (const [rate, channels] of [
    [48000, 2],
    [44100, 1],
    [96000, 2],
    [32000, 1],
    [16000, 2],
    [8000, 1]
  ]) {
    const name = rate + (channels === 1 ? '.oga' : '.ogg')
    const a = '0.4*sin(2*PI*(400+t*105)*t)'
    const b = '0.25*cos(2*PI*(670-t*40)*t)'
    await ffmpeg(dir, [
      '-f',
      'lavfi',
      '-i',
      'aevalsrc=' + (channels === 1 ? a : a + '|' + b) + ':s=' + rate + ':d=5',
      '-c:a',
      'libvorbis',
      '-q:a',
      '5',
      name
    ])
    await ffmpeg(dir, ['-i', name, '-f', 's16le', name + '.pcm'])
    tracks.push({ name, rate, channels })
  }
  await fs.writeFile(path.join(dir, 'App.vue'), reader(tracks.map((track) => track.name)))
  const ui = await preview(dir, 900, 740)
  for (const { name, rate, channels } of tracks) {
    ui.click(name)
    const ref = await fs.readFile(path.join(dir, name + '.pcm'))
    checkSeeks(ui, name, ref, rate, channels)
    if (rate === 48000) {
      // Exhaust the rolling buffer and force a backward seek into evicted audio.
      // 85 ms = 4,080 stereo frames. The last read crosses the loop seam.
      for (let offset = 0; offset < 240000; offset += 4080) {
        const pcm = samples(ui.app, 4096)
        for (let i = 0; i < pcm.length; i++) {
          const expect = ref.readInt16LE(2 * ((2 * offset + i) % 480000))
          if (Math.abs(pcm[i] - expect) > 3) assert.fail(`frame ${offset}+${i}/2: ${pcm[i]} vs ${expect}`)
        }
        ui.app.advance(85)
      }
      checkSeeks(ui, name, ref, rate, channels)
    }
  }
})

test('the Ogg decoder and MIT notice are selective and original packets stay compressed on disk', async (t) => {
  const dir = await scratch(t, '<template><p>Quiet</p></template>')
  const vendor = path.join(root, 'runtime', 'vendor')
  const license = await fs.readFile(path.join(vendor, 'LICENSE-stb'))
  const code = await fs.readFile(path.join(vendor, 'stb_vorbis.c'))
  assert.equal(
    createHash('sha256').update(code).digest('hex'),
    '3aae9bda3648501b885e84e7c46754a0edf1d2405cd31c4ee2280774f5457a92'
  )
  const basic = await build(dir, { write: false, iso: false })
  assert.equal(basic.data.includes(license), false)
  await makeTrack(dir, 'ogg')
  const original = await fs.readFile(path.join(dir, 'tone.ogg'))
  const { data, iso, assets } = await build(dir)
  assert.ok(data.includes(license))
  assert.equal(assets.length, 1)
  assert.deepEqual(await fs.readFile(assets[0]), original)
  const image = await fs.readFile(iso)
  assert.ok(image.includes('TONE.OGG;1') && image.includes(original))
  const { data: wasm } = await build(dir, { preview: true })
  assert.deepEqual(WebAssembly.Module.imports(await WebAssembly.compile(wasm)), [])
  const ui = await simulate(wasm, 800, 600)
  const check = (state) => assert.ok(ui.find(state), ui.texts().join(' '))
  check('Playing / 5000 ms / 0 seeks')
  const start = samples(ui.app, 4096).slice()
  assert.ok(start.some((x) => x))
  ui.click('Toggle')
  check('Paused / 5000 ms / 0 seeks')
  assert.equal(ui.app.pcm(1, 0), 0)
  ui.click('End')
  check('Paused / 5000 ms / 1 seeks')
  ui.click('Toggle')
  const seam = samples(ui.app, 4096, 4800 - 255)
  assert.deepEqual(seam.subarray(510), start.subarray(0, seam.length - 510))
  ui.app.advance(100)
  assert.deepEqual(samples(ui.app, 4096), start)
  ui.click('Back')
  check('Playing / 5000 ms / 2 seeks')
})

test('damaged, concatenated and non-Vorbis pages report one error and release their file', async (t) => {
  const dir = await scratch(t)
  await makeTrack(dir, 'ogg')
  const good = await fs.readFile(path.join(dir, 'tone.ogg'))
  await ffmpeg(dir, ['-i', 'tone.ogg', '-c:a', 'libopus', 'opus.oga'])
  await ffmpeg(dir, ['-i', 'tone.ogg', '-t', '1', '-c:a', 'pcm_s16le', 'fine.wav'])
  const damaged = (pos, value) => {
    const data = Buffer.from(good)
    data[pos] = value
    return data
  }
  const bad = [
    Buffer.alloc(17),
    good.subarray(0, good.length - 1),
    damaged(39, 7),
    damaged(42, 0xff),
    damaged(good.length - 12, good[good.length - 12] ^ 1),
    Buffer.concat([good, good]),
    Buffer.concat([good, Buffer.alloc(1)])
  ]
  const names = ['tone.ogg', ...bad.map((_, i) => 'broken' + i + '.ogg'), 'opus.oga', 'fine.wav']
  for (const [i, data] of bad.entries()) await fs.writeFile(path.join(dir, names[i + 1]), data)
  await fs.writeFile(path.join(dir, 'App.vue'), reader(names))
  const ui = await preview(dir, 900, 740)
  let errors = 0
  for (const name of names.slice(1, -1)) {
    ui.click(name)
    assert.ok(
      ui.find(`0 ms / Use mono or stereo Ogg Vorbis up to 16 MiB / ${++errors}`),
      name + ' / ' + ui.texts()
    )
    assert.equal(ui.app.pcm(64, 0), 0)
  }
  for (const [name, ms] of [
    ['fine.wav', 1000],
    ['tone.ogg', 5000],
    ['fine.wav', 1000]
  ]) {
    ui.click(name)
    assert.ok(ui.find(`${ms} ms / OK / ${errors}`), ui.texts().join(' '))
    assert.ok(samples(ui.app, 1500).some((x) => x))
  }
})

test('very short Vorbis effects repeat at their exact sample count', async (t) => {
  const dir = await scratch(t)
  const lengths = [80, 2048, 5000, 30480, 49000]
  const names = lengths.map((n) => 'e' + n + '.ogg')
  for (const [i, n] of lengths.entries()) {
    await ffmpeg(dir, [
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=600:sample_rate=48000:duration=2',
      '-af',
      'atrim=end_sample=' + n,
      '-c:a',
      'libvorbis',
      names[i]
    ])
  }
  await fs.writeFile(path.join(dir, 'App.vue'), reader(names))
  const ui = await preview(dir, 900, 740)
  for (const [i, name] of names.entries()) {
    ui.click(name)
    const n = lengths[i]
    assert.ok(ui.find(`${Math.ceil(n / 48)} ms / OK / 0`), name + ' / ' + ui.texts())
    const start = samples(ui.app, 4096).slice()
    assert.ok(
      start.some((x) => x),
      name
    )
    ui.app.advance(Math.floor(n / 48))
    const after = samples(ui.app, 4096, n % 48)
    assert.deepEqual(after, start, name)
    assert.equal(ui.fault(), '')
  }
})
