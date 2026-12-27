import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import test from 'node:test'
import { compile } from '../src/compiler/index.js'
import { preview, scratch } from './support.js'

async function boxes(t, n, css, width = 480, height = 320) {
  const dir = await scratch(
    t,
    `<template><main><p v-for="i in ${n}" :key="i">{{ i }}</p></main></template>
  <style>main{display:grid;padding:0;gap:0}${css}</style>`
  )
  const ui = await preview(dir, width, height)
  return Array.from({ length: n }, (_, i) => {
    const { x, y, w, h } = ui.find(String(i + 1))
    return [x, y, w, h]
  })
}

test('named grid areas reshape nested grids, including conditional items and keyboard focus', async (t) => {
  const source = await fs.readFile(new URL('./fixtures/grid.vue', import.meta.url), 'utf8')
  const ui = await preview(await scratch(t, source), 640, 480)
  assert.deepEqual(ui.find('Swap sides'), { x: 28, y: 80, w: 136, h: 40, text: 'Swap sides' })
  assert.deepEqual(ui.find('3 stops'), { x: 188, y: 420, w: 436, h: 44, text: '3 stops' })
  assert.equal(ui.find('Stop 1').h, 224)
  assert.equal(ui.find('Stop 2').x, 410)
  ui.app.key(13)
  assert.equal(ui.find('Swap sides').x, 476)
  assert.equal(ui.find('3 stops').x, 16)
  ui.app.key(9)
  ui.app.key(13)
  assert.equal(ui.find('Stop 5').x, 238)
  assert.equal(ui.find('Stop 5').y, 300)
  ui.app.key(13)
  assert.ok(!ui.find('Stop 5'))
  ui.click('Swap sides')
  assert.equal(ui.find('3 stops').x, 188)
})

test('fixed tracks, fractional rows, spans, end lines, justify-content and place-self', async (t) => {
  const layout = await boxes(
    t,
    5,
    `
  main{grid-template:40px 0.5fr 1.5fr / 20% repeat(2, 112px);gap:8px;justify-content:center}
  p:first-child{grid-row:1 / 3;grid-column:2 / -1}
  p:nth-child(2){grid-column:1;grid-row:span 2}
  p:nth-child(3){grid-area:3/3;place-self:center end;width:48px;height:24px}
  p:nth-child(4){grid-column-end:2;grid-row-start:-2}
  p:last-child{grid-row-end:-1;grid-column:span 1 / 3}`
  )
  assert.deepEqual(layout, [
    [176, 0, 232, 114],
    [72, 0, 96, 114],
    [360, 209, 48, 24],
    [72, 122, 96, 198],
    [176, 122, 112, 198]
  ])
})

test('dense placement fills holes and explicit cells have priority over earlier auto items', async (t) => {
  const layout = await boxes(
    t,
    5,
    `
  main{grid-template-columns:repeat(3,minmax(0,1fr));grid-auto-rows:30px 60px;grid-auto-flow:row dense}
  p:nth-child(1),p:nth-child(2){grid-column:span 2}
  p:last-child{grid-area:2/1}`
  )
  assert.deepEqual(layout, [
    [0, 0, 320, 30],
    [160, 30, 320, 60],
    [320, 0, 160, 30],
    [0, 90, 160, 30],
    [0, 30, 160, 60]
  ])
})

test('column flow, repeating implicit columns, viewport and relative sizes', async (t) => {
  const layout = await boxes(
    t,
    5,
    `
  main{grid-template-rows:repeat(2,2rem);grid-auto-columns:6em 25vw;grid-auto-flow:column;place-content:end space-between}
  p:first-child{grid-row:span 2}`
  )
  assert.deepEqual(layout, [
    [0, 256, 96, 64],
    [180, 256, 120, 32],
    [180, 288, 120, 32],
    [384, 256, 96, 32],
    [384, 288, 96, 32]
  ])
})

test('intrinsic tracks measure content and overlapping items share the same cell', async (t) => {
  const layout = await boxes(
    t,
    5,
    `
    main{grid-template-columns:auto minmax(64px,1fr)}
    p:first-child{width:120px;height:32px}
    p:nth-child(2){grid-column:2;grid-row:1 / 3;height:98px}
    p:nth-child(3){grid-row:2;grid-column:1}
    p:nth-child(4),p:nth-child(5){grid-area:3 / 1 / 4 / -1}`
  )
  assert.deepEqual(layout, [
    [0, 0, 120, 32],
    [120, 0, 360, 98],
    [0, 55, 120, 43],
    [0, 98, 480, 20],
    [0, 98, 480, 20]
  ])
})

test('invalid grids fail with a source diagnostic and out-of-range placement stops before drawing', async (t) => {
  const dir = await scratch(t)
  for (const [css, reason] of [
    ['grid-template-areas:"a a" "a b"', /rectangular/],
    ['grid-template-areas:"a a" "b"', /rectangle/],
    ['grid-template-columns:repeat(20,1fr 2fr)', /32/],
    ['grid-column:span 3 / span 2', /just one/],
    ['grid-row:0 / 2', /Invalid grid-row/],
    ['grid-auto-flow:column row', /row or column/],
    ['grid-template-rows:repeat(auto-fit,minmax(25px,1fr))', /column list/],
    ['grid-template-columns:minmax(5fr,1fr)', /Invalid grid length/],
    ['grid-template-columns:fit-content(2fr)', /Invalid grid length/],
    ['grid-template-rows:fit-content(auto)', /non-negative length/],
    ['grid-template-rows:fit-content(max-content)', /non-negative length/],
    ['grid-template-columns:repeat(auto-fit,minmax(min-content,1fr))', /positive pixel minimum/],
    ['grid-template-columns:minmax(0,fit-content(60px))', /Invalid grid length/],
    ['width:fit-content(-4px)', /non-negative length/],
    ['width:fit-content()', /non-negative length/],
    ['flex-basis:fit-content(60px,120px)', /complete length expression/],
    ['min-width:fit-content(10fr)', /length|unit/]
  ]) {
    await fs.writeFile(
      path.join(dir, 'App.vue'),
      `<template><main /></template><style>main { ${css} }</style>`
    )
    assert.throws(
      () => compile(dir, { check: true }),
      (e) => e.message.includes('App.vue') && reason.test(e.message)
    )
  }
  await fs.writeFile(
    path.join(dir, 'App.vue'),
    `<template><main><p>Overflow</p></main></template><style>main{display:grid}p{grid-column:33}</style>`
  )
  const ui = await preview(dir)
  assert.match(ui.fault(), /32 columns/)
})

test('auto rows relay their final height to stretched columns and nested grids', async (t) => {
  const dir = await scratch(
    t,
    `<script setup>const tall=ref(false)</script>
  <template><main @keydown.f1="tall=!tall"><section>
    <div id="size" :style="{height:tall?230:150}"/>
    <article><p id="top">Top</p><div class="space"/><p id="bottom">Bottom</p></article>
    <aside><div/><div id="half"/></aside>
  </section></main></template>
  <style>main{padding:0}section{display:grid;grid-template-columns:repeat(3,1fr)}
    .space{flex:1}article{padding:5px}aside{display:grid;grid-template-rows:1fr 1fr}
  </style>`
  )
  const ui = await preview(dir, 480, 320)
  for (const height of [150, 230, 150]) {
    const bottom = ui.id('bottom'),
      half = ui.id('half')
    assert.equal(bottom.y + bottom.h, height - 5)
    assert.equal(half.y, height / 2)
    assert.equal(half.h, height / 2)
    ui.app.key(65547)
  }
})
