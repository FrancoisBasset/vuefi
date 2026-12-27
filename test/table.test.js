import test from 'node:test'
import assert from 'node:assert/strict'
import { scratch, preview } from './support.js'
import { compile } from '../src/compiler/index.js'
import fs from 'node:fs/promises'
import path from 'node:path'

async function panel(t, table, css = '', script = '') {
  const dir = await scratch(
    t,
    `<script setup>${script}</script>
    <template><main>${table}</main></template>
    <style>main{padding:0}table{width:360px}td,th{padding:4px;height:40px}${css}</style>`
  )
  const ui = await preview(dir, 640, 480)
  assert.equal(ui.fault(), '')
  return { ...ui, at: (x, y) => ui.rgb[y * 640 + x] }
}

test('spans stop at group boundaries, zero spans follow their own dynamic group, and captions can move', async (t) => {
  const ui = await panel(
    t,
    `
    <table :class="{bottom:bottom}">
      <caption id="caption">Inventory</caption>
      <thead><tr><th id="id" rowspan="3">Key</th><th>Label</th></tr></thead>
      <tbody>
        <tr><td rowspan="0" id="series">Group</td><td id="item">One</td></tr>
        <tr v-for="i in n"><td :id="'item'+i">{{i}}</td></tr>
      </tbody>
      <tfoot><tr><td id="total" colspan="2">Total</td></tr></tfoot>
    </table>
    <button @click="n++;bottom=!bottom">Append</button>`,
    'table{border-spacing:4px 2px}.bottom{caption-side:bottom}',
    'const n=ref(1);const bottom=ref(false)'
  )
  for (let i = 1; i <= 5; i++) {
    assert.equal(ui.id('series').h, 40 + i * 42)
    assert.equal(ui.id('series').x, ui.id('id').x)
    assert.equal(ui.id('item' + i).x, ui.id('item').x)
    assert.equal(ui.id('series').y + ui.id('series').h + 2, ui.id('total').y)
    assert.equal(ui.id('total').w, 360)
    assert.equal(ui.id('id').w, 178)
    if (i % 2) assert.equal(ui.id('caption').y, 0)
    else assert.equal(ui.id('caption').y, ui.id('total').y + 40)
    ui.click('Append')
  }
})

test('fixed tracks use explicit columns and the first visible row while automatic tracks respond to later cells', async (t) => {
  const ui = await panel(
    t,
    `
    <table :class="{pin:locked}">
      <colgroup><col width="50"/><col span="3"/></colgroup>
      <tr><th id="port">Port</th><th colspan="2" width="160" id="label">Label</th><th id="val">Value</th></tr>
      <tr><td>x</td><td id="a">a</td><td id="b">b</td><td :width="width" id="c">Value</td></tr>
    </table>
    <button @click="width=140">Grow</button>
    <button @click="locked=!locked">Layout</button>`,
    'table{table-layout:auto}.pin{table-layout:fixed}',
    'const width=ref(110);const locked=ref(true)'
  )
  const sizes = () => ['port', 'a', 'b', 'c'].map((name) => ui.id(name).w)
  assert.deepEqual(sizes(), [50, 80, 80, 150])
  ui.click('Grow')
  assert.deepEqual(sizes(), [50, 80, 80, 150])
  ui.click('Layout')
  assert.deepEqual(sizes(), [50, 85, 85, 140])
  ui.click('Layout')
  assert.equal(ui.id('label').w, 160)
})

test('balance short words and natural minimum text widths, then share an overconstrained box without losing a track', async (t) => {
  const ui = await panel(
    t,
    `
    <table :class="{pin:locked}">
      <tr><td id="big">MMMMMMMMMMMM</td><td id="small">A</td><td id="last">B</td></tr>
    </table>
    <button @click="locked=!locked">Lock</button>
    <table id="dense"><tr><td id="large" width="600">Title</td><td id="tiny">Other</td></tr></table>`,
    'table{width:240px}.pin{table-layout:fixed}',
    'const locked=ref(false)'
  )
  assert.ok(ui.id('big').w > 150)
  assert.equal(ui.id('big').h, 40)
  assert.ok(Math.abs(ui.id('small').w - ui.id('last').w) <= 1)
  assert.equal(ui.id('last').x + ui.id('last').w, 240)
  assert.ok(ui.id('tiny').w > 30)
  assert.equal(ui.id('large').w + ui.id('tiny').w, 240)
  ui.click('Lock')
  assert.equal(ui.id('big').w, 80)
})

