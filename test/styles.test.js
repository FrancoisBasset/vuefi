import fs from 'node:fs/promises'
import path from 'node:path'
import { PNG } from 'pngjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { example, preview, scratch } from './support.js'

test('no CSS gives a white page, black text and compact neutral controls', async () => {
  const ui = await preview(example('minimal'), 480, 240)
  const pixel = (x, y) => ui.rgb[y * 480 + x]
  assert.ok(ui.rgb.every((value) => value % 0x010101 === 0))
  assert.equal(pixel(0, 0), 0xffffff)
  assert.ok(ui.rgb.includes(0))
  const title = ui.find('Hello, UEFI!')
  const label = ui.find('Your name')
  const field = ui.find('Type your name')
  const button = ui.find('Clear')
  assert.equal(title.h, 40)
  assert.equal(label.h, 20)
  assert.equal(label.y - (title.y + title.h), 8)
  assert.ok(field.w < 240 && button.w < field.w)
  for (const control of [button, field]) {
    assert.equal(control.x, 8)
    assert.equal(control.h, 28)
    assert.equal(pixel(control.x, control.y), 0x767676)
  }
  assert.equal(pixel(field.x + 1, field.y + 1), 0xffffff)
  assert.equal(pixel(button.x + 1, button.y + 1), 0xefefef)
  ui.app.pointer(button.x + 1, button.y + 1, 0)
  assert.equal(pixel(button.x + 1, button.y + 1), 0xe4e4e4)
  for (const letter of 'W'.repeat(30)) ui.app.key(letter.charCodeAt(0))
  const typed = ui.find('W'.repeat(30))
  assert.equal(typed.w, field.w)
  for (let y = typed.y; y < typed.y + typed.h; y++) assert.equal(pixel(typed.x, y), 0x767676)
  assert.ok(ui.find('Clear').y >= 240)
  ui.click('Clear')
  assert.ok(ui.find('W'.repeat(30)), 'an off-screen target cannot receive a click')
  ui.app.pointer(32, 215, 0, -1)
  assert.ok(ui.find('Clear').y + ui.find('Clear').h <= 240)
  ui.click('Clear')
  assert.ok(ui.find('Hello, UEFI!'))
})

test('authored styles override defaults, including zero, transparent and dynamic values', async (t) => {
  const dir = await scratch(
    t,
    `
    <script setup>const on = ref(false)</script>
    <template><main>
      <h1>Title</h1>
      <button @click="on = !on" :class="on ? 'on' : 'off'">Toggle</button>
    </main></template>
    <style>
      main { padding: 0; gap: 0; background: #102030; color: white; font-size: 20px; }
      h1 { font-size: 16px; font-weight: normal; }
      button { background: red; color: white; border-width: 0; padding: 0; width: 100%; }
      .off { background: transparent; outline-width: 0; }
      .on { background: #246; font-weight: bold; border-radius: 4px; outline-color: #fa0; }
    </style>`
  )
  const ui = await preview(dir, 320, 200)
  const pixel = (x, y) => ui.rgb[y * 320 + x]
  const toggle = ui.find('Toggle')
  assert.deepEqual(toggle, { x: 0, y: 20, w: 320, h: 25, text: 'Toggle' })
  assert.ok(ui.rgb.includes(0xffffff))
  assert.equal(pixel(1, toggle.y), 0x102030)
  assert.equal(pixel(12, toggle.y - 4), 0x102030)
  ui.click('Toggle')
  assert.equal(pixel(12, toggle.y + 2), 0x224466, 'hover leaves custom fills unchanged')
  assert.equal(pixel(0, toggle.y), 0x102030, 'rounded corner')
  assert.equal(pixel(12, toggle.y - 4), 0xffaa00)
  ui.click('Toggle')
  assert.equal(pixel(12, toggle.y + 2), 0x102030)
})

test('standalone elements use their natural height and explicit stretch fills columns', async (t) => {
  const text = await preview(await scratch(t, '<template><p>Text</p></template>'), 320, 200)
  assert.ok(text.find('Text').h < 50)
  const button = await preview(
    await scratch(t, '<template><button @click="uefi.exit()">Exit</button></template>'),
    320,
    200
  )
  assert.ok(button.find('Exit').w < 100 && button.find('Exit').h < 50)
  const full = await preview(
    await scratch(
      t,
      `<template><main><button @click="uefi.exit()">Exit</button></main></template>
    <style>main { align-items: stretch; }</style>`
    ),
    320,
    200
  )
  assert.equal(full.find('Exit').w, 304)
})

test('removing a conditional sibling preserves the focused input and loop key', async (t) => {
  const ui = await preview(
    await scratch(
      t,
      `
    <script setup>
    const first = ref('')
    const last = ref('')
    const active = ref(3)
    const result = ref(0)
    </script><template>
    <main @keydown.left="active--">
      <p v-if="!first.length">Name required</p>
      <input v-model="first" placeholder="First" />
      <input v-model="last" placeholder="Last" />
      <button v-for="i in active" :key="active - i" @click="result = active - i">{{ active - i }}</button>
      <p>Selected {{ result }}</p>
    </main></template>`
    )
  )
  for (const c of 'ana') ui.app.key(c.charCodeAt(0))
  assert.ok(ui.find('ana') && ui.find('Last'))
  ui.click('1')
  ui.app.key(65538)
  ui.app.key(13)
  assert.ok(ui.find('Selected 1'))
})

test('an offscreen first control is revealed only on navigation', async (t) => {
  const ui = await preview(
    await scratch(
      t,
      `<template><main><p>Title</p>
    <p v-for="n in 25">{{ n }}</p><button @click="uefi.exit()">Exit</button></main></template>`
    ),
    480,
    240
  )
  assert.equal(ui.find('Title').y, 8)
  ui.app.key(9)
  assert.ok(ui.find('Exit').y >= 0 && ui.find('Exit').y + ui.find('Exit').h <= 240)
})

