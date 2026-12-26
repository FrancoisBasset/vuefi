import fs from 'node:fs/promises'
import path from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import { compile } from '../src/compiler/index.js'
import { example, scratch, preview } from './support.js'

test('selectedcontent retains SVG, formatting and custom decorations for the selected value only', async (t) => {
  const dir = await scratch(t, await fs.readFile(new URL('./fixtures/tickets.vue', import.meta.url), 'utf8'))
  const ui = await preview(dir, 500, 440)
  const check = (name, present, absent) => {
    assert.equal(ui.id('zone').text, name)
    assert.ok(ui.rgb.includes(present) && !ui.rgb.includes(absent))
  }
  check('North 1 min', 0x148362, 0xdb5926)
  ui.tap('zone')
  assert.ok(ui.rgb.includes(0x148362) && ui.rgb.includes(0xdb5926))
  ui.app.key(65537)
  ui.app.key(13)
  check('South 4 min', 0xdb5926, 0x148362)
  assert.ok(ui.find('Ticket S to 2'))
  ui.app.key(13)
  ui.app.key(65543)
  ui.app.key(13)
  check('North 1 min', 0x148362, 0xdb5926)
  ui.app.key(9)
  assert.ok(ui.id('stop').focused)
  ui.app.key(65537)
  assert.ok(ui.find('Ticket N to 3'))
  ui.click('Reverse')
  assert.equal(ui.id('stop').text, '3 Delta')
  ui.click('Toggle South')
  ui.tap('zone')
  assert.ok(!ui.rgb.includes(0xdb5926))
})

test('open choice list follows the highlighted value after reorder and closes when emptied', async (t) => {
  const dir = await scratch(
    t,
    `<script setup>
  const data=ref(['east','west','south'])
  const place=ref('west')
  const cycle=ref(0)
  function change(ms){
    if(cycle.value===0)data.value.reverse()
    if(cycle.value===1)data.value.splice(0,3)
    cycle.value++
  }
  onFrame(change)
  </script>
  <template><main>
    <select id="path" v-model="place">
      <option v-for="item in data" :key="item">{{item}}</option>
    </select>
    <p>Current {{place}}</p>
    <button>Continue</button>
  </main></template>`
  )
  const ui = await preview(dir)
  ui.tap('path')
  ui.app.key(65537)
  ui.app.advance(20)
  ui.app.key(13)
  assert.ok(ui.find('Current south'), ui.texts())
  ui.tap('path')
  ui.app.advance(20)
  assert.equal(ui.id('path').text, '')
  ui.app.key(9)
  assert.ok(!ui.id('path').focused)
})

test('choice styling, image labels and checked or disabled selectors are resolved before paint', async (t) => {
  const dir = await scratch(
    t,
    `<script setup>const selected=ref('a')</script>
  <template><main><select id="item" v-model="selected">
    <button><selectedcontent/></button>
    <option value="a"><img width="24" height="14" src="./sky.png" alt="Sunrise"/> Day</option>
    <option value="b" label="Night"/>
    <option value="c" disabled>Offline</option>
  </select><output>{{selected}}</output></main></template>
  <style>select{height:46px}option:checked {background:#dd99aa}option[value=b]{color:#145522}
  option:disabled{background:#565688}</style>`
  )
  await fs.copyFile(path.join(example('cinema'), 'dawn.png'), path.join(dir, 'sky.png'))
  const ui = await preview(dir)
  assert.equal(ui.id('item').text, 'Day')
  assert.ok(ui.rgb.includes(0xdd99aa) && !ui.rgb.includes(0x565688))
  ui.tap('item')
  assert.ok(ui.rgb.includes(0x565688))
  ui.app.key(65544)
  ui.app.key(13)
  assert.equal(ui.id('item').text, 'Night')
  assert.ok(ui.rgb.includes(0xdd99aa) && ui.rgb.includes(0x145522))
  assert.ok(ui.find('b'))
})

test('options reject competing interactions and invalid projections at the source', async (t) => {
  const dir = await scratch(t)
  for (const [content, pattern] of [
    ['<option><a href="#intro">Home</a></option>', /non-interactive/],
    ['<option><span @click="x++">Text</span></option>', /display-only/],
    ['<button><selectedcontent/><selectedcontent/></button>', /selectedcontent/],
    ['<button><selectedcontent>Value</selectedcontent></button>', /selectedcontent/],
    ['<option>A</option><button><selectedcontent/></button>', /first/]
  ]) {
    await fs.writeFile(path.join(dir, 'App.vue'), `<template>\n<select>${content}</select></template>`)
    assert.throws(
      () => compile(dir),
      (e) => e.line === 2 && pattern.test(e.message)
    )
  }
})

