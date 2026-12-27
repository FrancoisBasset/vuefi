import fs from 'node:fs/promises'
import path from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from '../src/build.js'
import { preview, scratch } from './support.js'
import { makeFilm, ffmpeg } from './film.js'

function app(names) {
  return `<script setup>const sound=ref(null)
  const file=ref('\\\\EFI\\\\${names[0].toUpperCase()}')</script>
  <template><main>
  ${names.map((n) => `<link rel="attachment" href="./${n}"/>`).join('')}
  <audio ref="sound" :file="file" formats="wav" controls autoplay/>
  <p>{{sound.durationMs}} ms {{ sound.error }}</p>
  ${names.map((n) => `<button @click="file='\\\\EFI\\\\${n.toUpperCase()}'">${n}</button>`).join('')}
  <button @click="sound.value.seekMs(1600)">Seek</button>
  </main></template>`
}
test('native WAV reads mono and stereo 8/16 bit PCM, handles metadata padding and resamples for the mixer', async (t) => {
  const names = ['mono.wav', 'stereo.wav', 'small.wav', 'high.wav']
  const dir = await scratch(t, app(names))
  for (const [name, rate, channels, codec] of [
    [names[0], 44100, 1, 'pcm_s16le'],
    [names[1], 48000, 2, 'pcm_s16le'],
    [names[2], 8000, 1, 'pcm_u8'],
    [names[3], 96000, 2, 'pcm_s16le']
  ])
    await ffmpeg(dir, [
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=600:sample_rate=' + rate + ':duration=2',
      '-metadata',
      'comment=drive!',
      '-ac',
      String(channels),
      '-c:a',
      codec,
      name
    ])
  const result = await build(dir)
  assert.equal(result.assets.length, 4)
  const iso = await fs.readFile(result.iso)
  assert.ok(iso.includes('MONO.WAV;1'))
  assert.ok(iso.includes(await fs.readFile(path.join(dir, names[0]))))
  const ui = await preview(dir, 800, 600)
  for (const name of names) {
    ui.click(name)
    assert.ok(ui.find('2000 ms'), name + ' / ' + ui.texts())
    for (const action of ['start', 'seek']) {
      if (action === 'seek') ui.click('Seek')
      const at = ui.app.pcm(4000, 0)
      assert.ok(at, name + ' ' + action)
      const pcm = new Int16Array(ui.app.memory.buffer, at, 8000)
      let crossings = 0
      for (let i = 2; i < pcm.length; i += 2) {
        if (pcm[i - 2] <= 0 && pcm[i] > 0) crossings++
        assert.equal(pcm[i], pcm[i + 1])
      }
      assert.ok(Math.abs(crossings - 50) <= 1, name + ' ' + action + ' crossings ' + crossings)
    }
  }
})
test('invalid RIFF size, chunk length, format and alignment stop only the affected player', async (t) => {
  const dir = await scratch(t)
  await makeFilm(dir)
  await ffmpeg(dir, ['-i', 'clip.mp4', '-t', '0.2', '-c:a', 'pcm_s16le', 'fine.wav'])
  const original = await fs.readFile(path.join(dir, 'fine.wav'))
  const names = ['fine.wav']
  for (const offset of [0, 4, 8, 12, 16, 20, 22, 24, 28, 32, 34, original.indexOf('data') + 4]) {
    const name = 'bad' + offset + '.wav'
    names.push(name)
    const b = Buffer.from(original)
    b.writeUInt16LE(0xffff, offset)
    await fs.writeFile(path.join(dir, name), b)
  }
  await fs.writeFile(path.join(dir, 'App.vue'), app(names))
  const ui = await preview(dir)
  for (const name of names.slice(1)) {
    ui.click(name)
    assert.ok(ui.find('0 ms Use mono or stereo WAV (PCM or float)'), name + ' / ' + ui.texts())
    assert.equal(ui.app.pcm(64, 0), 0)
  }
  ui.click('fine.wav')
  assert.ok(ui.app.pcm(64, 0))
})
test('only explicit local attachments are packaged, with cross-application collision checks', async (t) => {
  const dir = await scratch(t, app(['same.wav']))
  const child = path.join(dir, 'apps', 'Test')
  await fs.mkdir(child, { recursive: true })
  await fs.writeFile(path.join(child, 'App.vue'), app(['same.wav']))
  await fs.writeFile(path.join(dir, 'same.wav'), 'ONE')
  await fs.writeFile(path.join(child, 'same.wav'), 'TWO')
  await assert.rejects(build(dir), /different attachments/)
  await fs.writeFile(path.join(dir, 'App.vue'), app(['bad.txt']))
  await fs.writeFile(path.join(dir, 'bad.txt'), 'data')
  await assert.rejects(build(dir), /Attach WAV/)
})

