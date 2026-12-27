import fs from 'node:fs/promises'
import path from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import { compile } from '../src/compiler/index.js'
import { build } from '../src/build.js'
import { preview, scratch } from './support.js'
import { makeTrack, reader, samples } from './compressed.js'
import { ffmpeg } from './film.js'

test('file format lists select native decoders independently of other elements', async (t) => {
  const dir = await scratch(t)
  const app = path.join(dir, 'App.vue')
  for (const [type, list, flags] of [
    ['audio', 'wav,vfm', []],
    ['audio', 'MP3', ['mp3']],
    ['audio', '.Oga', ['vorbis']],
    ['audio', 'aac, .m4a', ['aac']],
    ['audio', 'mp4,MOV', ['aac']],
    ['audio', null, ['mp3', 'vorbis', 'aac']],
    ['video', 'avi', ['wuffs']],
    ['video', 'vfm', ['wuffs']],
    ['video', 'mp4,m4v,mov', ['wuffs', 'aac', 'movies']],
    ['video', null, ['wuffs', 'aac', 'movies']]
  ]) {
    await fs.writeFile(app, `<template><${type} :file="''" ${list ? `formats="${list}"` : ''}/></template>`)
    const program = compile(dir)
    for (const key of ['wuffs', 'mp3', 'vorbis', 'aac', 'movies'])
      assert.equal(program[key], flags.includes(key), [list, key].join(' '))
  }
  for (const [attrs, pattern] of [
    ['<audio formats="wav" src="./tone.wav"/>', /only with :file/],
    [`<audio :file="''" formats=" .mp3, Mp3"/>`, /only once/],
    [`<video :file="''" formats="wav"/>`, /comma-separated/],
    [`<audio :file="''" formats="wav,"/>`, /comma-separated/],
    [`<audio :file="''" formats="flac"/>`, /comma-separated/],
    [`<video :file="''" formats/>`, /comma-separated/],
    [`<audio :file="''" :formats="'wav'"/>`, /formats/]
  ]) {
    await fs.writeFile(app, '<template>' + attrs + '</template>')
    assert.throws(() => compile(dir), pattern, attrs)
  }
})

test('the per-player list filters exact extensions, including aliases for one decoder', async (t) => {
  const dir = await scratch(t)
  await makeTrack(dir, 'ogg')
  await fs.copyFile(path.join(dir, 'tone.ogg'), path.join(dir, 'tone.oga'))
  await fs.writeFile(
    path.join(dir, 'App.vue'),
    `<script setup>
 const first=ref(null)
 const second=ref(null)
 const a=ref('\\\\EFI\\\\TONE.OGA')
 const b=ref('\\\\EFI\\\\TONE.OGG')
 </script>
 <template><main>
 <link rel="attachment" href="./tone.ogg"/><link rel="attachment" href="./tone.oga"/>
 <audio ref="first" formats="ogg" :file="a" autoplay/>
 <audio ref="second" formats=".OGA" :file="b" autoplay/>
 <p>{{first.error}} / {{second.error}}</p>
 <p>{{first.durationMs}} / {{second.durationMs}}</p>
 <button @click="a='\\\\EFI\\\\tone.ogg'">A</button>
 <button @click="b='\\\\EFI\\\\tone.oga'">B</button>
 </main></template>`
  )
  const ui = await preview(dir, 800, 540)
  assert.ok(ui.find('Use an absolute .ogg path / Use an absolute .oga path'), ui.texts().join(' '))
  assert.ok(ui.find('0 / 0'))
  assert.equal(ui.app.pcm(4096, 0), 0)
  ui.click('A')
  assert.ok(ui.find('5000 / 0'))
  ui.click('B')
  assert.ok(ui.find('5000 / 5000'))
  assert.ok(ui.app.pcm(4096, 0))
})

test('the preview can switch compressed formats on one player and recover each original signal', async (t) => {
  const dir = await scratch(t)
  const names = []
  for (const format of ['mp3', 'aac', 'ogg', 'm4a']) {
    await makeTrack(dir, format)
    names.push('tone.' + format)
  }
  await fs.writeFile(path.join(dir, 'App.vue'), reader(names))
  const ui = await preview(dir, 800, 520)
  const expected = []
  for (let pass = 0; pass < 3; pass++) {
    for (const [i, name] of names.entries()) {
      ui.click(name)
      const block = samples(ui.app, 4096, 8000).slice()
      assert.ok(block.some((n) => n > 800))
      if (!pass) expected.push(block)
      else assert.deepEqual(block, expected[i])
    }
  }
})

test('a WAV-only reader keeps decoder code and notices out of the EFI and uses less preview memory', async (t) => {
  const dir = await scratch(t)
  await ffmpeg(dir, ['-f', 'lavfi', '-i', 'sine=frequency=600:sample_rate=44100:duration=1', 'tone.wav'])
  const name = path.join(dir, 'App.vue')
  const all = reader(['tone.wav'])
  await fs.writeFile(name, all)
  const full = await build(dir, { write: false, iso: false })
  const fullUI = await preview(dir, 640, 420)
  const reference = samples(fullUI.app, 4096).slice()
  await fs.writeFile(name, all.replace('<audio ', '<audio formats=".WAV" '))
  const wav = await build(dir, { write: false, iso: false })
  const ui = await preview(dir, 640, 420)
  assert.deepEqual(samples(ui.app, 4096), reference)
  const gain = full.data.length - wav.data.length
  const memory = fullUI.app.memory.buffer.byteLength - ui.app.memory.buffer.byteLength
  assert.ok(gain > 102400, gain)
  assert.ok(memory > 2000000, memory)
  for (const file of ['LICENSE-CC0', 'LICENSE-maac', 'LICENSE-stb']) {
    const license = await fs.readFile(new URL('../runtime/vendor/' + file, import.meta.url))
    assert.ok(full.data.includes(license) && !wav.data.includes(license), file)
  }
  t.diagnostic('WAV-only savings • ' + gain + ' bytes in EFI, ' + memory + ' bytes in WebAssembly memory')
})