test('visible choices have separate keyboard, wheel and selection positions', async (t) => {
  const dir = await scratch(t, await fs.readFile(new URL('./fixtures/routes.vue', import.meta.url), 'utf8'))
  const ui = await preview(dir, 440, 360)
  const { x, y, w, h } = ui.id('routes')
  const check = (text, log) => {
    assert.equal(ui.id('routes').text, text)
    assert.ok(ui.find(log), ui.texts())
  }
  check('Atlas Base camp', '1 selected / 0 edits')
  ui.app.key(65537)
  check('Atlas Base camp', '1 selected / 0 edits')
  ui.app.key_event(65537, 1, 1)
  ui.app.key_event(65537, 1, 0)
  check('Atlas Base camp, Birch, Dawn', '3 selected / 1 edits')
  ui.app.key(65542)
  ui.app.key(32)
  check('Atlas Base camp, Birch, Dawn, Glade', '4 selected / 2 edits')
  ui.app.pointer(x + 24, y + 18, 0, 1)
  ui.app.pointer(x + 24, y + 18, 1)
  ui.app.pointer(x + 24, y + 18, 0)
  check('Atlas Base camp, Birch, Dawn, Glade', '4 selected / 2 edits')
  ui.app.pointer(x + w - 7, y + 6, 1)
  ui.app.pointer(x + w - 7, y + 6, 0)
  ui.app.pointer(x + 24, y + 18, 1)
  ui.app.pointer(x + 24, y + 18, 0)
  check('Birch, Dawn, Glade', '3 selected / 3 edits')
  ui.app.pointer(x + w - 7, y + h - 5, 1)
  ui.app.pointer(x + w - 7, y + h - 5, 0)
  ui.app.key(102)
  ui.app.key(32)
  check('Birch, Dawn, Fjord, Glade', '4 selected / 4 edits')
  ui.click('Reset')
  check('Atlas Base camp', '1 selected / 4 edits')
})

test('visible lists honor default selections, size updates, explicit values and reset', async (t) => {
  const dir = await scratch(
    t,
    `<script setup>
  const size=ref(3)
  const value=ref('S')
  const log=ref('')
  const changes=ref(0)
  </script>
  <template><form>
    <select :size="size" id="day" @input="log=$event.target.value" @change="changes++">
      <option disabled>Off</option>
      <option value="M">Mon</option>
      <option value="T" selected>Tue</option>
      <option value="W">Wed</option>
    </select>
    <select id="days" multiple size="2">
      <option value="T" selected>Tue</option><option value="W" selected>Wed</option>
    </select>
    <select id="weekend" :value="value">
      <option value="F" selected>Fri</option><option value="S">Sat</option>
    </select>
    <button type="button" @click="size = 1; value='F'">Collapse</button>
    <button type="reset">Revert</button>
    <output>Entry {{log}}, count {{changes}}</output>
  </form></template>`
  )
  const ui = await preview(dir)
  const height = ui.id('day').h
  assert.ok(height > ui.id('days').h)
  assert.equal(ui.id('day').text, 'Tue')
  assert.equal(ui.id('days').text, 'Tue, Wed')
  assert.equal(ui.id('weekend').text, 'Sat')
  ui.app.key(65543)
  ui.app.key(65536)
  assert.equal(ui.id('day').text, 'Mon')
  assert.ok(ui.find('Entry M, count 1'), ui.texts())
  ui.app.key(65542)
  assert.equal(ui.id('day').text, 'Wed')
  assert.ok(ui.find('Entry W, count 2'), ui.texts())
  ui.app.key(9)
  ui.app.key(32)
  assert.equal(ui.id('days').text, 'Wed')
  ui.click('Revert')
  assert.equal(ui.id('days').text, 'Tue, Wed')
  assert.equal(ui.id('day').text, 'Tue')
  ui.click('Collapse')
  assert.equal(ui.id('weekend').text, 'Fri')
  assert.ok(height > ui.id('day').h)
  ui.tap('day')
  ui.app.key(65537)
  ui.app.key(13)
  assert.equal(ui.id('day').text, 'Wed')
})

test('limits on visible rows are enforced in the compiler and in the native render', async (t) => {
  const dir = await scratch(t, `<template><select size="65"><option>Too many</option></select></template>`)
  assert.throws(() => compile(dir), /between 1 and 64/)
  await fs.writeFile(
    path.join(dir, 'App.vue'),
    `<template><select :size="0"><option>None</option></select></template>`
  )
  assert.match((await preview(dir)).fault(), /List size/)
})

test('label and value are separate, projected icons set height without overflowing the page', async (t) => {
  const dir = await scratch(
    t,
    `<script setup>
    const picked=ref('North')
    const box=ref(null)
    const w=ref(0)
    </script><template>
    <main>
      <section ref="box" style="width: 350px; overflow: auto">
        <select v-model="picked" id="pair">
          <button><selectedcontent /></button>
          <option label="Station 1"><svg width="24" height="40">
            <rect width="24" height="40" fill="#189252" /></svg>North</option>
          <option label="Station 2"><span style="width: 800px">South</span></option>
        </select>
      </section>
      <button @click="w=box.scrollWidth">Measure</button>
      <p>Picked {{picked}} · {{w}}</p>
    </main></template>`
  )
  const ui = await preview(dir)
  const h = ui.id('pair').h
  assert.ok(h >= 40)
  assert.equal(ui.id('pair').text, 'Station 1')
  assert.equal(ui.rgb.filter((p) => p === 0x189252).length, 960)
  ui.click('Measure')
  assert.ok(ui.find('Picked North · 350'), ui.texts())
  ui.tap('pair')
  ui.app.key(65537)
  ui.app.key(13)
  assert.equal(ui.id('pair').text, 'Station 2')
  assert.ok(ui.id('pair').h < h)
  ui.click('Measure')
  assert.ok(ui.find('Picked South · 350'), ui.texts())
})
