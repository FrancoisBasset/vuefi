import fs from 'node:fs/promises'
import path from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import { compile } from '../src/compiler/index.js'
import { parseWebVTT } from '../src/compiler/captions.js'
import { example, scratch, preview } from './support.js'
import { makeFilm } from './film.js'

const en = 'WEBVTT\n\n00:00.500 --> 00:01.000\nRed\n\n00:01.000 --> 00:01.900\nBlue'
const fr = 'WEBVTT\n\n00:00.500 --> 00:01.000\nRouge\net blanc\n\n00:01.000 --> 00:01.900\nBleu &amp; vert'
const tracks =
  '<track src="./en.vtt" srclang="en"/><track src="./fr.vtt" kind="captions" label="Français" srclang="fr" default/>'

async function application(t, extra = '') {
  const dir = await scratch(t)
  await makeFilm(dir)
  await fs.writeFile(path.join(dir, 'en.vtt'), en)
  await fs.writeFile(path.join(dir, 'fr.vtt'), fr)
  await fs.writeFile(
    path.join(dir, 'App.vue'),
    `<script setup>
  const v=ref(null)
  const chosen=ref(-1)
  const events=ref(0)
  const cue=ref('')
  const lang=ref('')
  function change(text){
    events.value++
    cue.value=text
  }
  </script>
  <template><main>
    <p>{{ v.captionCount }} / {{ v.captionTrack }} / {{ v.captionLabel }} / {{ v.captionLanguage }}</p>
    <video id="film" ref="v" src="./clip.mp4" controls loop width="480" ${extra}
           @cuechange="change($event.cueText)" @trackchange="lang = $event.captionLanguage">
      ${tracks}
    </video>
    <p>{{ events }} / {{ lang }}</p>
    <p id="actual">{{ cue }}</p>
    <p id="direct">{{ v.cueText }}</p>
    <button @click="v.value.captionTrack = 1">French</button>
    <button @click="v.value.setCaptionTrack(0)">English</button>
    <button @click="v.value.nextCaptionTrack()">Next</button>
    <button @click="v.value.seekMs(500)">Seek</button>
    <button @click="chosen = 0">Bind</button>
  </main></template>`
  )
  return preview(dir, 800, 720)
}

function checkCue(ui, text, count, lang = '') {
  assert.equal(ui.fault(), '')
  assert.equal(ui.id('direct').text, text)
  assert.equal(ui.id('actual').text, text)
  assert.ok(ui.find((count + ' / ' + lang).trim()), ui.texts())
  const { x, y, w, h } = ui.id('film')
  const line = (y + h - 63) * 800 + x
  assert.equal(ui.rgb.subarray(line, line + w).includes(0x151515), !!text)
}

test('caption tracks follow the media clock through playback, looping, pause, skip and stop', async (t) => {
  const ui = await application(t)
  assert.ok(ui.find('2 / 1 / Français / fr'), ui.texts())
  checkCue(ui, '', 0)
  ui.app.key(32)
  ui.app.advance(499)
  checkCue(ui, '', 0)
  ui.app.advance(1)
  checkCue(ui, 'Rouge\net blanc', 1)
  ui.app.advance(499)
  checkCue(ui, 'Rouge\net blanc', 1)
  ui.app.advance(1)
  checkCue(ui, 'Bleu & vert', 2)
  ui.app.advance(900)
  checkCue(ui, '', 3)
  ui.app.advance(600)
  checkCue(ui, 'Rouge\net blanc', 4)
  ui.app.key(32)
  ui.app.advance(1500)
  checkCue(ui, 'Rouge\net blanc', 4)
  ui.app.key(99)
  checkCue(ui, '', 5)
  ui.app.key(67)
  checkCue(ui, 'Red', 6, 'en')
  const film = ui.id('film')
  ui.tap('film', 1 - 48 / film.w, 1 - 18 / film.h)
  checkCue(ui, 'Rouge\net blanc', 7, 'fr')
  ui.app.key(115)
  checkCue(ui, '', 8, 'fr')
  ui.click('Seek')
  checkCue(ui, 'Rouge\net blanc', 9, 'fr')
})

test('an explicit track overrides default and can be changed through refs or bindings', async (t) => {
  const ui = await application(t, ':caption-track="chosen"')
  ui.click('Seek')
  checkCue(ui, '', 0)
  ui.click('Bind')
  checkCue(ui, 'Red', 1, 'en')
  ui.click('French')
  checkCue(ui, 'Rouge\net blanc', 2, 'fr')
  ui.click('Next')
  checkCue(ui, '', 3)
  ui.click('English')
  checkCue(ui, 'Red', 4, 'en')
  ui.click('English')
  checkCue(ui, 'Red', 4, 'en')
})

test('WebVTT supports UTF-8 markers, notes, cue identifiers and literal text across three lines', () => {
  const parse = (text) =>
    parseWebVTT(text, (msg) => {
      throw Error(msg)
    })
  assert.deepEqual(
    parse(
      '\ufeffWEBVTT test\r\n\r\nNOTE comment\r\n\r\nfirst\r\n00:00:00.000 --> 00:01.500\r\n&amp;\r\n&lt;a&gt;\r\nend'
    ),
    [{ start: 0, end: 1500, text: '&\n<a>\nend' }]
  )
  for (const [text, pattern] of [
    ['WEBVTT\n\nNOTE nothing', /1\.\.512/],
    [en.replace('00:01.900', '00:01.000'), /ordered/],
    [en.replace('00:01.000\nRed', '00:01.001\nRed'), /ordered/],
    [en.replace('Red', '<i>Red</i>'), /plain/],
    [en.replace('Red', '1\n2\n3\n4'), /three/],
    [en.replace('Red', 'B'.repeat(161)), /160/],
    [en.replace('00:01.900', '00:01.900 align:start'), /positioning/]
  ])
    assert.throws(() => parse(text), pattern)
})

test('caption diagnostics point to the invalid track, index or event', async (t) => {
  const dir = await scratch(t)
  await fs.copyFile(path.join(example('cinema'), 'flight.mp4'), path.join(dir, 'clip.mp4'))
  await fs.writeFile(path.join(dir, 'en.vtt'), en)
  await fs.writeFile(path.join(dir, 'fr.vtt'), fr)
  for (const [attributes, children, pattern] of [
    ['caption-track="2"', tracks, /zero-based/],
    ['caption-track="0"', '', /<track>/],
    ['@cuechange="bad()"', '', /<track>/],
    ['', tracks.replace('srclang="en"', 'default'), /only one/],
    ['', tracks.replace('srclang="en"', 'srclang="zz bad"'), /srclang/],
    ['', tracks.repeat(5), /eight/],
    ['', tracks.replace('captions', 'bogus'), /subtitles/],
    ['', tracks.replace('srclang="en"', 'label'), /literal/]
  ]) {
    await fs.writeFile(
      path.join(dir, 'App.vue'),
      `<template>\n<video src="./clip.mp4" ${attributes}>${children}</video>\n</template>`
    )
    assert.throws(
      () => compile(dir, { check: true }),
      (e) => e.line === 2 && pattern.test(e.message)
    )
  }
})
