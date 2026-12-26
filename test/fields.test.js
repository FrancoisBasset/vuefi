import fs from 'node:fs/promises'
import path from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import { example, preview, scratch } from './support.js'
import { compile } from '../src/compiler/index.js'
import { build, inspectEFI } from '../src/build.js'
import { inputTypes } from '../src/compiler/fields.js'

const up = 65536,
  down = 65537,
  left = 65538,
  right = 65539,
  esc = 65540,
  home = 65543,
  end = 65544,
  del = 65545
const uiFor = async (t, script, body) =>
  preview(
    await scratch(
      t,
      `<script setup>${script}</script>
<template><main>${body}</main></template>`
    ),
    800,
    600
  )

test('native form validation, label targeting, select, dialog focus trap and reset', async () => {
  const ui = await preview(example('forms'), 800, 600)
  const { key } = ui.app
  const top = ui.find('Flight plan').y
  ui.click('Review plan')
  assert.ok(ui.id('pilot').invalid && ui.id('pilot').focused)
  assert.ok(ui.find('Enter a pilot name'))
  ui.type('Ada')
  ui.click('Aircraft')
  key(down)
  key(13)
  assert.equal(ui.id('ship').text, 'Gull')
  ui.click('Night')
  assert.ok(ui.id('night').checked)
  ui.tap('power', 1 - 1 / 160)
  assert.ok(ui.find('100%'))
  ui.tap('color')
  key(home)
  key(right)
  key(13)
  assert.equal(ui.id('color').text, '#444444')
  ui.click('Review plan')
  assert.equal(ui.find('Flight plan').y, top)
  assert.ok(ui.find('Ready, Ada?').w > 0)
  assert.ok(ui.find('gull / #444444 / Night').w > 0)
  ui.click('Reset')
  assert.ok(ui.id('night').checked, 'background form is inert')
  key(9)
  key(esc)
  assert.equal(ui.app.exited(), 0)
  assert.equal(ui.find('Return to plan').w, 0)
  ui.click('Reset')
  assert.equal(ui.id('pilot').text, 'Your name')
  assert.ok(!ui.id('night').checked)
  assert.equal(ui.id('ship').text, 'Swift')
  assert.ok(ui.find('65%'))
  ui.click('Flight notes')
  assert.ok(ui.find('Notes for the crew').h > 0)
})
test('input, change, lazy text, masked password, keyboard editing and textarea', async (t) => {
  const ui = await uiFor(
    t,
    `const text=ref('')
  const recent=ref('')
  const changed=ref(0)
  const secret=ref('')
  const later=ref('')
  const memo=ref('')
  function update(e){recent.value=e.target.value}`,
    `
  <input id="edit" v-model="text" maxlength="5" @input="update" @change="changed++"/>
  <input id="defer" v-model.lazy.trim="later"/>
  <input id="pwd" type="password" v-model="secret"/>
  <textarea id="memo" rows="2" v-model="memo"/>
  <input id="skip" disabled/>
  <input id="view" value="read" readonly/>
  <output>{{ recent }} / {{ changed }} / {{ later }}</output>`
  )
  const { key } = ui.app
  ui.type('abde')
  key(left)
  key(left)
  ui.type('c!')
  assert.equal(ui.id('edit').text, 'abcde')
  key(home)
  key(del)
  key(end)
  key(8)
  assert.equal(ui.id('edit').text, 'bcd')
  key(9)
  ui.type('  x ')
  assert.ok(ui.find('bcd / 1 /'))
  key(9)
  ui.type('hidden')
  assert.ok(ui.find('bcd / 1 / x'))
  assert.equal(ui.id('pwd').text, '••••••')
  assert.ok(!ui.texts().join('').includes('hidden'))
  key(9)
  ui.type('one')
  key(13)
  ui.type('two')
  assert.equal(ui.id('memo').text, 'one\ntwo')
  key(9)
  ui.type('!')
  assert.ok(ui.id('view').focused)
  assert.equal(ui.id('view').text, 'read')
})
test('range, number, numeric select, radio, checkbox, file and datalist', async (t) => {
  const ui = await uiFor(
    t,
    `const qty=ref(2)
  const choice=ref('a')
  const num=ref(2)
  const yes=ref(false)
  const cities=['Oslo','Paris']
  const city=ref('')
  const file=ref('')
  const enabled=ref(true)`,
    `
  <input id="number" v-model.number="qty" type="number" min="0" max="10" step="2"/>
  <input id="range" type="range" min="0" max="10" step="2" v-model="qty"/>
  <input id="a" type="radio" name="group" value="a" v-model="choice"/>
  <input id="b" type="radio" name="group" value="b" v-model="choice"/>
  <input id="tick" type="checkbox" v-model="yes"/>
  <select id="items" v-model="num"><option :value="2">Two</option><option value="3" disabled>Three</option><option value="4">Four</option></select>
  <input id="city" list="cities" v-model="city"/>
  <datalist id="cities"><option v-for="name in cities" :value="name">{{name}}</option></datalist>
  <input id="file" type="file" v-model="file" accept=".efi" />
  <meter min="0" max="10" :value="qty" low="2" high="8" optimum="6" />
  <output>{{ qty }} {{ choice }} {{ yes }} {{ num }} {{ city }}</output>`
  )
  const { key } = ui.app
  key(up)
  key(9)
  key(right)
  assert.equal(ui.id('number').text, '6')
  ui.tap('a')
  ui.tap('b')
  assert.ok(ui.id('b').checked && !ui.id('a').checked)
  ui.tap('tick')
  ui.tap('items')
  key(down)
  key(13)
  ui.tap('city')
  key(down)
  key(down)
  key(13)
  assert.ok(ui.find('6 b true 4 Paris'), ui.texts().join(','))
  ui.tap('file')
  key(13)
  key(down)
  key(13)
  assert.equal(ui.id('file').text, '\\EFI\\DEMO.EFI')
})
test('all 22 input types link together and dates reject impossible values', async (t) => {
  assert.equal(inputTypes.length, 22)
  const dir = await scratch(
    t,
    `<script setup>const valid=ref(false)</script>
  <template><form @submit.prevent="valid=true"><input type="date" id="day" required value="2025-02-29"/>
  <button>Save</button><p v-if="valid">Valid</p>${inputTypes
    .filter((type) => type !== 'date')
    .map((type) => `<input type="${type}" ${type === 'image' ? 'src="./poster.png"' : ''}/>`)
    .join('')}</form></template>`
  )
  await fs.copyFile(path.join(example('cinema'), 'dawn.png'), path.join(dir, 'poster.png'))
  const ui = await preview(dir)
  ui.click('Save')
  assert.ok(ui.id('day').invalid && !ui.find('Valid'))
  ui.app.key(1)
  ui.type('2024-02-29')
  ui.click('Save')
  assert.ok(ui.find('Valid'))
  assert.ok(inspectEFI((await build(dir)).data))
})
test('bubbling, .stop, .once, pointer events and focus by ref', async (t) => {
  const ui = await uiFor(
    t,
    `const field=ref(null)
  const hits=ref(0)
  const position=ref(0)
  const focused=ref(0)
  const menu=ref(0)
  const visible=ref(false)`,
    `
  <section @click="hits+=10">
    <button id="hit" @click.stop="hits++" @mousemove="position=$event.offsetX" @contextmenu.prevent="menu++">Hit</button>
    <p id="one" @click.once="hits++">Once</p>
  </section>
  <p id="show" v-show="visible" v-text="hits"/>
  <button @click="visible=true; field.value.focus()">Focus</button>
  <input id="field" ref="field" @focus="focused++" />
  <output>{{ hits }} / {{ focused }} / {{ menu }} / {{ position }}</output>`
  )
  assert.ok(ui.id('show').hidden)
  const n = ui.id('hit')
  ui.app.pointer(n.x + 7, n.y + 4, 1, 0)
  ui.app.pointer(n.x + 7, n.y + 4, 3, 0)
  ui.tap('one')
  ui.tap('one')
  ui.click('Focus')
  assert.ok(ui.id('field').focused)
  assert.equal(ui.id('show').text, '22')
  assert.ok(ui.find('22 / 1 / 1 / 7'), ui.texts().join(','))
})
test('unsupported input bindings fail early instead of silently degrading', async (t) => {
  for (const [html, pattern] of [
    ['<input type="unknown"/>', /Unsupported input type/],
    ['<input type="checkbox" v-model="name"/>', /boolean ref/],
    ['<input type="number" v-model="name"/>', /number ref/],
    ['<select><p>bad</p></select>', /option/],
    ['<input list="missing"/>', /datalist/],
    ['<form method="post"></form>', /local/]
  ]) {
    const dir = await scratch(t, `<script setup>const name=ref('')</script><template>${html}</template>`)
    assert.throws(() => compile(dir, { check: true }), pattern)
  }
})

