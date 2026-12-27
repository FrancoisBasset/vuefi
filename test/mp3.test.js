import fs from 'node:fs/promises'
import path from 'node:path'
import { createHash } from 'node:crypto'
import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from '../src/build.js'
import { simulate, preview, scratch, root } from './support.js'
import { makeMP3 } from './mp3.js'
import { ffmpeg } from './film.js'

function samples(app, frames, offset = 0) {
  const at = app.pcm(frames, offset)
  assert.ok(at)
  return new Int16Array(app.memory.buffer, at, 2 * frames)
}

test('direct MP3 decoder and its CC0 notice are selective and audio stays compressed on the ISO', async (t) => {
  const dir = await scratch(t, '<template><main>Quiet</main></template>')
  const vendor = path.join(root, 'runtime', 'vendor')
  const license = await fs.readFile(path.join(vendor, 'LICENSE-CC0'))
  const code = await fs.readFile(path.join(vendor, 'minimp3.h'))
  assert.equal(
    createHash('sha256').update(code).digest('hex'),
    'fd0653dd2fc64a508013bf1069259a1d83dd225ebbebc2971295f1249603bd4e'
  )
  const basic = await build(dir, { write: false, iso: false })
  assert.equal(basic.data.includes(license), false)
  await makeMP3(dir)
  const original = await fs.readFile(path.join(dir, 'tone.mp3'))
  assert.ok(original.length > 65536)
  const { data, iso, assets } = await build(dir)
  assert.ok(data.includes(license))
  assert.equal(assets.length, 1)
  assert.deepEqual(await fs.readFile(assets[0]), original)
  const image = await fs.readFile(iso)
  assert.ok(image.includes('TONE.MP3;1'))
  assert.ok(image.includes(original))
  const { data: wasm } = await build(dir, { preview: true })
  assert.deepEqual(WebAssembly.Module.imports(await WebAssembly.compile(wasm)), [])
  const ui = await simulate(wasm, 800, 600)
  const check = (state) => assert.ok(ui.find(state), ui.texts().join(' '))
  check('Playing / 5000 ms / 0 seeks')
  const start = samples(ui.app, 4096).slice()
  let crossings = 0
  for (let i = 2; i < start.length; i += 2) {
    if (start[i - 2] <= 0 && start[i] > 0) crossings++
    assert.equal(start[i], start[i + 1])
  }
  assert.ok(Math.abs(crossings - 51) <= 1, 'crossings ' + crossings)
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

function reader(names) {
  return `<script setup>
    const file=ref('\\\\EFI\\\\${names[0]}')
    const sound=ref(null)
    const errors=ref(0)
  </script>
  <template><main>
    ${names.map((n) => `<link rel="attachment" href="./${n}"/>`).join('')}
    <audio ref="sound" :file="file" loop autoplay @error="errors++"/>
    <p>{{sound.durationMs}} ms / {{sound.error ? sound.error : 'OK'}} / {{errors}}</p>
    <p>{{sound.peakLeft}} + {{sound.peakRight}}</p>
    ${names.map((n) => `<button @click="file='\\\\EFI\\\\${n}'">${n}</button>`).join('')}
    <button @click="sound.seekMs(2347)">Jump</button>
    <button @click="sound.seekMs(170)">Back</button>
    <button @click="sound.seekMs(sound.durationMs - 11)">End</button>
    <button @click="sound.seekMs(0)">Start</button>
  </main></template>`
}

test('Layer III mono and stereo, VBR and indexed seeks agree with independently decoded PCM', async (t) => {
  const dir = await scratch(t)
  const names = []
  for (const [rate, channels, kbps] of [
    [48000, 2, 0],
    [44100, 1, 128],
    [24000, 2, 0],
    [22050, 1, 32],
    [12000, 2, 24],
    [8000, 1, 8]
  ]) {
    const name = rate + '.mp3'
    names.push(name)
    const a = '0.4*sin(2*PI*(400+t*105)*t)'
    const b = '0.25*cos(2*PI*(670-t*40)*t)'
    await ffmpeg(dir, [
      '-f',
      'lavfi',
      '-i',
      'aevalsrc=' + (channels === 1 ? a : a + '|' + b) + ':s=' + rate + ':d=5',
      '-c:a',
      'libmp3lame',
      ...(kbps ? ['-b:a', kbps + 'k'] : ['-q:a', '3']),
      name
    ])
    await ffmpeg(dir, ['-i', name, '-f', 's16le', name + '.pcm'])
  }
  await fs.writeFile(path.join(dir, 'App.vue'), reader(names))
  const ui = await preview(dir, 900, 740)
  for (const name of names) {
    ui.click(name)
    const rate = Number.parseInt(name, 10)
    const ref = await fs.readFile(path.join(dir, name + '.pcm'))
    const channels = [48000, 24000, 12000].includes(rate) ? 2 : 1
    // Some Layer III encoders report a leading 529 samples for MPEG-2.
    // Follow the packet's actual trim fields, just as FFmpeg does.
    const count = ref.length / (channels * 2)
    const duration = Math.ceil((count * 1000) / rate)
    assert.ok(ui.find(duration + ' ms / OK / 0'), name + ' / ' + ui.texts())
    const period = Math.ceil((count * 4800000) / rate)
    const sample = (n, ch) => ref.readInt16LE(2 * ((n % count) * channels + (ch % channels)))
    for (const [action, ms, offset] of [
      ['Start', 0, 0],
      ['Jump', 2347, 0],
      ['Jump', 2347, 15360],
      ['Back', 170, 0],
      ['End', duration - 11, 0],
      ['Start', 0, 0]
    ]) {
      ui.click(action)
      const pcm = samples(ui.app, 4096, offset)
      let max = 0,
        where = 0
      for (let i = 0; i < pcm.length; i++) {
        const phase = (((ms * 48 + offset + (i >> 1)) * 100) % period) * rate
        const n = Math.floor(phase / 4800000)
        const f = (phase % 4800000) / 4800000
        const expect = (1 - f) * sample(n, i % 2) + f * sample(n + 1, i % 2)
        const diff = Math.abs(pcm[i] - expect)
        if (diff > max) {
          max = diff
          where = i
        }
      }
      assert.ok(max <= 4, `${name} ${action} +${offset} @${where}, maximum difference ${max}`)
    }
  }
})

test('incomplete MP3 frames, bad indexes and malformed tags report one error and leave WAV usable', async (t) => {
  const dir = await scratch(t)
  await makeMP3(dir)
  const good = await fs.readFile(path.join(dir, 'tone.mp3'))
  await ffmpeg(dir, ['-i', 'tone.mp3', '-t', '1', '-c:a', 'pcm_s16le', 'fine.wav'])
  const info = good.indexOf('Info')
  assert.ok(info > 36)
  const first = info - 36
  const damaged = (pos, value) => {
    const data = Buffer.from(good)
    data[pos] = value
    return data
  }
  const bad = [
    Buffer.alloc(17),
    good.subarray(0, 21800),
    damaged(9, 128),
    damaged(first + 1, 0xf5),
    damaged(first + 2, 0x04),
    damaged(info + 4, 2),
    damaged(info + 10, 1),
    damaged(first + 626 + 2, 0x80 | 0x04),
    damaged(first + 626 + 3, 0xc0)
  ]
  const names = ['tone.mp3', ...bad.map((_, i) => 'broken' + i + '.mp3'), 'fine.wav']
  for (const [i, data] of bad.entries()) await fs.writeFile(path.join(dir, names[i + 1]), data)
  await fs.writeFile(path.join(dir, 'App.vue'), reader(names))
  const ui = await preview(dir, 900, 780)
  let errors = 0
  for (const name of names.slice(1, -1)) {
    ui.click(name)
    assert.ok(ui.find(`0 ms / Invalid or unsupported MP3 / ${++errors}`), name + ' / ' + ui.texts())
    assert.equal(ui.app.pcm(64, 0), 0)
  }
  for (const [name, ms] of [
    ['fine.wav', 1000],
    ['tone.mp3', 5000],
    ['fine.wav', 1000]
  ]) {
    ui.click(name)
    assert.ok(ui.find(`${ms} ms / OK / ${errors}`), ui.texts().join(' '))
    assert.ok(samples(ui.app, 1500).some((x) => x))
  }
})

test('MP3 without a seek table or with an ID3v2 footer uses actual frame boundaries', async (t) => {
  const dir = await scratch(t)
  await ffmpeg(dir, [
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=600:sample_rate=48000:duration=2',
    '-id3v2_version',
    '0',
    '-write_xing',
    '0',
    '-b:a',
    '128k',
    '-c:a',
    'libmp3lame',
    'plain.mp3'
  ])
  const plain = await fs.readFile(path.join(dir, 'plain.mp3'))
  assert.equal(plain[0], 255)
  assert.equal(plain.length % 384, 0)
  const tag = Buffer.from([73, 68, 51, 4, 0, 16, 0, 4, 0, 0])
  const footer = Buffer.concat([Buffer.from('3DI'), tag.subarray(3)])
  const id3 = Buffer.concat([tag, Buffer.alloc(65536), footer, plain, Buffer.from('TAG'), Buffer.alloc(125)])
  await fs.writeFile(path.join(dir, 'tagged.mp3'), id3)
  await fs.writeFile(path.join(dir, 'App.vue'), reader(['plain.mp3', 'tagged.mp3']))
  const ui = await preview(dir)
  for (const ms of [19, 710, 1620]) {
    const get = (name) => {
      ui.click(name)
      assert.ok(ui.find((plain.length / 384) * 24 + ' ms / OK / 0'), ui.texts().join(' '))
      for (let elapsed = 0; elapsed < ms; elapsed += 200) ui.app.advance(Math.min(ms - elapsed, 200))
      return samples(ui.app, 4096).slice()
    }
    const a = get('plain.mp3'),
      b = get('tagged.mp3')
    assert.ok(a.some((x) => x))
    assert.deepEqual(a, b)
  }
})
