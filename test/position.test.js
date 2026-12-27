import test from 'node:test'
import assert from 'node:assert/strict'
import { preview, scratch } from './support.js'

async function panel(t, body, css, script = '') {
  const dir = await scratch(
    t,
    `${script}<template><main>${body}</main></template>
 <style>main{padding:0;gap:0}${css}</style>`
  )
  const ui = await preview(dir, 400, 320)
  const box = (name) => {
    const { x, y, w, h } = ui.id(name)
    return [x, y, w, h]
  }
  return { ui, box }
}

test('a centered absolute button follows its immediate flex container, without consuming a gap or moving focus', async (t) => {
  const { ui, box } = await panel(
    t,
    `<header/><section :class="{ flipped }"><p id="a"/><p id="b"/><button id="hit" @click="flipped = !flipped">Go</button></section>`,
    `
 header{height:20px}
 section{margin-left:20px;padding:8px 12px;width:300px;height:120px;display:flex;align-items:center;justify-content:center;gap:10px}
 section.flipped{justify-content:flex-end;align-items:flex-start}
 p {width:50px;height:40px}
 button{position:absolute;width:60px;height:30px;margin:auto;background:#205781;outline-width:0;border:0}`,
    '<script setup>const flipped = ref(false)</script>'
  )
  assert.deepEqual(box('a'), [115, 60, 50, 40])
  assert.deepEqual(box('b'), [175, 60, 50, 40])
  assert.deepEqual(box('hit'), [140, 65, 60, 30])
  assert.equal(ui.rgb[70 * 400 + 145], 0x205781)
  ui.tap('hit')
  assert.deepEqual(box('hit'), [248, 28, 60, 30])
  assert.ok(ui.id('hit').focused)
  assert.deepEqual(box('b'), [258, 28, 50, 40])
  ui.app.key(13)
  assert.deepEqual(box('hit'), [140, 65, 60, 30])
})

test('row and column reversal use each physical margin and never apply the static origin to a definite edge', async (t) => {
  const { box } = await panel(
    t,
    `<div><p id="x"/><p id="y"/><p id="z"/></div><section><p id="u"/><p id="v"/></section>`,
    `
 div,section{display:flex;width:240px;height:120px;padding:10px;justify-content:flex-start;align-items:center}
 div{flex-flow:row-reverse wrap-reverse}
 p{position:absolute;width:40px;height:20px;margin:2px 6px 4px 8px}
 #y{align-self:flex-start;left:25%}
 #z{top:0;align-self:start}
 section{flex-direction:column-reverse;direction:rtl}
 #u{align-self:start}
 #v{align-self:self-end;bottom:16px}`
  )
  assert.deepEqual(box('x'), [184, 49, 40, 20])
  assert.deepEqual(box('y'), [108, 86, 40, 20])
  assert.deepEqual(box('z'), [184, 2, 40, 20])
  assert.deepEqual(box('u'), [184, 206, 40, 20])
  assert.deepEqual(box('v'), [18, 280, 40, 20])
})

test('paired insets resolve against the padding box, then distribute remaining space to auto margins or self alignment', async (t) => {
  const { box } = await panel(
    t,
    `<section><p id="paired"/><p id="single"/><p id="area"/><p id="max"/><p id="fill"/></section>`,
    `
 section{box-sizing:border-box;position:relative;width:300px;height:240px;padding:20px;border:4px solid black;border-left-width:12px}
 p{position:absolute;width:80px;height:40px;inset:10px 12px}
 #paired{margin:auto}
 #single{margin-left:auto;margin-bottom:auto}
 #area{place-self:end center}
 #max{inset:0;width:50%;max-width:90px;max-height:30px;place-self:center end}
 #fill{width:auto;height:auto}
 `
  )
  assert.deepEqual(box('paired'), [114, 100, 80, 40])
  assert.deepEqual(box('single'), [204, 14, 80, 40])
  assert.deepEqual(box('area'), [114, 186, 80, 40])
  assert.deepEqual(box('max'), [206, 105, 90, 30])
  assert.deepEqual(box('fill'), [24, 14, 260, 212])
})

test('positioned grid areas track named cells and numbered edges in RTL without occupying cells', async (t) => {
  const { ui, box } = await panel(
    t,
    `<section :class="{rtl}"><p id="a"/><p id="b"/><button id="toggle" @click="rtl=!rtl">Move</button><b id="whole"/><b id="part"/><b id="auto"/><b id="missing"/></section>`,
    `
 section {position:relative;display:grid;padding:10px;width:370px;height:200px;gap:10px;grid-template:60px 110px / 140px 200px;grid-template-areas:"first second" "first rest"}
 .rtl{direction:rtl}
 button,b{position:absolute}
 button{grid-area:second;width:80px;height:20px;place-self:center;z-index:5}
 #whole{grid-area:first;inset:0}
 #part{grid-column:span 2 / -1;grid-row:2 / 3;inset:10% 5%}
 #auto{grid-column:2;grid-row-end:2;inset:0}
 #missing{grid-area:4/4/20/20;inset:0}
 `,
    '<script setup>const rtl = ref(false)</script>'
  )
  assert.deepEqual(box('a'), [10, 10, 140, 60])
  assert.deepEqual(box('b'), [160, 10, 200, 60])
  assert.deepEqual(box('whole'), [10, 10, 140, 180])
  assert.deepEqual(box('part'), [27, 91, 316, 88])
  assert.deepEqual(box('toggle'), [220, 30, 80, 20])
  assert.deepEqual(box('auto'), [160, 0, 210, 70])
  assert.deepEqual(box('missing'), [0, 0, 370, 200])
  ui.tap('toggle')
  assert.deepEqual(box('a'), [220, 10, 140, 60])
  assert.deepEqual(box('toggle'), [70, 30, 80, 20])
  assert.deepEqual(box('whole'), [220, 10, 140, 180])
  assert.deepEqual(box('auto'), [0, 0, 210, 70])
  assert.deepEqual(box('part'), [27, 91, 316, 88])
})