test('date and month pickers handle leap years, time and week segments step independently', async (t) => {
  const ui = await uiFor(
    t,
    `const day=ref('2024-01-31')
    const month=ref('2024-12')
    const hour=ref('23:59')
    const week=ref('2026-W08')`,
    `
    <input id="day" type="date" v-model="day"/>
    <input id="month" type="month" v-model="month"/>
    <input id="hour" type="time" v-model="hour"/>
    <input id="week" type="week" v-model="week"/>`
  )
  const { key } = ui.app
  key(13)
  key(65542)
  key(13)
  assert.equal(ui.id('day').text, '2024-02-29')
  key(9)
  key(13)
  key(65542)
  key(home)
  key(13)
  assert.equal(ui.id('month').text, '2025-01')
  key(9)
  key(up)
  key(home)
  key(up)
  assert.equal(ui.id('hour').text, '00:00')
  key(9)
  key(down)
  assert.equal(ui.id('week').text, '2026-W07')
})
test('multiple options, nested labels, hidden and disabled fields stay usable after rerenders', async (t) => {
  const ui = await uiFor(
    t,
    `const picked=ref('a')
    const checked=ref(false)
    const hidden=ref(true)`,
    `
    <input type="hidden" name="name" value="ignored" />
    <label id="label"><input id="check" type="checkbox" v-model="checked"/>Enabled</label>
    <fieldset :disabled="!checked"><select id="items" multiple v-model="picked">
      <option value="a">Alpha</option><option value="b">Beta</option>
    </select></fieldset>
    <p v-show="!hidden">Hide me</p>
    <output>{{picked}}</output>`
  )
  assert.equal(ui.id('label').y, 8)
  assert.ok(ui.id('items').disabled)
  ui.tap('label', 0.8)
  assert.ok(!ui.id('items').disabled)
  ui.tap('items')
  ui.app.key(down)
  ui.app.key(13)
  ui.app.key(esc)
  assert.ok(ui.find('a,b'))
  assert.equal(ui.id('items').text, 'Alpha, Beta')
})

test('unfiltered key events preserve typing, navigation and Enter activation', async (t) => {
  const ui = await uiFor(
    t,
    `const keys=ref(0)
  const text=ref('')
  const clicks=ref(0)`,
    `<div @keydown="keys++">
    <input id="edit" v-model="text" @keydown.z.prevent="keys+=10"/>
    <button id="submit" @click="clicks++">OK</button>
    <output>{{text}} / {{keys}} / {{clicks}}</output>
  </div>`
  )
  ui.type('az')
  ui.app.key(9)
  assert.ok(ui.id('submit').focused)
  ui.app.key(13)
  assert.ok(ui.find('a / 14 / 1'))
})
