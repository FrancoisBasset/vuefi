import test from 'node:test'
import assert from 'node:assert/strict'
import { compile } from '../src/compiler/index.js'
import { build } from '../src/build.js'
import { preview, scratch, simulate, makeRecipe } from './support.js'

async function page(t, body, css, width = 500, height = 400) {
  const dir = await scratch(
    t,
    `<script setup>const toggle=ref(false)</script>
 <template><main>${body}</main></template><style>
 main{padding:0;gap:0}${css}
 </style>`
  )
  const ui = await preview(dir, width, height)
  const bounds = (id) => {
    const { x, y, w, h } = ui.id(id)
    return [x, y, w, h]
  }
  return { ...ui, bounds }
}

test('nested min, max and clamp retain signs, font, viewport and parent units', async (t) => {
  const ui = await page(
    t,
    `<section><div id="a"/><div id="b"/><div id="c"/><div id="d"/><div id="e"/><div id="f"/></section>`,
    `
 section{width:400px;gap:0}
 div{height:max(10px,4vh)}
 #a{width:min(90%, 32vw + 2rem, 250px)}
 #b{width:calc(100% - min(12%, 40px) * 2)}
 #c{width:clamp(200px, 30%, 192px)}
 #d{width:clamp(none,max(60%, 10em), 350px);font-size:30px}
 #e{width:clamp(50%, 12vw, none)}
 #f{width:min(calc(50% * max(1,2)), 100% - max(4%, 2vw), 130%)}`
  )
  assert.deepEqual(
    ['a', 'b', 'c', 'd', 'e', 'f'].map((id) => ui.id(id).w),
    [192, 320, 200, 300, 200, 384]
  )
  assert.equal(ui.id('f').h, 16)
})

test('percentage padding and margins use the containing width on all sides and retain exact borders', async (t) => {
  const ui = await page(
    t,
    `<section id="outer"><div id="inner"><p id="a">ok</p></div><div id="after"/></section>`,
    `
 section{box-sizing:border-box;width:450px;padding:0 5%;gap:0}
 #inner{margin:5% -2.5% 2.5% 10%;padding:5% 10% 12.5% 2%;box-sizing:content-box;border:3px solid red;border-left-width:6px;width:200px}
 #a{height:25px;background:lime}
 #after{height:12px}`
  )
  assert.deepEqual(ui.bounds('inner'), [65, 20, 257, 101])
  assert.deepEqual(ui.bounds('a'), [79, 43, 200, 25])
  assert.deepEqual(ui.bounds('after'), [25, 131, 400, 12])
  assert.equal(ui.rgb[43 * 500 + 79], 0x00ff00)
})

test('grid gaps use their own content axes and edge percentages see the final spans', async (t) => {
  const ui = await page(
    t,
    `<section><div id="x"><div id="a"/></div><div/><div id="y"><div id="b"/></div></section>`,
    `
 section{width:400px;height:200px;display:grid;grid-template-columns:1fr 1fr;grid-template-rows:1fr 1fr;gap:10% calc(10% + 0px)}
 #x,#y{padding:10%;box-sizing:border-box}
 #y{grid-column:span 2}
 #a,#b{height:6px}`
  )
  assert.deepEqual(ui.bounds('x'), [0, 0, 180, 90])
  assert.deepEqual(ui.bounds('a'), [18, 18, 144, 6])
  assert.deepEqual(ui.bounds('y'), [0, 110, 400, 90])
  assert.deepEqual(ui.bounds('b'), [40, 150, 320, 6])
})

test('the inset shorthand tracks a new containing block and pointer hits remain aligned', async (t) => {
  const ui = await page(
    t,
    `<section :class="{small:toggle}"><button id="go" @click="toggle=!toggle">change</button></section>`,
    `
 section{position:relative;width:400px;height:240px}
 section.small{width:200px;height:160px}
 button{position:absolute;inset:calc(25% - 8px) 12.5% max(10%, 20px) min(10%, 32px);background:#2763e8;border:0;outline-width:0}`
  )
  assert.deepEqual(ui.bounds('go'), [32, 52, 318, 164])
  ui.tap('go', 0.2)
  assert.deepEqual(ui.bounds('go'), [20, 32, 155, 108])
  ui.tap('go', 0.2)
  assert.deepEqual(ui.bounds('go'), [32, 52, 318, 164])
})

test('length comparisons reject unit conflicts and malformed function arguments at the declaration', async (t) => {
  for (const [css, error] of [
    ['width:max(5%,2)', /lengths to lengths/],
    ['width:min(20px,)', /another argument/],
    ['width:clamp(10px,20px)', /preferred/],
    ['gap:4px 5px 6px', /two lengths/],
    ['padding:-10%', /non-negative/],
    ['margin:1% 2% 3% 4% 5%', /four lengths/],
    ['height:min(20px / 0,3vh)', /nonzero/],
    ['inset:min(5px 4%)', /commas/],
    ['gap:calc(1% + 2)', /lengths to lengths/]
  ]) {
    const dir = await scratch(
      t,
      `<template><p>Hello</p></template>
 <style>p{${css}}</style>`
    )
    assert.throws(
      () => compile(dir),
      (e) => e.line === 2 && error.test(e.message)
    )
  }
})

