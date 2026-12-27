import test from 'node:test'
import fs from 'node:fs/promises'
import path from 'node:path'
import assert from 'node:assert/strict'
import { makeTypeface } from './typeface.js'
import { makeFilm } from './film.js'
import { compile } from '../src/compiler/index.js'
import { build } from '../src/build.js'
import { preview, scratch, makeRecipe } from './support.js'

const left = 65538,
  right = 65539,
  home = 65543,
  end = 65544,
  del = 65545
function press(ui, key, mods = 0) {
  const n = typeof key === 'string' ? key.charCodeAt(0) : key
  ui.app.key_event(n, mods, 1)
  ui.app.key_event(n, mods, 0)
}
function shape(ui, name, width = 800) {
  const { x, y, w, h } = ui.id(name)
  const pixels = []
  for (let j = 0; j < h; j++) pixels.push(...ui.rgb.slice((y + j) * width + x, (y + j) * width + x + w))
  return pixels
}
test('UTF-16 models preserve supplementary characters, arrows, selection, clipboard and maxlength', async (t) => {
  const dir = await scratch(
    t,
    `<script setup>
  const value=ref('A🔧⚙️🚀B')
  const target=ref('Z')
  const secret=ref('🔥A📡')
  </script>
  <template><main>
  <input id="entry" v-model="value" />
  <textarea id="target" maxlength="4" v-model="target" />
  <input id="pwd" type="password" v-model="secret" />
  <p>n={{value.length}} / {{uefi.clipboard}}</p>
  <p>pwd={{secret}}</p>
  </main></template>`
  )
  const ui = await preview(dir, 800, 600)
  const value = () => ui.id('entry').text
  assert.ok(ui.find('n=8 /'))
  press(ui, left)
  press(ui, left, 1)
  press(ui, left, 1)
  press(ui, 'c', 2)
  assert.ok(ui.find('n=8 / ⚙️🚀'), ui.texts())
  press(ui, 'x', 2)
  assert.equal(value(), 'A🔧B')
  press(ui, 8)
  assert.equal(value(), 'AB')
  press(ui, 'v', 2)
  assert.equal(value(), 'A⚙️🚀B')
  press(ui, home)
  press(ui, right)
  press(ui, del)
  assert.equal(value(), 'A🚀B')
  press(ui, del)
  assert.equal(value(), 'AB')
  press(ui, 9)
  press(ui, 'v', 2)
  assert.equal(ui.id('target').text, 'Z⚙️')
  press(ui, 'a', 2)
  press(ui, 'v', 2)
  assert.equal(ui.id('target').text, '⚙️🚀')
  press(ui, 9)
  assert.equal(ui.id('pwd').text, '•••')
  press(ui, 8)
  assert.equal(ui.id('pwd').text, '••')
  assert.ok(ui.find('pwd=🔥A'))
  press(ui, home)
  press(ui, del)
  assert.equal(ui.id('pwd').text, '•')
  assert.ok(ui.find('pwd=A'))
  assert.equal(ui.fault(), '')
})
test('numeric HTML, CSS escapes, reversed runs and monospace wrapping use one advance per pictogram', async (t) => {
  const dir = await scratch(
    t,
    String.raw`<template><main>
  <p id="a">🚀⚙️🔧</p>
  <p id="b">&#x1f680;⚙&#x1F527;</p>
  <p id="c"><bdo dir="rtl">🔧⚙️🚀</bdo></p>
  <p id="d">🔧⚙️🚀</p>
  <p id="e"></p>
  <p id="f">???</p>
  <p class="narrow" id="g">🔧🚀</p>
  <p class="narrow" id="h">🔧<br/>🚀</p>
  <p id="i">⣿⌘⏎</p>
  </main></template>
  <style>p{font-size:30px;font-family:monospace;line-height:42px;width:144px;letter-spacing:5px}
  #e::after{content:"\1f680\2699\fe0f\1f527"}
  .narrow{width:24px}</style>`
  )
  const ui = await preview(dir, 800, 600)
  for (const name of ['b', 'c', 'e']) assert.deepEqual(shape(ui, name), shape(ui, 'a'), name)
  assert.notDeepEqual(shape(ui, 'a'), shape(ui, 'd'))
  assert.notDeepEqual(shape(ui, 'a'), shape(ui, 'f'))
  assert.notDeepEqual(shape(ui, 'i'), shape(ui, 'f'))
  assert.equal(ui.id('g').h, 84)
  assert.equal(ui.id('h').h, 84)
  assert.deepEqual(shape(ui, 'g'), shape(ui, 'h'))
})
test('Canvas and SVG use the same symbols as text and retain presentation selectors in values', async (t) => {
  const dir = await scratch(
    t,
    `<script setup>
  const art=ref(null)
  const a=ref(0)
  const b=ref(0)
  onMounted(()=>{
    const ctx=art.value.getContext('2d')
    ctx.font='30px Inter'
    ctx.fillStyle='#13579b'
    ctx.fillText('⚙️🚀',1,32)
    a.value=ctx.measureText('⚙️🚀').width
    b.value=ctx.measureText('⚙🚀').width
  })
  </script>
  <template><main>
  <canvas ref="art" id="canvas" width="160" height="45"/>
  <svg id="vector" width="160" height="45"><text x="1" y="32" fill="#13579b" font-size="30">⚙🚀</text></svg>
  <p>{{a}} / {{b}}</p>
  </main></template>`
  )
  const ui = await preview(dir, 800, 600)
  const [a, b] = ui.texts().at(-1).split(' / ').map(Number)
  assert.equal(a, b)
  assert.ok(a > 40 && a < 100)
  assert.ok(shape(ui, 'canvas').includes(0x13579b))
  assert.deepEqual(shape(ui, 'canvas'), shape(ui, 'vector'))
})
test('the flight log renders three distinct glyphs, edits one with one key and ships font notices', async (t) => {
  const dir = await scratch(t)
  await makeRecipe(dir, 'unicode')
  const ui = await preview(dir, 800, 600)
  const states = []
  for (const icon of ['🔧', '📡', '🌍']) {
    if (states.length) press(ui, 13)
    assert.equal(ui.id('icon').text, icon)
    const pixels = shape(ui, 'icon')
    assert.ok(pixels.filter((c) => c === 0x075f50).length > 120)
    for (const previous of states) assert.notDeepEqual(previous, pixels)
    states.push(pixels)
  }
  press(ui, 9)
  press(ui, end)
  press(ui, 8)
  assert.equal(ui.id('flight-name').text, 'Ariane ')
  const { data, iso } = await build(dir)
  assert.ok(data.includes('Noto Emoji, Copyright 2013 Google LLC'))
  assert.ok(data.includes('Noto Sans Symbols 2, Copyright'))
  assert.ok((await fs.readFile(iso)).includes(data))
  const original = await fs.readFile(new URL('../src/compiler/fonts/emoji.woff', import.meta.url))
  assert.ok(!data.includes(original.subarray(0, 40)))
})
test('multi-code-point emoji sequences and orphan selectors are diagnosed in the source', async (t) => {
  const dir = await scratch(t)
  for (const value of ['👩‍🔧', '🇫🇷', '👍🏽', 'A️', '\u{10ffff}']) {
    await fs.writeFile(path.join(dir, 'App.vue'), '<template><p>' + value + '</p></template>')
    assert.throws(
      () => compile(dir, { check: true }),
      /App.vue:1:[0-9]+ +(?:Unsupported character|Place the variation selector)/
    )
  }
})

