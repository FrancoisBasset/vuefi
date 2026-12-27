import fs from 'node:fs/promises'
import path from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import { build, inspectEFI } from '../src/build.js'
import { compile } from '../src/compiler/index.js'
import { convert, identify, encodeFrame } from '../src/media/convert.js'
import { example, preview, scratch, simulate } from './support.js'
import { makeFilm, ffmpeg } from './film.js'

function amplitude(app) {
  const pos = app.pcm(4096, 0)
  return pos ? Math.max(...new Int16Array(app.memory.buffer, pos, 8192)) : 0
}
test('real MP4 decodes in WASM with timeline, events, seek, mute and volume', async (t) => {
  const dir = await scratch(t)
  await makeFilm(dir)
  const input = identify(path.join(dir, 'clip.mp4'), false)
  assert.equal(input.audioSamples, 96000)
  assert.equal((await convert({ ...input, audioSamples: 95880 })).samples, 95880)
  const ui = await preview(dir, 800, 600)
  const color = () => ui.rgb[800 * 120 + 90]
  assert.equal(color(), 0xff0000)
  assert.equal(amplitude(ui.app), 0)
  ui.click('Play')
  const loud = amplitude(ui.app)
  assert.ok(loud > 500)
  ui.click('Quiet')
  assert.ok(Math.abs(amplitude(ui.app) * 4 - loud) < 5)
  ui.click('Mute')
  assert.equal(amplitude(ui.app), 0)
  ui.click('Skip')
  assert.ok(ui.find('Seeks 1 muted true'))
  assert.equal(color(), 0xff)
  ui.click('Mute')
  assert.ok(amplitude(ui.app) > 50)
  ui.click('Pause')
  assert.equal(ui.app.advance(1200), 0)
  assert.ok(ui.find('Device Web Audio plays 1 / 1350 ms / 2000 ms'), ui.texts().join(' | '))
  ui.click('Play')
  ui.app.advance(800)
  assert.ok(ui.find('Done'))
  assert.equal(amplitude(ui.app), 0)
  ui.click('Stop')
  assert.equal(color(), 0xff0000)
  ui.app.pointer(18, 306, 1, 0)
  ui.app.key(102)
  assert.equal(ui.rgb[0], 0)
  assert.equal(ui.rgb[800 * 300 + 400], 0xff0000)
  ui.app.key(65540)
  assert.equal(ui.app.exited(), 0)
  assert.equal(ui.rgb[0], 0xffffff)
})
test('cinema embeds both tracks, PNG poster and timed WebVTT cues without imports', async () => {
  const dir = example('cinema')
  const efi = await build(dir, { write: false })
  assert.ok(inspectEFI(efi.data))
  assert.equal(efi.files.length, 6)
  const wasm = await build(dir, { preview: true })
  const ui = await simulate(wasm.data, 800, 600)
  assert.deepEqual(WebAssembly.Module.imports(new WebAssembly.Module(wasm.data)), [])
  assert.equal(amplitude(ui.app), 0)
  ui.click('Play film')
  ui.app.advance(800)
  assert.ok(amplitude(ui.app) > 20)
  assert.ok(ui.rgb.includes(0x151515), 'caption background')
  ui.app.advance(3300)
  assert.ok(ui.find('Pause'), 'loop restarts')
  assert.ok(!ui.rgb.includes(0x151515))
  ui.click('Loop on')
  ui.app.advance(4100)
  assert.ok(ui.find('Play film'), 'ended event')
  ui.click('Replay')
  assert.ok(ui.find('Pause'))
})
test('WAV, MP3, Opus, FLAC, Ogg Vorbis and WebM are accepted as local host inputs', async (t) => {
  const dir = await scratch(t)
  await makeFilm(dir)
  for (const [name, codec] of [
    ['tone.wav', 'pcm_s16le'],
    ['tone.mp3', 'libmp3lame'],
    ['tone.opus', 'libopus'],
    ['tone.flac', 'flac'],
    ['tone.ogg', 'libvorbis'],
    ['tone.oga', 'libvorbis']
  ]) {
    await ffmpeg(dir, ['-i', 'clip.mp4', '-vn', '-t', '0.25', '-c:a', codec, name])
    const item = await convert(identify(path.join(dir, name), false))
    assert.ok(item.samples > 9600)
    assert.equal(item.offsets.length, 0)
    assert.ok(item.data.some((c) => c))
  }
  await ffmpeg(dir, ['-i', 'clip.mp4', '-an', '-t', '0.5', '-c:v', 'libvpx', '-threads', '1', 'small.webm'])
  const webm = await convert(identify(path.join(dir, 'small.webm'), true))
  assert.equal(webm.samples, 0)
  assert.equal(webm.offsets.length, 12)
  await assert.rejects(convert(identify(path.join(dir, 'tone.wav'), false), 2048), /48 MiB/)
})
test('two native audio players mix, stop and unmount independently', async (t) => {
  const dir = await scratch(
    t,
    `<script setup>
    const a=ref(null)
    const b=ref(null)
    const show=ref(true)
    </script><template><main>
    <audio ref="a" autoplay loop controls volume="25" src="./tone.wav"/>
    <audio v-if="show" ref="b" loop volume="25"><source src="./absent.flac"/><source src="./tone.wav"/></audio>
    <button @click="b.value.play()">Mix</button>
    <button @click="show=false">Hide</button>
    <button @click="a.value.stop()">Stop</button>
    </main></template>`
  )
  await ffmpeg(dir, ['-f', 'lavfi', '-i', 'sine=frequency=300:duration=1', 'tone.wav'])
  const { body } = compile(dir)
  assert.ok(body.includes('#define USE_AUDIO 1'))
  assert.ok(body.includes('#define USE_VIDEO 0'))
  const { data } = await build(dir)
  assert.ok(!data.includes(Buffer.from('Invalid video frame', 'utf16le')))
  const ui = await preview(dir)
  const one = amplitude(ui.app)
  assert.ok(one > 100)
  ui.click('Mix')
  assert.ok(Math.abs(amplitude(ui.app) - 2 * one) <= 1)
  ui.click('Hide')
  assert.equal(amplitude(ui.app), one)
  ui.click('Stop')
  assert.equal(amplitude(ui.app), 0)
})
test('media compilation rejects unsupported, damaged and ambiguous inputs at their location', async (t) => {
  const dir = await scratch(t)
  await fs.writeFile(path.join(dir, 'bad.mp4'), 'invalid media')
  await fs.copyFile(path.join(example('cinema'), 'flight.mp4'), path.join(dir, 'good.mp4'))
  await fs.writeFile(path.join(dir, 'bad.vtt'), 'WRONG')
  for (const [source, pattern] of [
    ['<video src="https://example.org/a.webm"/>', /formats/],
    ['<video src="./bad.mp4"/>', /Cannot read/],
    ['<video src="./good.mp4"><track src="./bad.vtt"/></video>', /WEBVTT/],
    ['<video src="./good.mp4" volume="101"/>', /volume/],
    ['<audio/>', /src/],
    ['<video ref="p" src="./good.mp4"/>', /ref\(null\)/],
    ['<audio src="./good.mp4" @wat="x++"/>', /Unsupported/],
    ['<audio src="./good.mp4"><source src="./good.mp4"/></audio>', /one src/]
  ]) {
    await fs.writeFile(path.join(dir, 'App.vue'), `<template>${source}</template>`)
    assert.throws(
      () => compile(dir, { check: true }),
      (e) => e.line === 1 && pattern.test(e.message)
    )
  }
})
test('RLE handles long uniform runs, alternating pixels and exact word boundaries', () => {
  const length = 480 * 270
  const pixels = Buffer.alloc(3 * length, 255)
  assert.ok(encodeFrame(pixels).length < 20)
  for (let i = 0; i < length; i++) pixels[3 * i] = (i % 2) * 255
  const bytes = encodeFrame(pixels)
  assert.equal(bytes.length, 2 * length + 2 * Math.ceil(length / 32767))
  assert.equal(bytes.readUInt16LE(), 32767)
})

