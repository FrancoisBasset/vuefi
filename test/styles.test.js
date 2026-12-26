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
