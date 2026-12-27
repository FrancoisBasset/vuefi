import fs from 'node:fs/promises'
import path from 'node:path'
import { createHash } from 'node:crypto'
import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from '../src/build.js'
import { root, preview, scratch } from './support.js'
import { makeTrack, reader, samples, checkSeeks } from './compressed.js'
import { ffmpeg } from './film.js'

test('ADTS AAC-LC mono and stereo at six rates match independent decoded PCM after seeking and looping', async (t) => {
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
    const name = rate + '.aac'
    const l = '0.32*sin(2*PI*(400+t*105)*t)',
      r = '0.22*cos(2*PI*(670-t*40)*t)'
    await ffmpeg(dir, [
      '-f',
      'lavfi',
      '-i',
      'aevalsrc=' + (channels === 1 ? l : l + '|' + r) + ':s=' + rate + ':d=5',
      '-c:a',
      'aac',
      '-aac_pns',
      '0',
      '-b:a',
      Math.min(192000, rate * channels * 4).toString(),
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
  }
})

// An FFmpeg 6.1.1 export switches window shape at a LONG_START frame.
// Newer encoders need not choose that transition for the same input.
test('a change in AAC window shape keeps the preceding long overlap through the loop', async (t) => {
  const dir = await scratch(t, reader(['window.m4a']))
  const data = await fs.readFile(new URL('./fixtures/window.m4a', import.meta.url))
  assert.equal(
    createHash('sha256').update(data).digest('hex'),
    '83cb60634f0742cc70af1f1ba362266c82dc66262969976f94579e8e28745599'
  )
  await fs.writeFile(path.join(dir, 'window.m4a'), data)
  await ffmpeg(dir, ['-i', 'window.m4a', '-f', 's16le', 'out.pcm'])
  const reference = await fs.readFile(path.join(dir, 'out.pcm'))
  const ui = await preview(dir)
  for (const at of [0, 4096, 8192]) {
    const block = samples(ui.app, 4096, at)
    for (let i = 0; i < 4096; i++) {
      const expected = reference.readInt16LE(2 * ((at + i) % 5201))
      if (Math.abs(block[2 * i] - expected) > 4 || block[2 * i] !== block[2 * i + 1])
        assert.fail(`sample ${at + i} = ${block[2 * i]} versus ${expected}`)
    }
  }
})

test('native AAC packages the original ID3 and ADTS bytes and links the decoder only for file playback', async (t) => {
  const dir = await scratch(t, '<template><p>Hello</p></template>')
  const vendor = path.join(root, 'runtime', 'vendor')
  const license = await fs.readFile(path.join(vendor, 'LICENSE-maac'))
  const code = await fs.readFile(path.join(vendor, 'maac.h'))
  assert.equal(
    createHash('sha256').update(code).digest('hex'),
    'b6da49159813b917649eb7fdf9a4a18eb91138115efd4bc6b72c92d8744558db'
  )
  assert.equal(
    createHash('sha256').update(license).digest('hex'),
    '2697dcd49089e07823d9315eda4571a623a46af2163d11be36ac05dd34a5e1f8'
  )
  const basic = await build(dir, { write: false, iso: false })
  assert.equal(basic.data.includes(license), false)
  await makeTrack(dir, 'aac')
  const original = await fs.readFile(path.join(dir, 'tone.aac'))
  assert.equal(original.toString('ascii', 0, 3), 'ID3')
  const { data, iso, assets } = await build(dir)
  assert.ok(data.includes(license))
  assert.equal(assets.length, 1)
  assert.deepEqual(await fs.readFile(assets[0]), original)
  const image = await fs.readFile(iso)
  assert.ok(image.includes('TONE.AAC;1') && image.includes(original))
  const { data: wasm } = await build(dir, { preview: true })
  assert.deepEqual(WebAssembly.Module.imports(await WebAssembly.compile(wasm)), [])
})

test('incomplete frames, profile changes and unsupported configurations give a recoverable player error', async (t) => {
  const dir = await scratch(t)
  await makeTrack(dir, 'aac')
  const tagged = await fs.readFile(path.join(dir, 'tone.aac'))
  const length = tagged.subarray(6, 10).reduce((sum, n) => sum * 128 + n, 0)
  const good = tagged.subarray(10 + length)
  assert.equal(good[0], 255)
  const next = ((good[3] & 3) << 11) + (good[4] << 3) + (good[5] >> 5)
  const change = (offset, mask) => {
    const data = Buffer.from(good)
    data[offset] ^= mask
    return data
  }
  const bad = [
    good.subarray(0, 6),
    good.subarray(0, -1),
    change(0, 128),
    change(1, 1),
    change(2, 64),
    change(3, 192),
    change(6, 1),
    change(next + 2, 4),
    change(next + 3, 192),
    Buffer.concat([good.subarray(0, 7), Buffer.alloc(next - 7, 255)]),
    Buffer.concat([Buffer.from('ID3'), Buffer.alloc(10, 255)])
  ]
  const names = ['tone.aac', ...bad.map((_, i) => 'broken' + i + '.aac'), 'plain.aac']
  for (const [i, data] of bad.entries()) await fs.writeFile(path.join(dir, names[i + 1]), data)
  await fs.writeFile(
    path.join(dir, 'plain.aac'),
    Buffer.concat([good, Buffer.from('TAG'), Buffer.alloc(125)])
  )
  await fs.writeFile(path.join(dir, 'App.vue'), reader(names))
  const ui = await preview(dir, 840, 840)
  const before = samples(ui.app, 4096).slice()
  let errors = 0
  for (const name of names.slice(1, -1)) {
    ui.click(name)
    assert.ok(ui.find(`0 ms / Use mono or stereo AAC-LC in ADTS / ${++errors}`), name + ' / ' + ui.texts())
    assert.equal(ui.app.pcm(64, 0), 0)
  }
  ui.click('plain.aac')
  assert.ok(ui.find(`5039 ms / OK / ${errors}`))
  assert.deepEqual(samples(ui.app, 4096), before)
})

test('two AAC streams keep individual overlap histories, independent seek and mute state', async (t) => {
  const dir = await scratch(t)
  const signals = ['0.4*sin(2*PI*(400+t*105)*t)', '0.24*cos(2*PI*(750-t*50)*t)']
  for (const [i, signal] of signals.entries()) {
    await ffmpeg(dir, [
      '-f',
      'lavfi',
      '-i',
      'aevalsrc=' + signal + ':s=48000:d=5',
      '-c:a',
      'aac',
      '-aac_pns',
      '0',
      '-b:a',
      '112k',
      i + '.aac'
    ])
    await ffmpeg(dir, ['-i', i + '.aac', '-f', 's16le', i + '.pcm'])
  }
  const pcm = await Promise.all([0, 1].map((i) => fs.readFile(path.join(dir, i + '.pcm'))))
  await fs.writeFile(
    path.join(dir, 'App.vue'),
    `<script setup>const a=ref(null)
 const b=ref(null)</script>
 <template><main>
 <link rel="attachment" href="./0.aac"/><link rel="attachment" href="./1.aac"/>
 <audio autoplay loop ref="a" :file="'\\\\EFI\\\\0.AAC'" balance="-100"/>
 <audio autoplay loop ref="b" :file="'\\\\EFI\\\\1.AAC'" balance="100"/>
 <button @click="a.seekMs(3530)">Left</button>
 <button @click="b.seekMs(1210)">Right</button>
 <button @click="a.muted=true">Mute</button>
 </main></template>`
  )
  const ui = await preview(dir, 620, 340)
  const match = (at, bt, muted = false) => {
    const out = samples(ui.app, 4096)
    for (let i = 0; i < out.length; i++) {
      const c = i % 2,
        offset = c ? bt : at
      const expected = !c && muted ? 0 : pcm[c].readInt16LE(2 * (offset * 48 + (i >> 1)))
      if (Math.abs(out[i] - expected) > 4)
        assert.fail(`sample ${i}, channel ${c}, expected ${expected}, got ${out[i]}`)
    }
  }
  for (let at = 0; at < 4000; at += 80) {
    match(at, at)
    ui.app.advance(80)
  }
  ui.click('Right')
  match(4000, 1210)
  ui.click('Left')
  match(3530, 1210)
  ui.click('Mute')
  match(3530, 1210, true)
})