test('native 24/32-bit PCM and float WAV samples match FFmpeg after a non-aligned seek and a 64 KiB refill', async (t) => {
  const formats = ['s24le', 's32le', 'f32le', 'f64le']
  const names = formats.map((f) => f + '.wav')
  const dir = await scratch(t, app(names))
  for (const fmt of formats) {
    await ffmpeg(dir, [
      '-f',
      'lavfi',
      '-i',
      'aevalsrc=0.678*cos(2*PI*853*t)|0.99*sin(2*PI*601*t):s=48000:d=2',
      '-c:a',
      'pcm_' + fmt,
      fmt + '.wav'
    ])
    await ffmpeg(dir, ['-i', fmt + '.wav', '-c:a', 'pcm_s16le', '-f', 's16le', fmt + '.raw'])
  }
  const ui = await preview(dir)
  for (const name of names) {
    ui.click(name)
    assert.ok(ui.find('2000 ms'), name + ' / ' + ui.texts())
    const source = await fs.readFile(path.join(dir, name.split('.')[0] + '.raw'))
    for (const frame of [0, 3901, 8000, 10623, 47999, 76800]) {
      if (frame === 76800) ui.click('Seek')
      const at = ui.app.pcm(4096, frame === 76800 ? 0 : frame)
      assert.ok(at)
      const pcm = new Int16Array(ui.app.memory.buffer, at, 8192)
      for (let j = 0; j < pcm.length; j++) {
        const expected = source.readInt16LE(4 * frame + 2 * j)
        assert.equal(pcm[j], expected, name + ' @ ' + frame + ' + ' + j)
      }
    }
  }
})

function extended(bits, valid, format, data) {
  const h = Buffer.alloc(68)
  h.write('RIFF', 0)
  h.writeUInt32LE(60 + data.length, 4)
  h.write('WAVEfmt ', 8)
  h.writeUInt32LE(40, 16)
  h.writeUInt16LE(0xfffe, 20)
  h.writeUInt16LE(1, 22)
  h.writeUInt32LE(48000, 24)
  h.writeUInt32LE((48000 * bits) / 8, 28)
  h.writeUInt16LE(bits / 8, 32)
  h.writeUInt16LE(bits, 34)
  h.writeUInt16LE(22, 36)
  h.writeUInt16LE(valid, 38)
  h.writeUInt32LE(4, 40)
  h.writeUInt32LE(format, 44)
  Buffer.from('00001000800000aa00389b71', 'hex').copy(h, 48)
  h.write('data', 60)
  h.writeUInt32LE(data.length, 64)
  return Buffer.concat([h, data])
}

test('extensible PCM uses left-aligned bits, clamps float, rounds ties and silences non-finite samples', async (t) => {
  const values = [
    -Infinity,
    Infinity,
    NaN,
    Number.MIN_VALUE,
    -0,
    0,
    -1.5,
    1.5,
    -1,
    1,
    0.5,
    -0.75,
    32767.9 / 32768,
    0.5 / 32768,
    -1.5 / 32768,
    2.5 / 32768
  ]
  const expected = [0, 0, 0, 0, 0, 0, -32768, 32767, -32768, 32767, 16384, -24576, 32767, 0, -2, 2]
  const sources = [
    ['real.wav', extended(32, 32, 3, Buffer.from(Float32Array.from(values).buffer)), expected],
    ['double.wav', extended(64, 64, 3, Buffer.from(Float64Array.from(values).buffer)), expected],
    [
      'pad.wav',
      extended(24, 12, 1, Buffer.from([255, 255, 255, 0, 0, 128, 255, 255, 127, 11, 45, 0])),
      [-16, -32768, 32752, 32]
    ],
    ['bits.wav', extended(8, 4, 1, Buffer.from([0, 31, 128, 255])), [-32768, -28672, 0, 28672]]
  ]
  const dir = await scratch(t, app(sources.map(([name]) => name)))
  for (const [name, bytes] of sources) await fs.writeFile(path.join(dir, name), bytes)
  const ui = await preview(dir)
  for (const [name, , output] of sources) {
    ui.click(name)
    const at = ui.app.pcm(output.length, 0)
    assert.ok(at, ui.texts())
    assert.deepEqual(
      [...new Int16Array(ui.app.memory.buffer, at, 2 * output.length)],
      output.flatMap((v) => [v, v]),
      name
    )
  }
})
test('invalid float widths, subtype GUIDs and invalid bit counts fail before opening the source', async (t) => {
  const types = [
    [8, 8, 3],
    [16, 16, 3],
    [24, 24, 3],
    [32, 24, 3],
    [64, 64, 1],
    [32, 33, 1],
    [24, 0, 1],
    [32, 32, 9],
    [32, 32, 3]
  ]
  const names = types.map((_, i) => 'bad' + i + '.wav')
  const dir = await scratch(t, app(names))
  for (const [i, spec] of types.entries()) {
    const data = extended(...spec, Buffer.alloc(48))
    if (i === types.length - 1) data[56] = 255
    await fs.writeFile(path.join(dir, names[i]), data)
  }
  const ui = await preview(dir)
  for (const name of names) {
    ui.click(name)
    assert.ok(ui.find('0 ms Use mono or stereo WAV (PCM or float)'), name + ' / ' + ui.texts())
    assert.equal(ui.app.pcm(32, 0), 0)
  }
})