test('collapsed edges choose one paint per pixel, use conflict priority and revert to independent spacing', async (t) => {
  const ui = await panel(
    t,
    `
    <table :class="{joint:joint}">
      <tr><td id="a">A</td><td id="b">B</td></tr>
      <tr><td id="c">C</td><td id="d">D</td></tr>
    </table>
    <button @click="joint=!joint">Switch</button>`,
    `.joint{border-collapse:collapse}
    table{border-spacing:6px 8px}
    td{border:3px solid red;background:white}
    #b{border-left:3px solid blue}
    #c{border-top:5px solid lime;border-right:4px solid rgba(0,0,255,0.5)}
    #d{border-top:hidden;border-left:3px solid blue}`,
    'const joint=ref(true)'
  )
  const { at } = ui
  assert.equal(ui.id('b').x, 180)
  assert.equal(ui.id('c').y, 40)
  const count = (length, get, color) =>
    Array.from({ length }, (_, i) => get(i)).filter((c) => c === color).length
  assert.equal(
    count(20, (i) => at(170 + i, 25), 0xff0000),
    3
  )
  assert.equal(
    count(20, (i) => at(170 + i, 25), 0x0000ff),
    0
  )
  assert.equal(
    count(20, (i) => at(70, 30 + i), 0x00ff00),
    5
  )
  assert.equal(
    count(20, (i) => at(250, 30 + i), 0xffffff),
    20
  )
  const ink = at(180, 61)
  assert.ok((ink & 255) === 255 && ink >>> 16 >= 126 && ink >>> 16 <= 128)
  assert.equal(
    count(20, (i) => at(170 + i, 61), ink),
    4
  )
  ui.click('Switch')
  assert.equal(ui.id('b').x, 183)
  assert.equal(ui.id('c').y, 48)
  assert.equal(
    count(20, (i) => at(170 + i, 25), 0xff0000),
    3
  )
  assert.equal(
    count(20, (i) => at(170 + i, 25), 0x0000ff),
    3
  )
  assert.equal(
    count(20, (i) => at(170 + i, 25), 0xffffff),
    14
  )
})

test('row and column spans split their shared edges at real neighbors, including double and hidden strokes', async (t) => {
  const ui = await panel(
    t,
    `
    <table>
      <thead><tr><th id="title" colspan="3">Full header</th></tr></thead>
      <tbody>
        <tr><td rowspan="0" id="left">L</td><td id="red">R</td><td id="blue">B</td></tr>
        <tr><td colspan="2" id="yellow">Y</td></tr>
      </tbody>
    </table>`,
    `table{border-collapse:collapse;table-layout:fixed}
    td,th{background:white;border:2px solid #dddddd}
    #left{border-right:4px dashed black;border-top:6px double #226644}
    #red{border-left:4px solid red;border-top:4px solid red}
    #blue{border-top:5px solid blue}
    #yellow{border-left:6px solid yellow;border-top:1px hidden black}`
  )
  const { at } = ui
  assert.equal(ui.id('left').h, 80)
  assert.deepEqual(
    Array.from({ length: 6 }, (_, k) => at(70, 37 + k)),
    [0x226644, 0x226644, 0xffffff, 0xffffff, 0x226644, 0x226644]
  )
  for (const x of [140, 210]) assert.equal(at(x, 39), 0xff0000)
  assert.equal(at(310, 41), 0xff)
  for (const x of [118, 119, 120, 121]) assert.equal(at(x, 62), 0xff0000)
  for (const x of [117, 118, 119, 120, 121, 122]) assert.equal(at(x, 109), 0xffff00)
  for (const x of [70, 160, 270]) assert.equal(at(x, 79), 0xffffff)
})