test('static wrappers neither reserve grid space nor overwrite an absolute cell at a nested grid', async (t) => {
  const { box } = await panel(
    t,
    `<div><section><p id="a"/><p id="b"/><b id="outer"/></section><aside><b id="inner"/></aside></div>`,
    `
 div{display:grid;position:relative;grid-template:100px / 140px 240px;gap:10px}
 section,aside{display:grid;grid-template:100px / 50px 1fr}
 aside{position:relative}
 b{position:absolute;grid-column:2 / -1;inset:0}
 `
  )
  assert.deepEqual(box('a'), [0, 0, 50, 100])
  assert.deepEqual(box('b'), [50, 0, 90, 100])
  assert.deepEqual(box('outer'), [150, 0, 240, 100])
  assert.deepEqual(box('inner'), [200, 0, 190, 100])
})

test('fixed anchors keep the pre-scroll flex position, ordinary ones follow the scroller', async (t) => {
  const { ui, box } = await panel(
    t,
    `<div ref="pane"><header/><section><p id="fixed"/><p id="move"/></section><footer/></div><button @click="pane.scrollTop = 50">Down</button>`,
    `
 div{margin-top:12px;width:220px;height:180px;overflow:auto}
 header{height:60px}
 section{display:flex;width:220px;height:120px;align-items:center;justify-content:center}
 p{position:absolute;width:60px;height:40px}
 #fixed{position:fixed;right:0}
 footer{height:200px}
 `,
    '<script setup>const pane = ref(null)</script>'
  )
  assert.deepEqual(box('move'), [80, 112, 60, 40])
  assert.deepEqual(box('fixed'), [340, 112, 60, 40])
  ui.app.key(13)
  assert.deepEqual(box('move'), [80, 62, 60, 40])
  assert.deepEqual(box('fixed'), [340, 112, 60, 40])
})

test('a block anchor starts after its previous sibling, ignoring hidden boxes and other overlays', async (t) => {
  const { box } = await panel(
    t,
    `<div><header/><p id="a"/><b/><p id="b"/><footer id="c"/></div>`,
    `
 div{display:block;width:300px;padding:8px;row-gap:12px;direction:rtl}
 header{height:32px;margin-bottom:4px}
 p{position:absolute;width:120px;height:36px;margin:2px 6px}
 b{display:none}
 footer{height:32px}
 `
  )
  assert.deepEqual(box('a'), [166, 58, 120, 36])
  assert.deepEqual(box('b'), box('a'))
  assert.equal(box('c')[1], 56)
})

test('reactive spans use only the selected lines after a resize and keep fit-sized controls centered', async (t) => {
  const { ui, box } = await panel(
    t,
    `
 <section>
   <button id="action" :style="{gridColumnStart: column}" @click="column = 3 - column">Click</button>
   <b id="bounds" :style="{gridColumnStart: column}"/>
 </section>`,
    `
 section{display:grid;position:relative;width:100%;height:100px;grid-template:auto / 1fr 1fr;gap:8px}
 button,b{position:absolute;grid-column-end:span 1;inset:0}
 button{z-index:2;place-self:center;padding:8px}
 `,
    '<script setup>const column = ref(1)</script>'
  )
  const { w, h } = ui.id('action')
  assert.deepEqual(box('bounds'), [0, 0, 196, 100])
  assert.ok(w > 20 && w < 100 && h > 20 && h < 90)
  assert.deepEqual(box('action'), [Math.floor((196 - w) / 2), Math.floor((100 - h) / 2), w, h])
  ui.tap('action')
  assert.deepEqual(box('bounds'), [204, 0, 196, 100])
  ui.app.init(640, 320)
  const expected = ui.id('bounds')
  assert.equal(expected.w, 316)
  assert.equal(ui.id('action').x, expected.x + Math.floor((316 - w) / 2))
})

test('an absolute child catches a missing grid area even without any normal siblings', async (t) => {
  const dir = await scratch(
    t,
    `<template><main><p>Here</p></main></template>
 <style>main{display:grid;position:relative;grid-template-areas:"status"}p{position:absolute;grid-area:missing}</style>`
  )
  const ui = await preview(dir)
  assert.match(ui.fault(), /Unknown grid-area/)
})
