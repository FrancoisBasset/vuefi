import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import { truncateSync } from 'node:fs'
import path from 'node:path'
import { check } from '../src/build.js'
import { compile } from '../src/compiler/index.js'
import { decoderProgram } from '../src/media/probe.js'
import { makeMedia } from '../src/media/convert.js'
import { example, scratch } from './support.js'
import { makeTrack } from './compressed.js'
import { makeAvi } from './avi.js'

test('checking sources only invokes readers for direct files, even in an application with a general picker', async (t) => {
  const dir = await scratch(
    t,
    `<script setup>
    const n=ref(0)
    onMounted(()=>{n.value=1/n.value})
  </script>
  <template><main>
    <video :file="''"/>
    <audio :file="''"/>
    <audio direct src="short.wav"/>
    <p>Unreachable {{n}}</p>
  </main></template>`
  )
  await fs.copyFile(path.join(example('testcard'), 'tone.wav'), path.join(dir, 'short.wav'))
  const program = compile(dir, { check: true })
  const probe = decoderProgram(program.checks)
  assert.ok(program.movies && program.mp3 && program.vorbis)
  assert.ok(!probe.movies && !probe.wuffs && !probe.mp3)
  assert.match(probe.body, /USE_WAVE 1/)
  assert.doesNotMatch(probe.body, /USE_(?:MP3|MOVIE|VORBIS|M4A|AAC) 1|app_view|assets\.h|short\.wav/)
  const stages = []
  assert.deepEqual(await check(dir, { onStage: (s) => stages.push(s) }), { files: 2, originals: 1 })
  assert.deepEqual(stages, ['Checking components', 'Checking original media'])
  assert.deepEqual((await fs.readdir(dir)).sort(), ['App.vue', 'short.wav'])
  await fs.writeFile(path.join(dir, 'App.vue'), '<template><p>No media</p></template>')
  stages.length = 0
  assert.deepEqual(await check(dir, { onStage: (s) => stages.push(s) }), { files: 1, originals: 0 })
  assert.deepEqual(stages, ['Checking components'])
})

test('the same reusable input window validates each format and the audio and video tracks of a single MP4', async (t) => {
  const dir = await scratch(t)
  const scene = example('testcard')
  for (const name of ['card.mp4', 'tone.wav']) await fs.copyFile(path.join(scene, name), path.join(dir, name))
  for (const ext of ['ogg', 'aac', 'm4a', 'mp3']) await makeTrack(dir, ext)
  await makeMedia(path.join(dir, 'tone.wav'))
  await makeAvi(dir, 'photo.avi', { audio: false })
  const clips = ['card.mp4', 'tone.ogg', 'tone.mp3', 'tone.aac', 'tone.wav', 'tone.m4a', 'tone.vfm']
  await fs.writeFile(
    path.join(dir, 'App.vue'),
    `<template><main>
    <video src="./card.mp4" direct/>
    <video src="./photo.avi" direct/>
    ${clips.map((name) => `<audio src="${name}" direct/>`).join('\n')}
  </main></template>`
  )
  assert.deepEqual(await check(dir), { files: 9, originals: 9 })
  await assert.rejects(fs.stat(path.join(dir, 'dist')), { code: 'ENOENT' })
})

test('a faulty asset in a hidden branch reports the companion, line and column without replacing an earlier output', async (t) => {
  const dir = await scratch(t, '<template><main>Home</main></template>')
  const app = path.join(dir, 'apps', 'Display')
  await fs.mkdir(app, { recursive: true })
  const out = path.join(dir, 'dist', path.basename(dir) + '.iso')
  await fs.mkdir(path.dirname(out))
  await fs.writeFile(out, 'existing image')
  await fs.writeFile(
    path.join(app, 'App.vue'),
    `<template><main>
   <audio v-if="false" direct src="./bad.wav"/>
  </main></template>`
  )
  await fs.writeFile(path.join(app, 'bad.wav'), 'Not a wave')
  await assert.rejects(check(dir), (error) => {
    assert.equal(error.file, path.join('apps', 'Display', 'App.vue'))
    assert.equal(error.line, 2)
    assert.equal(error.column, 31)
    assert.match(error.message, /WAV \(PCM or float\).+remove direct/)
    return true
  })
  assert.equal(await fs.readFile(out, 'utf8'), 'existing image')
  assert.deepEqual((await fs.readdir(app)).sort(), ['App.vue', 'bad.wav'])
})

test('the verifier checks the original size again after code generation', async (t) => {
  const dir = await scratch(t, '<template><audio src="./short.wav" direct/></template>')
  const file = path.join(dir, 'short.wav')
  await fs.copyFile(path.join(example('testcard'), 'tone.wav'), file)
  await assert.rejects(
    check(dir, {
      onStage: (stage) => {
        if (stage === 'Checking original media') truncateSync(file, 20)
      }
    }),
    /changed during verification/
  )
})