test('flex items yield capped space and the caret stays inside a short input', async (t) => {
  const ui = await preview(
    await scratch(
      t,
      `<script setup>const s=ref('')</script>
    <template><main><input v-model="s" placeholder="Name"/><div><p class="cap">A</p><p>B</p><p>C</p></div></main></template>
    <style>input{height:12px} div{flex-direction:row;width:400px} p{flex:1} .cap{max-width:80px}</style>`
    ),
    480,
    240
  )
  assert.deepEqual(
    ['A', 'B', 'C'].map((text) => ui.find(text).w),
    [80, 160, 160]
  )
  const input = ui.find('Name')
  assert.equal(ui.rgb[(input.y + input.h + 6) * 480 + input.x + 5], 0xffffff)
})

test('opaque PNG respects rounded corners, border, padding and intrinsic aspect ratio', async (t) => {
  const dir = await scratch(
    t,
    `<template><img src="./red.png" /></template>
    <style>img{width:72px;border-width:4px;border-color:blue;background:green;padding:8px;border-radius:20px}</style>`
  )
  const png = new PNG({ width: 8, height: 4 })
  for (let i = 0; i < 32; i++) png.data.writeUInt32BE(0xff0000ff, i * 4)
  await fs.writeFile(path.join(dir, 'red.png'), PNG.sync.write(png))
  const ui = await preview(dir, 160, 120)
  const { x, y, h } = ui.nodes()[0]
  assert.equal(h, 48)
  const at = (i, j) => ui.rgb[(y + j) * 160 + x + i]
  assert.equal(at(0, 0), 0xffffff)
  assert.equal(at(36, 0), 0xff)
  assert.equal(at(36, 10), 0x8000)
  assert.equal(at(12, 12), 0x8000)
  assert.equal(at(36, 18), 0xff0000)
})

test('per-edge widths, dashed, dotted and double strokes honor cascade resets and alpha', async (t) => {
  const ui = await preview(
    await scratch(
      t,
      `
  <script setup>
  const size=ref(4)
  const tint=ref('#226644')
  </script>
  <template><main>
    <div id="a"/><div id="b"/><div id="c" :style="{borderLeftWidth:size,borderLeftColor:tint}"/>
    <button @click="size = 8; tint = '#104890'">Change</button>
  </main></template>
  <style>
  main{padding:0;gap:0}
  div{width:128px;height:40px}
  #a{border-width:3px 4px 6px 2px;border-color:red green blue #eb7800;border-style:dashed solid double dotted}
  #b{border-left:6px dashed red;border:solid 3px blue;border-top-color:rgba(255,0,0,.5);border-right:none}
  #c{border:0;border-left-style:solid;border-bottom:thin solid red}
  </style>`
    ),
    320,
    240
  )
  const at = (name, x, y) => {
    const a = ui.id(name)
    return ui.rgb[(a.y + y) * 320 + a.x + x]
  }
  assert.equal(at('a', 16, 0), 0xff0000)
  assert.equal(at('a', 26, 0), 0xffffff)
  assert.equal(at('a', 0, 12), 0xeb7800)
  assert.equal(at('a', 0, 14), 0xffffff)
  assert.equal(at('a', 124, 20), 0x8000)
  assert.equal(at('a', 123, 20), 0xffffff)
  assert.deepEqual(
    [34, 36, 39].map((y) => at('a', 46, y)),
    [0xff, 0xffffff, 0xff]
  )
  assert.equal(at('b', 2, 14), 0xff)
  assert.equal(at('b', 3, 14), 0xffffff)
  assert.equal(at('b', 127, 20), 0xffffff)
  assert.equal(at('b', 40, 0), 0xff7f7f)
  assert.equal(at('c', 40, 39), 0xff0000)
  assert.equal(at('c', 3, 20), 0x226644)
  assert.equal(at('c', 4, 20), 0xffffff)
  ui.click('Change')
  assert.equal(at('c', 7, 20), 0x104890)
  assert.equal(at('c', 8, 20), 0xffffff)
})

test('asymmetric image borders change the aspect box, image origin and map hit regions together', async (t) => {
  const dir = await scratch(
    t,
    `<script setup>const n=ref(0)</script>
  <template><main>
   <img id="image" src="./strip.png" usemap="#zone"/>
   <map name="zone"><area shape="rect" coords="0,0,4,4" @click="n++"/></map>
   <output>Hits {{n}}</output></main></template>
  <style>
  main{padding:0}
  img{width:114px;padding:2px 3px;border:2px solid #090;border-top-width:4px;border-left:6px solid blue}
  </style>`
  )
  const png = new PNG({ width: 8, height: 4 })
  for (let i = 0; i < 32; i++) png.data.writeUInt32BE(0xff0000ff, i * 4)
  await fs.writeFile(path.join(dir, 'strip.png'), PNG.sync.write(png))
  const ui = await preview(dir, 320, 200)
  const pixel = (x, y) => ui.rgb[y * 320 + x]
  assert.equal(ui.id('image').h, 60)
  assert.equal(pixel(5, 20), 0xff)
  assert.equal(pixel(6, 20), 0xffffff)
  assert.equal(pixel(9, 6), 0xff0000)
  assert.equal(pixel(108, 55), 0xff0000)
  assert.equal(pixel(109, 55), 0xffffff)
  assert.equal(pixel(70, 58), 0x9900)
  for (const x of [3, 8, 9, 58, 60]) {
    ui.app.pointer(x, 24, 1)
    ui.app.pointer(x, 24, 0)
  }
  assert.ok(ui.find('Hits 2'))
})