test('bound percentages update margins, gutters, flex basis, inset and widths above 100%', async (t) => {
  const ui = await page(
    t,
    `
 <section :style="{paddingLeft:(toggle?20:10)+'%', columnGap:(toggle?5:10)+'%'}">
  <div id="a" :style="{flexBasis:(toggle?50:25)+'%'}"/>
  <div id="b" :style="{marginLeft:(toggle?-5:10)+'%'}"/>
 </section>
 <div id="out" :style="{width:(toggle?110:120)+'%'}"/>
 <button id="pin" :style="{left:(toggle?40:10)+'%'}" @click="toggle=!toggle">move</button>`,
    `
 section{display:flex;width:450px;box-sizing:border-box;height:40px}
 #b{width:24px}#out{height:20px}
 button{position:absolute;top:80px}`
  )
  assert.deepEqual(ui.bounds('a'), [50, 0, 100, 40])
  assert.equal(ui.id('b').x, 230)
  assert.equal(ui.id('out').w, 600)
  assert.equal(ui.id('pin').x, 50)
  ui.tap('pin')
  assert.deepEqual(ui.bounds('a'), [100, 0, 175, 40])
  assert.equal(ui.id('b').x, 275)
  assert.equal(ui.id('pin').x, 200)
  assert.equal(ui.id('out').w, 550)
})
test('relative gaps and padding stay stable during repeated cross-axis stretch', async (t) => {
  const ui = await page(
    t,
    `<section><div id="col"><div id="a"/><div id="b"/></div><div style="width:100px;height:200px"/></section><button id="go" @click="toggle=!toggle">refresh</button>`,
    `
 section{display:flex;width:400px}
 #col{display:flex;flex-direction:column;width:300px;box-sizing:border-box;padding:5%;gap:max(4px,10%)}
 #a,#b{height:25px}`
  )
  for (let i = 0; i < 5; i++) {
    assert.deepEqual(ui.bounds('a'), [20, 20, 260, 25])
    assert.deepEqual(ui.bounds('b'), [20, 61, 260, 25])
    ui.tap('go')
  }
})

test('the guide keeps the buoy at the waterline on phones, tablets and widescreen GOP', async (t) => {
  const dir = await scratch(t)
  await makeRecipe(dir, 'responsive')
  const { data } = await build(dir, { preview: true })
  for (const [w, h] of [
    [320, 480],
    [360, 540],
    [440, 600],
    [441, 600],
    [800, 600],
    [1280, 800],
    [1920, 1080]
  ]) {
    const ui = await simulate(data, w, h)
    const card = ui.id('station'),
      basin = ui.id('basin')
    assert.equal(card.w, Math.min(660, w - 2 * Math.min(68, Math.round(w * 0.05))))
    assert.ok(Math.abs(card.x * 2 + card.w - w) <= 1)
    assert.ok(card.y >= 0 && card.y + card.h <= h)
    assert.ok(ui.id('switch').x + ui.id('switch').w <= basin.x + basin.w)
    const low = ui.id('water').y
    for (const level of [0, 1, 0]) {
      const buoy = ui.id('buoy'),
        water = ui.id('water')
      assert.equal(water.y, level ? basin.y + 66 : low)
      assert.equal(buoy.y, water.y - 48)
      assert.ok(buoy.y >= basin.y && buoy.y + buoy.h <= basin.y + basin.h)
      assert.ok(Math.abs(2 * (buoy.x - basin.x) + buoy.w - basin.w) <= 1)
      ui.tap('switch')
    }
  }
})
test('absolute, fixed and modal padding resolve against their own containing blocks', async (t) => {
  const ui = await page(
    t,
    `
 <section><div id="abs"><div id="a"/></div>
 <div id="fixed"><div id="b"/></div></section>
 <dialog open id="modal"><div id="c"/></dialog>`,
    `
 section{position:relative;width:200px;height:120px}
 #abs,#fixed,#modal{padding:10%;width:180px;box-sizing:border-box;border:0}
 #abs{position:absolute;inset:0 auto auto 0}
 #fixed{position:fixed;inset:0 auto auto 0}
 #a,#b,#c{height:5px}`
  )
  assert.deepEqual(ui.bounds('a'), [20, 20, 140, 5])
  assert.deepEqual(ui.bounds('b'), [50, 50, 80, 5])
  assert.equal(ui.id('c').x - ui.id('modal').x, 50)
  assert.equal(ui.id('c').w, 80)
})
