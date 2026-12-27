import fs from 'node:fs/promises'
import path from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import { compile } from '../src/compiler/index.js'
import { parseWebVTT, intervals } from '../src/compiler/vtt.js'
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
    [{ start: 0, end: 1500, text: '&\n<a>\nend', id: 'first' }]
  )
  for (const [text, pattern] of [
    ['WEBVTT\n\nNOTE nothing', /1\.\.512/],
    [en.replace('00:01.900', '00:01.000'), /ordered/],
    [en.replace('00:01.000 -->', '00:00.499 -->'), /ordered/],
    [en.replace('Red', '<blink>Red</blink>'), /plain/],
    [en.replace('Red', '1\n2\n3\n4'), /three/],
    [en.replace('Red', 'B'.repeat(161)), /160/],
    [en.replace('00:01.900', '00:01.900 vertical:rl'), /horizontal/]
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

function fail(message) {
  throw new Error(message)
}
function timeline(text) {
  return intervals(parseWebVTT('WEBVTT\n\n' + text, fail), fail)
}
test('WebVTT overlaps are resolved into sorted intervals with stable order and no gaps at touching times', () => {
  const rows = timeline(`00:00.010 --> 00:01.100
A

00:00.010 --> 00:00.500
B

00:00.130 --> 00:00.630
C

00:00.630 --> 00:01.000
D

00:02.000 --> 00:03.025
E`)
  assert.deepEqual(
    rows.map(({ start, end, active, text }) => [start, end, active, text]),
    [
      [10, 130, [0, 1], 'A\nB'],
      [130, 500, [0, 1, 2], 'A\nB\nC'],
      [500, 630, [0, 2], 'A\nC'],
      [630, 1000, [0, 3], 'A\nD'],
      [1000, 1100, [0], 'A'],
      [2000, 3025, [4], 'E']
    ]
  )
  const cue = (length) => '00:00.000 --> 00:00.123\n' + 'x'.repeat(length)
  assert.throws(() => timeline(Array(5).fill(cue(1)).join('\n\n')), /four simultaneous/)
  assert.throws(() => timeline([cue(128), cue(127)].join('\n\n')), /256 characters/)
  assert.equal(timeline([cue(128), cue(126)].join('\n\n'))[0].text.length, 255)
})

test('WebVTT horizontal settings and nested styles are compiled without interpreting escaped markup', () => {
  const parse = (line, text) =>
    parseWebVTT(`WEBVTT\n\npilot\n00:00.000 --> 00:00.250 ${line}\n${text}`, fail)[0]
  const data = parse(
    'align:right position:75.25%,center size:99% line:33.5%,end',
    '<v Cap><u>A<b>B<i>C</i></b></u>&lt;b&gt;<c.red>D</c></v>'
  )
  assert.equal(data.voice, 'Cap')
  assert.equal(data.id, 'pilot')
  assert.equal(data.text, 'ABC<b>D')
  assert.deepEqual(data.styles, [4, 5, 7, 0, 0, 0, 32])
  assert.deepEqual(data.layout, {
    anchor: 1,
    align: 2,
    snap: 2,
    vertical: 2,
    line: 3350,
    position: 7525,
    size: 4950
  })
  assert.equal(parse('line:-1', 'A').layout.line, -1)
  assert.equal(parse('align:start', 'A').layout.position, 0)
  assert.equal(parse('line:2,center', 'A').layout.vertical, 1)
  for (const setting of [
    'size:0%',
    'vertical:lr',
    'line:-1%',
    'align:middle',
    'size:55.999%',
    'position:102%',
    'position:0%,center',
    'line:3,left',
    'position:3%,end',
    'align:start,center',
    'align:start align:end',
    'region:foo',
    'line:abc'
  ]) {
    assert.throws(() => parse(setting, 'A'), /cue 1/, setting)
  }
  for (const tag of [
    '<c.orange>A</c>',
    '<b>Open',
    '<v A><v B>two',
    '<u><i>a</u></i>',
    '<c>A</c>',
    '</i>',
    '<b></b>',
    '<>'
  ]) {
    assert.throws(() => parse('align:center', tag), /cue 1/, tag)
  }
})

async function withSpeakers(t, data) {
  const dir = await scratch(t)
  await makeFilm(dir)
  await fs.writeFile(path.join(dir, 'talk.vtt'), 'WEBVTT\n\n' + data)
  await fs.writeFile(
    path.join(dir, 'App.vue'),
    `<script setup>
    const v=ref(null)
    const changes=ref(0)
    const details=ref('')
    function listen(name,voice,a,b,count) {
      changes.value++
      details.value=name+' / '+voice+' / '+a+' / '+b+' / '+count
    }
    </script><template><main>
    <video id="film" ref="v" src="./clip.mp4" controls width="480" height="270" loop
      @cuechange="listen($event.cueId,$event.cueVoice,$event.cueStartMs,$event.cueEndMs,$event.cueCount)">
      <track src="./talk.vtt"/>
    </video>
    <p id="event">{{details}}</p>
    <p id="count">{{changes}}</p>
    <p id="direct">{{v.cueId}} / {{v.cueVoice}} / {{v.cueStartMs}} / {{v.cueEndMs}} / {{v.cueCount}}</p>
    <p id="text">{{v.cueText}}</p>
    <button @click="v.seekMs(750)">Back</button>
    </main></template>`
  )
  return preview(dir, 640, 520)
}

test('two speakers yield one cuechange per boundary, correct voice, word styles and no restart of the audio clock', async (t) => {
  const ui = await withSpeakers(
    t,
    `a
00:00.100 --> 00:01.000 line:0 position:5%,line-left size:50% align:start
<v A><b><c.cyan>Alpha</c></b> <u>one</u></v>

b
00:00.500 --> 00:01.500 line:80%,center align:right
<v B><c.yellow><i>Beta</i></c></v>`
  )
  const { app, id } = ui
  const expect = (details, text, count) => {
    assert.equal(ui.fault(), '')
    assert.equal(id('direct').text, details)
    assert.equal(id('event').text, details)
    assert.equal(id('text').text, text)
    assert.equal(id('count').text, String(count))
  }
  app.key(32)
  app.advance(100)
  const clock = app.sound_clock(),
    revision = app.audio_revision()
  expect('a / A / 100 / 1000 / 1', 'Alpha one', 1)
  assert.ok(ui.rgb.includes(0x00ffff) && !ui.rgb.includes(0xffff00))
  app.advance(400)
  expect('a / A / 100 / 1000 / 2', 'Alpha one\nBeta', 2)
  const { x, y, w } = id('film')
  const cyan = ui.rgb.indexOf(0x00ffff),
    yellow = ui.rgb.indexOf(0xffff00)
  assert.ok(cyan % 640 >= x + 24 && cyan % 640 < x + w / 2 && Math.floor(cyan / 640) < y + 26)
  assert.ok(yellow % 640 > x + w / 2 && Math.floor(yellow / 640) > y + 150)
  app.advance(500)
  expect('b / B / 500 / 1500 / 1', 'Beta', 3)
  app.advance(500)
  expect(' /  / 0 / 0 / 0', '', 4)
  assert.equal(app.audio_revision(), revision)
  assert.equal(app.sound_clock(), clock + 1400 * 48)
  app.advance(600)
  expect('a / A / 100 / 1000 / 1', 'Alpha one', 5)
  app.key(32)
  ui.click('Back')
  expect('a / A / 100 / 1000 / 2', 'Alpha one\nBeta', 6)
  app.advance(1234)
  expect('a / A / 100 / 1000 / 2', 'Alpha one\nBeta', 6)
})

test('four simultaneous captions use successive free lines above controls and in fullscreen', async (t) => {
  const marks = ['magenta', 'cyan', 'yellow', 'lime']
  const ui = await withSpeakers(
    t,
    marks
      .map((color, i) => `00:00.000 --> 00:01.500${i === 1 ? ' line:-1' : ''}\n<c.${color}>Test</c>`)
      .join('\n\n')
  )
  ui.app.key(32)
  ui.app.advance(200)
  ui.app.key(32)
  function checkRows(bottom) {
    const row = (color) => Math.floor(ui.rgb.indexOf(color) / 640)
    const last = row(0x00ffff)
    assert.ok(last < bottom && last >= bottom - 30)
    assert.equal(row(0xff00ff), last - 26)
    assert.equal(row(0xffff00), last - 52)
    assert.equal(row(0x00ff00), last - 78)
    assert.equal(ui.id('text').text, 'Test\nTest\nTest\nTest')
  }
  const { y, h } = ui.id('film')
  checkRows(y + h - 36)
  ui.app.key(102)
  checkRows(520 - 36)
})