test('empty cells can hide their background without changing the box or a nested table', async (t) => {
  const ui = await panel(
    t,
    `
    <table id="outside" :class="{reveal:reveal}">
      <tr>
        <td id="blank">{{text}}</td>
        <td id="holder">
          <table id="inside"><tr><td id="inner"></td><td id="full">R</td></tr></table>
        </td>
      </tr>
    </table>
    <button @click="text='Ready'">Fill</button>
    <button @click="text='';reveal=true">Reveal</button>`,
    `#outside{empty-cells:hide;background:#ddccaa}
    #outside.reveal{empty-cells:show}
    #inside{width:128px;border-collapse:collapse}
    td{background:white;border:2px solid red}`,
    "const text=ref('');const reveal=ref(false)"
  )
  const pixel = (id, inset = 0) => {
    const a = ui.id(id)
    return ui.at(a.x + inset, a.y + inset)
  }
  assert.equal(pixel('blank'), 0xddccaa)
  assert.equal(pixel('inner'), 0xff0000)
  assert.equal(pixel('inner', 10), 0xffffff)
  assert.equal(pixel('holder'), 0xff0000)
  const w = ui.id('blank').w
  ui.click('Fill')
  assert.equal(pixel('blank'), 0xff0000)
  assert.equal(ui.id('blank').w, w)
  ui.click('Reveal')
  assert.equal(ui.id('blank').text, '')
  assert.equal(pixel('blank'), 0xff0000)
})

test('unused tables and border maps are removable, invalid values and spans fail visibly', async (t) => {
  const dir = await scratch(t)
  async function set(body, css = '') {
    await fs.writeFile(
      path.join(dir, 'App.vue'),
      `<template><main>${body}</main></template><style>table{${css}}</style>`
    )
  }
  await set('<p>No grid</p>')
  assert.match(compile(dir).body, /#define USE_TABLES 0/)
  const body = '<table><tr><td>Cell</td></tr></table>'
  await set(body)
  assert.match(compile(dir).body, /#define USE_COLLAPSE 0/)
  for (const css of ['table-layout:snap', 'caption-side:left', 'empty-cells:none', 'border-collapse:both']) {
    await set(body, css)
    assert.throws(
      () => compile(dir),
      (err) => err.line === 1
    )
  }
  await set('<table><tr><td rowspan="-1"/></tr></table>')
  assert.throws(() => compile(dir), /rowspan/)
  await set('<table><tbody><tr><td :rowspan="-1"/></tr></tbody></table>')
  assert.match((await preview(dir)).fault(), /cell span/)
  await set('<table><tr><td colspan="64"/><td/></tr></table>', 'border-collapse:collapse')
  assert.match((await preview(dir)).fault(), /64 columns/)
})

test('table height and minimums stretch flexible rows before positioning a spanning cell', async (t) => {
  const ui = await panel(
    t,
    `
    <table id="board" :class="{small:small}">
      <thead><tr style="height:46px"><th colspan="2" id="head">Legend</th></tr></thead>
      <tbody id="group">
        <tr><td rowspan="0" id="both">Display</td><td id="one">Pixels</td></tr>
        <tr><td id="two">Colors</td></tr>
      </tbody>
    </table>
    <button @click="small=!small">Resize</button>`,
    'table{height:252px;border-spacing:0 3px}.small{height:auto;min-height:180px}',
    'const small=ref(false)'
  )
  for (const height of [252, 180, 252]) {
    assert.equal(ui.id('board').h, height)
    assert.equal(ui.id('head').h, 46)
    assert.equal(ui.id('group').h, height - 49)
    assert.equal(ui.id('both').h, height - 49)
    assert.equal(ui.id('two').y + ui.id('two').h, height)
    assert.equal(ui.id('one').h, ui.id('two').h)
    ui.click('Resize')
  }
})