test('AVI, MOV, Matroska, GIF, Ogg video, M4A and raw AAC convert and retain timing', async (t) => {
  const dir = await scratch(t)
  await makeFilm(dir)
  for (const [name, codec] of [
    ['short.avi', 'mpeg4'],
    ['short.mov', 'mpeg4'],
    ['short.m4v', 'mpeg4'],
    ['short.mkv', 'mpeg4'],
    ['short.gif', 'gif'],
    ['short.ogv', 'libtheora']
  ]) {
    // Older Theora encoders can shorten a still to one picture. Use a
    // moving source so every container has twelve distinct input frames.
    await ffmpeg(dir, [
      '-f',
      'lavfi',
      '-i',
      'testsrc2=s=160x96:r=24:d=0.5',
      '-threads',
      '1',
      '-c:v',
      codec,
      name
    ])
    const media = await convert(identify(path.join(dir, name), true))
    assert.ok(media.duration >= 400 && media.duration <= 600, name + ' ' + media.duration)
    assert.ok(new Set(media.offsets).size >= 10, name)
    assert.equal(media.samples, 0)
  }
  const held = await convert({ ...identify(path.join(dir, 'clip.mp4'), true), videoFrames: 60 })
  assert.equal(held.duration, 2500)
  assert.equal(held.offsets[59], held.offsets[47])
  for (const name of ['short.m4a', 'short.aac']) {
    await ffmpeg(dir, ['-i', 'clip.mp4', '-vn', '-t', '0.5', '-c:a', 'aac', name])
    const media = await convert(identify(path.join(dir, name), false))
    assert.ok(media.samples >= 23000 && media.samples <= 28000, name)
  }
})
