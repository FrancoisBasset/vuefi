import fs from 'node:fs/promises'
import path from 'node:path'
import assert from 'node:assert/strict'
import test from 'node:test'
import { makeAvi, aviProject } from './avi.js'
import { ffmpeg } from './film.js'
import { scratch, preview } from './support.js'
import { build } from '../src/build.js'

test('raw AVI on FAT retains 30000/1001 frame timing and bit-exact interleaved audio across seeks', async (t) => {
  const dir = await scratch(t, aviProject())
  const file = await makeAvi(dir)
  const { assets, iso, data } = await build(dir)
  assert.equal(assets.length, 1)
  assert.deepEqual(await fs.readFile(assets[0]), file)
  const disk = await fs.readFile(iso)
  assert.ok(disk.includes(file) && disk.includes('DETAIL.AVI;1') && !data.includes(file))
  const ui = await preview(dir, 640, 480)
  assert.ok(ui.find('192 × 108 / 60 frames / 2002 ms'), ui.texts())
  await ffmpeg(dir, ['-i', 'detail.avi', '-map', '0:a', '-c:a', 'copy', '-f', 's16le', 'source.raw'])
  const pcm = await fs.readFile(path.join(dir, 'source.raw'))
  assert.equal(pcm.length, 48000 * 2 * 4)
  const { x, y } = ui.id('film')
  function image() {
    const pixels = []
    for (let i = 0; i < 108; i++) pixels.push(...ui.rgb.slice((y + i) * 640 + x, (y + i) * 640 + x + 192))
    return pixels
  }
  function check(time) {
    const frame = Math.floor((30 * time) / 1001)
    assert.ok(ui.find('30000/1001 · 30 fps · frame ' + frame), ui.texts())
    assert.ok(ui.find('Errors 0'), ui.texts())
    const addr = ui.app.pcm(4096, 0)
    assert.ok(addr)
    const actual = Buffer.from(ui.app.memory.buffer, addr, 4096 * 4)
    for (let i = 0; i < 4096; i++) {
      const n = (time * 48 + i) % (2002 * 48)
      assert.equal(
        actual.readUInt32LE(4 * i),
        n < 96000 ? pcm.readUInt32LE(4 * n) : 0,
        'at ' + time + ' ms + ' + i
      )
    }
  }
  check(0)
  const first = image()
  ui.click('One')
  check(1000)
  const before = image()
  assert.notDeepEqual(before, first)
  ui.click('Next')
  check(1001)
  assert.notDeepEqual(image(), before)
  ui.click('Start')
  check(23)
  assert.deepEqual(image(), first)
  ui.click('Tail')
  check(1988)
  ui.app.advance(14)
  check(0)
  assert.deepEqual(image(), first)
})

test('an audio-first AVI honors its PCM rate and a silent AVI reopens without a stale voice', async (t) => {
  const names = ['both.avi', 'silent.avi', 'mono.avi']
  const dir = await scratch(t, aviProject(names))
  await makeAvi(dir, names[0], { rate: 25, audioFirst: true, audioRate: 44100 })
  await makeAvi(dir, names[1], { rate: 10, audio: false })
  await ffmpeg(dir, ['-i', 'both.avi', '-c:v', 'copy', '-ac', '1', '-c:a', 'pcm_u8', '-ar', '8000', names[2]])
  const ui = await preview(dir)
  for (const name of [names[0], names[1], names[2], names[1], names[0]]) {
    ui.click(name)
    assert.ok(ui.find('Errors 0'), ui.texts())
    if (name === names[1]) {
      assert.ok(ui.find('10/1 · 10 fps · frame 0'))
      assert.equal(ui.app.pcm(480, 0), 0)
      continue
    }
    assert.ok(ui.find('25/1 · 25 fps · frame 0'))
    ui.click('One')
    const ptr = ui.app.pcm(4000, 0)
    assert.ok(ptr)
    const wave = new Int16Array(ui.app.memory.buffer, ptr, 8000)
    let up = 0
    for (let i = 2; i < wave.length; i += 2) {
      assert.equal(wave[i], wave[i + 1])
      if (wave[i - 2] <= 0 && wave[i] > 0) up++
    }
    assert.ok(Math.abs(up - 50) <= 1, 'crossings ' + up)
  }
})