test('a project OpenType face can supply its own supplementary private-use symbol', async (t) => {
  const dir = await scratch(
    t,
    `<template><main>
  <p id="custom">&#xF0001;</p><p id="match">A</p><p id="other">?</p>
  </main></template><style>
  @font-face { font-family: Local; src: url('./local.otf'); }
  p { font-family: Local; font-size: 40px; color: #136272; }
  </style>`
  )
  await fs.writeFile(path.join(dir, 'local.otf'), makeTypeface(800, 0xf0001))
  const ui = await preview(dir, 800, 600)
  assert.equal(ui.id('custom').text, '\u{f0001}')
  assert.deepEqual(shape(ui, 'custom'), shape(ui, 'match'))
  assert.notDeepEqual(shape(ui, 'custom'), shape(ui, 'other'))
})
test('WebVTT style offsets follow UTF-16 indices, with one advance for each glyph', async (t) => {
  const dir = await scratch(t)
  await makeFilm(dir)
  await fs.writeFile(
    path.join(dir, 'en.vtt'),
    'WEBVTT\n\n00:00.010 --> 00:01.000\n<c.lime>📡⚙️</c><c.cyan>🚀</c>\n\n00:01.000 --> 00:01.990\n<c.lime>📡⚙</c><c.cyan>🚀</c>'
  )
  await fs.writeFile(
    path.join(dir, 'App.vue'),
    `<script setup>const player=ref(null)</script>
  <template><main><video id="v" ref="player" src="./clip.mp4" autoplay width="320"><track src="./en.vtt" srclang="en" default/></video>
  <p>{{player.cueText}}</p></main></template>`
  )
  const ui = await preview(dir, 800, 600)
  ui.app.advance(500)
  assert.ok(ui.find('📡⚙️🚀'), ui.texts())
  const colors = () => shape(ui, 'v').map((c) => (c === 0x00ff00 || c === 0x00ffff ? c : 0))
  const first = colors()
  assert.ok(first.includes(0x00ff00) && first.includes(0x00ffff))
  ui.app.advance(1000)
  assert.ok(ui.find('📡⚙🚀'))
  assert.deepEqual(colors(), first)
})
test('form patterns match scalar ranges and dot while string lengths remain in UTF-16 units', async (t) => {
  const dir = await scratch(
    t,
    String.raw`<script setup>
  const value=ref('🚀🌏')
  const box=ref(null)
  </script>
  <template><main>
    <input id="field" ref="box" v-model="value" pattern="\u{1F680}[🌍-🌏]"/>
    <p>{{value.length}} / {{box.validity.patternMismatch}}</p>
    <button @click="value='🚀🚀'">Change</button>
    <button @click="value='🚀🌍'">Earth</button>
  </main></template>
  <style>input:invalid{background:#ff5511}</style>`
  )
  const ui = await preview(dir, 800, 600)
  assert.ok(ui.find('4 / false') && !ui.rgb.includes(0xff5511), ui.texts())
  ui.click('Change')
  assert.ok(ui.find('4 / true') && ui.rgb.includes(0xff5511), ui.texts())
  ui.click('Earth')
  assert.ok(ui.find('4 / false') && !ui.rgb.includes(0xff5511), ui.texts())
})