function findMovie(bytes) {
  const at = bytes.indexOf('movi') + 4
  const size = bytes.readUInt32LE(at - 8) - 4
  const chunks = []
  for (let off = at; off < at + size;) {
    const type = bytes.subarray(off, off + 4).toString('ascii')
    const length = bytes.readUInt32LE(off + 4)
    chunks.push({ type, off, length })
    off += 8 + length + (length & 1)
  }
  return { at, size, chunks }
}
// Drop optional idx1 and rewrite the movi list, leaving the stream
// descriptions intact. Convert one image to a held frame inside rec.
function recorded(bytes) {
  const { at, chunks } = findMovie(bytes)
  const id = chunks.filter((c) => c.type === '00dc')[1]
  assert.ok(id)
  const parts = chunks.map((c) => {
    if (c === id) return Buffer.from([48, 48, 100, 99, 0, 0, 0, 0])
    return bytes.subarray(c.off, c.off + 8 + c.length + (c.length & 1))
  })
  const record = Buffer.from('LIST....rec ')
  const data = Buffer.concat([bytes.subarray(0, at), record, ...parts])
  data.writeUInt32LE(data.length - 8, 4)
  data.writeUInt32LE(data.length - at + 4, at - 8)
  data.writeUInt32LE(data.length - at - 8, at + 4)
  data.writeUInt32LE(data.readUInt32LE(44) & ~16, 44)
  return data
}

test('AVI without idx1 honors record lists and dropped frames', async (t) => {
  const dir = await scratch(t, aviProject())
  const bytes = await makeAvi(dir, 'detail.avi', { rate: 10 })
  await fs.writeFile(path.join(dir, 'detail.avi'), recorded(bytes))
  const ui = await preview(dir)
  assert.ok(ui.find('Errors 0'), ui.texts())
  const { x, y } = ui.id('film')
  const capture = () => ui.rgb.slice(y * 1280 + x, (y + 108) * 1280 + x)
  const start = capture()
  ui.app.advance(100)
  assert.ok(ui.find('10/1 · 10 fps · frame 1'))
  assert.deepEqual(capture(), start)
  ui.app.advance(100)
  assert.notDeepEqual(capture(), start)
  assert.ok(ui.app.pcm(4096, 0))
})

test('unsupported AVI codecs and malformed lists fail in one player, then playback recovers', async (t) => {
  const dir = await scratch(t)
  const file = await makeAvi(dir, 'detail.avi', { rate: 10, length: 1 })
  await makeAvi(dir, 'other.avi', { rate: 10, length: 1, codec: 'mpeg4' })
  const hdrl = file.indexOf('hdrl'),
    avih = file.indexOf('avih') + 8
  const vids = file.indexOf('vids'),
    auds = file.indexOf('auds')
  const fmt = file.indexOf('strf', vids) + 8
  const { chunks, at } = findMovie(file)
  const picture = chunks.find((c) => c.type === '00dc')
  const audio = chunks.find((c) => c.type === '01wb')
  const variations = {
    riff: (b) => b.writeUInt32LE(file.length, 4),
    outer: (b) => b.writeUInt32LE(0xffffffff, hdrl - 4),
    range: (b) => b.writeUInt32LE(0xfffffffe, at - 8),
    body: (b) => b.writeUInt32LE(0xfffffffe, picture.off + 4),
    type: (b) => b.write('02dc', picture.off),
    rate: (b) => b.writeUInt32LE(0, vids + 20),
    tempo: (b) => b.writeUInt32LE(51, vids + 24),
    count: (b) => b.writeUInt32LE(3, avih + 24),
    start: (b) => b.writeUInt32LE(156, auds + 28),
    sound: (b) => b.writeUInt32LE(0, auds + 32),
    codec: (b) => b.writeUInt16LE(85, b.indexOf('strf', auds) + 8),
    size: (b) => b.writeUInt32LE(1281, fmt + 4),
    align: (b) => b.writeUInt32LE(audio.length - 1, audio.off + 4),
    corrupt: (b) => (b[picture.off + 8] = 0),
    jpeg: (b) => (b[picture.off + picture.length + 7] = 0)
  }
  const names = ['detail.avi', 'other.avi']
  for (const [name, damage] of Object.entries(variations)) {
    const changed = Buffer.from(file)
    damage(changed)
    names.push(name + '.avi')
    await fs.writeFile(path.join(dir, name + '.avi'), changed)
  }
  await fs.writeFile(path.join(dir, 'App.vue'), aviProject(names))
  const ui = await preview(dir, 1280, 1200)
  for (const [i, name] of names.entries()) {
    if (!i) continue
    ui.click(name)
    ui.app.advance(20)
    const error = ['corrupt.avi', 'jpeg.avi'].includes(name)
      ? 'Media read failed'
      : 'Use MJPEG AVI with optional PCM audio'
    assert.ok(ui.find('Errors ' + i + ' ' + error), [name, ui.texts()])
    assert.equal(ui.app.pcm(128, 0), 0)
    ui.click('detail.avi')
    assert.ok(ui.find('Errors ' + i), ui.texts())
    assert.ok(ui.app.pcm(128, 0))
  }
})

test('a short audio track stays silent until a fractional frame rate movie loops', async (t) => {
  const dir = await scratch(t, aviProject())
  const file = await makeAvi(dir, 'detail.avi', { audioRate: 44100 })
  const audio = findMovie(file).chunks.filter((chunk) => chunk.type === '01wb' && chunk.length >= 4)
  assert.ok(audio.length)
  // Use different nonzero sample values at both ends to catch a premature wrap.
  file.writeUInt32LE(0x30203020, audio[0].off + 8)
  const end = audio.at(-1)
  file.writeUInt32LE(0x10101010, end.off + end.length + 4)
  await fs.writeFile(path.join(dir, 'detail.avi'), file)
  const ui = await preview(dir)
  ui.click('Tail')
  const ptr = ui.app.pcm(1200, 0)
  assert.ok(ptr)
  const out = new Int16Array(ui.app.memory.buffer, ptr, 2400)
  assert.equal(out[2 * (12 * 48 - 1)], 0x1010)
  assert.ok(out.slice(2 * 12 * 48, 2 * 14 * 48).every((v) => v === 0))
  assert.equal(out[2 * 14 * 48], 0x3020)
})

test('native AVI reads both packed 24-bit and floating PCM on either side of interleaved video', async (t) => {
  const names = ['signed.avi', 'float.avi', 'double.avi']
  const dir = await scratch(t, aviProject(names))
  for (const [i, audio] of ['pcm_s24le', 'pcm_f32le', 'pcm_f64le'].entries()) {
    await makeAvi(dir, names[i], { audio })
    await ffmpeg(dir, ['-i', names[i], '-map', '0:a', '-c:a', 'pcm_s16le', '-f', 's16le', i + '.raw'])
  }
  const ui = await preview(dir)
  for (const [i, name] of names.entries()) {
    ui.click(name)
    assert.ok(ui.find('Errors 0'), ui.texts())
    const source = await fs.readFile(path.join(dir, i + '.raw'))
    for (const [action, ms] of [
      ['One', 1000],
      ['Start', 23],
      ['Next', 1001]
    ]) {
      ui.click(action)
      const ptr = ui.app.pcm(4096, 0)
      assert.ok(ptr, ui.texts())
      const pcm = Buffer.from(ui.app.memory.buffer, ptr, 4096 * 4)
      assert.ok(pcm.equals(source.subarray(ms * 192, ms * 192 + pcm.length)), name + ' / ' + ms + ' ms')
    }
  }
})
