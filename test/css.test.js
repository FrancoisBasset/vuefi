import fs from 'node:fs/promises'
import path from 'node:path'
import { PNG } from 'pngjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { makeFraming } from './framing.js'
import { compile } from '../src/compiler/index.js'
import { preview, scratch } from './support.js'

async function sheet(t, template, css, script = '', w = 480, h = 320) {
  const folder = await scratch(
    t,
    `<script setup>${script}</script>
    <template><main>${template}</main></template>
    <style>main{padding:0;gap:0}${css}</style>`
  )
  const ui = await preview(folder, w, h)
  const pixel = (x, y) => ui.rgb[y * w + x]
  const at = (name, x = 2, y = 2) => {
    const a = ui.id(name)
    return pixel(a.x + x, a.y + y)
  }
  return { ...ui, pixel, at }
}
test('flex weight caps, min sizes, order, wrap, reverse and asymmetric spacing', async (t) => {
  const ui = await sheet(
    t,
    `<section><p>A</p><p>B</p><p>C</p></section>
  <div><p>D</p><p>E</p><p>F</p></div><article><p>G</p><p>H</p></article>`,
    `main{padding:3px 4px 5px 6px}
   section,div,article{display:flex;flex-direction:row;width:300px;gap:5px 10px}
   section p{flex:1}
   section p:first-child{min-width:120px}
   section p:last-child{max-width:60px}
   div{flex-wrap:wrap}
   div p{width:128px}
   div p:nth-child(2){order:-1}
   article{flex-direction:row-reverse}
   article p{flex: 0 1 200px}
   article p:last-child{margin-left:10px}`
  )
  assert.deepEqual(
    ['A', 'B', 'C'].map((s) => ui.find(s).w),
    [120, 100, 60]
  )
  assert.deepEqual(ui.find('A'), { x: 6, y: 3, w: 120, h: 20, text: 'A' })
  assert.equal(ui.find('E').x, 6)
  assert.equal(ui.find('D').x, 144)
  assert.equal(ui.find('F').y - ui.find('D').y, 25)
  assert.equal(ui.find('G').x, 166)
  assert.equal(ui.find('H').x, 16)
  assert.equal(ui.find('H').w, 140)
})
test('fr tracks, span, auto-fit, media queries, rem, em, viewport units and calc()', async (t) => {
  const ui = await sheet(
    t,
    `<div><p>A</p><p>B</p><p>C</p><p>D</p></div>
    <section><p v-for="i in 4">{{i}}</p></section> <aside>Z</aside>`,
    `main{font-size:20px}
  div{display:grid;grid-template-columns:100px 1fr 2fr;gap:8px 10px}
  div p{height:2em}
  div p:nth-child(3){grid-column:span 2}
  section{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:15px}
  aside{width:calc(100% - 2rem);height:10vh;margin:0 auto}
  @media (max-width: 500px) { aside{padding-left:5vw;text-transform:lowercase} }`
  )
  assert.equal(ui.find('A').w, 100)
  assert.equal(ui.find('B').w, 120)
  assert.equal(ui.find('C').w, 230)
  assert.equal(ui.find('D').w, 240)
  assert.equal(ui.find('D').y, 48)
  assert.equal(ui.find('2').x, 165)
  assert.equal(ui.find('4').x, 0)
  assert.deepEqual(ui.find('z'), { text: 'z', x: 16, y: 88 + 25 + 15 + 25, w: 448, h: 32 })
})
test('cascade, static/conditional class lists, object style arrays and :hover/:active/:focus', async (t) => {
  const ui = await sheet(
    t,
    `<section class="group" id="box">
    <button id="fire" class="base" :class="['chip',{enabled:ok}]" :style="[{width: length+'px'}, ok ? {color:'#090'} : null]" @click="ok=!ok;length+=20">Toggle</button>
    <p id="out" :style="{backgroundColor:ink,width:length+'%'}">Status</p>
  </section>`,
    `:root{--accent:#112233}
  button{border:0;outline-width:0;background:red}
  .group button.chip{background:var(--accent)}
  .group > button.base.enabled{background:lime}
  #box button:hover{background:#ff00ff}
  #box button:active{background:blue}
  #box:focus-within p{height:33px}
  #box p{color:red}
  p{color:white!important}`,
    `const ok=ref(false)
  const length=ref(80)
  const ink=ref('#446688')`
  )
  assert.equal(ui.at('fire'), 0x112233)
  assert.equal(ui.at('out'), 0x446688)
  assert.equal(ui.id('out').w, 384)
  assert.equal(ui.id('out').h, 33)
  ui.app.pointer(3, 3, 0)
  assert.equal(ui.at('fire'), 0xff00ff)
  ui.app.pointer(3, 3, 1)
  assert.equal(ui.at('fire'), 0xff)
  assert.equal(ui.id('fire').w, 100)
  assert.equal(ui.id('out').w, 480)
  ui.app.pointer(303, 26, 0)
  assert.equal(ui.at('fire'), 0x00ff00)
  assert.ok(ui.rgb.includes(0xffffff))
})
test('form state, disabled, checked, validation, attribute, structural and negated selectors', async (t) => {
  const ui = await sheet(
    t,
    `<input id="name" required v-model="name"/><input id="tick" type="checkbox"/>
    <button id="disabled" disabled>inactive</button><div id="lab"><p>hello</p></div>`,
    `input:required:invalid{background:#fea}
    input:valid{background:lime}
    input[type="checkbox"]:checked{width:32px}
    button:disabled{width:62px}
    main > div:not(.ignore) p:only-child{text-transform:uppercase}`,
    `const name=ref('')`
  )
  assert.equal(ui.at('name'), 0xffeeaa)
  ui.type('Ada')
  assert.equal(ui.at('name'), 0x00ff00)
  ui.tap('tick')
  assert.equal(ui.id('tick').w, 32)
  assert.equal(ui.id('disabled').w, 62)
  assert.ok(ui.find('HELLO'))
})
test('fixed, relative and absolute positioning share hit order, visibility and clips', async (t) => {
  const ui = await sheet(
    t,
    `<section>
    <button id="high" @click="n=5">High</button><button id="low" @click="n=1">Low</button>
    <button id="hidden" style="visibility:hidden" @click="n=2">Hidden</button>
    <span id="over">ignored</span>
  </section><div id="badge">{{n}}</div>
  <p v-for="i in 20">Long</p>`,
    `section{position:relative;left:40px;height:60px;width:200px;overflow:hidden}
  button,#over{position:absolute;left:25%;top:20px;width:100px;height:64px;border:0;outline-width:0}
  #high{z-index:3;background:lime}
  #low{z-index:2;background:red}
  #hidden{z-index:4;background:blue}
  #over{z-index:5;pointer-events:none}
  #badge{position:fixed;right:8px;bottom:10px;width:40px;height:20px;z-index:2}
  `,
    `const n=ref(0)`
  )
  assert.equal(ui.id('high').x, 90)
  assert.equal(ui.pixel(91, 21), 0x00ff00)
  assert.equal(ui.pixel(91, 66), 0xffffff)
  ui.app.pointer(91, 66, 1)
  assert.equal(ui.id('badge').text, '0')
  ui.app.pointer(92, 23, 1)
  assert.equal(ui.id('badge').text, '5')
  ui.app.pointer(361, 222, 0, -2)
  assert.equal(ui.id('badge').y, 290)
  assert.equal(ui.id('badge').x, 432)
  assert.equal(ui.id('high').y, -76)
})
test('nested scrolling, sticky table header, column spacing, scroll events and page scroll chaining', async (t) => {
  const ui = await sheet(
    t,
    `<div id="viewport" @scroll="ticks++"><table><thead id="head"><tr><th>Title</th><th>X</th></tr></thead><tbody>
    <tr v-for="i in 10"><td>Row {{i}}</td><td>Cell</td></tr>
  </tbody></table></div><p id="out">Scroll {{ticks}}</p><div style="height:500px"/>`,
    `#viewport{height:120px;overflow:auto}
      table{border-spacing:4px 3px}
      thead{position:sticky;top:0;background:#456789}
      th,td{height:30px}
      td{background:#f1f1f1}`,
    `const ticks=ref(0)`
  )
  assert.equal(ui.find('X').x, 242)
  assert.equal(ui.find('Row 1').y, 33)
  ui.app.pointer(42, 72, 0, -2)
  assert.equal(ui.id('head').y, 0)
  assert.equal(ui.pixel(1, 1), 0x456789)
  assert.equal(ui.id('out').y, 120)
  assert.equal(ui.id('out').text, 'Scroll 1')
  assert.equal(ui.find('Row 1').y, -63)
  ui.app.pointer(42, 72, 0, -16)
  ui.app.pointer(42, 72, 0, -1)
  assert.equal(ui.id('out').y, 72)
})
test('gradients, shadows, custom corners and transparent compositing change actual pixels', async (t) => {
  const ui = await sheet(
    t,
    `<div id="line"/><div id="circle"/><div id="shaded"/><div id="faint"/>`,
    `div{width:101px;height:50px}
      #line{background:linear-gradient(to right,#f00, hsl(120,100%,50%) 50%, #00f)}
      #circle{background-image:radial-gradient(circle,#fff,#000)}
      #shaded{background:rgb(255 0 0 / 50%);border-radius:16px 0 8px 0;box-shadow:8px 0 0 #123456}
      #faint{background:black;opacity:0.5}`
  )
  assert.equal(ui.pixel(0, 0), 0xff0000)
  assert.equal(ui.pixel(50, 5), 0x00ff00)
  assert.equal(ui.pixel(100, 5), 0x0000ff)
  assert.ok(ui.pixel(50, 75) > 0xf9f9f9)
  assert.equal(ui.pixel(0, 50), 0x000000)
  assert.equal(ui.pixel(0, 100), 0xffffff)
  assert.equal(ui.pixel(2, 135), 0xff7f7f)
  assert.equal(ui.pixel(106, 122), 0x123456)
  assert.equal(ui.pixel(14, 167), 0x7f7f7f)
})

test('object fit and wallpaper keep source pixels, preserve bars, and follow margins', async (t) => {
  const dir = await scratch(
    t,
    `<template><main>
    <img id="photo" src="./strip.png" />
    <div id="cover" />
    <p id="one">A single long line for the ellipsis</p>
  </main></template><style>
    main{padding:0;gap:0}
    img, div{width:80px;height:80px;background-color:blue}
    img{object-fit:contain}
    div{background-image:url("./strip.png");background-size:cover}
    p{width:92px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  </style>`
  )
  const png = new PNG({ width: 4, height: 2 })
  for (let i = 0; i < 8; i++) png.data.writeUInt32BE(i % 4 === 0 ? 0xffff00ff : 0xff0000ff, i * 4)
  await fs.writeFile(path.join(dir, 'strip.png'), PNG.sync.write(png))
  const ui = await preview(dir, 240, 240)
  assert.equal(ui.rgb[4], 0xff)
  assert.equal(ui.rgb[240 * 24 + 3], 0xffff00)
  assert.equal(ui.rgb[240 * 24 + 26], 0xff0000)
  assert.equal(ui.rgb[240 * 80 + 3], 0xff0000)
  assert.equal(ui.id('one').h, 20)
  assert.ok(ui.rgb.slice(160 * 240, 180 * 240).some((x) => x === 0))
})
test('unhandled CSS gives a located diagnostic including hidden and unused selectors', async (t) => {
  const dir = await scratch(t)
  for (const [css, reason] of [
    ['p:unknown{width:10px}', /selector/],
    ['p{--a:var(--b);--b:var(--a);color:var(--a)}', /Circular/],
    ['nav{shape-outside:circle(50%)}', /shape-outside/],
    ['p{background:linear-gradient(red 70%,black 40%)}', /increasing/],
    ['p{grid-template-columns:repeat(34, 1fr)}', /32/],
    ['p{color:var(--ink)}', /Unknown CSS variable/]
  ]) {
    await fs.writeFile(
      path.join(dir, 'App.vue'),
      `<template><p hidden>Text</p></template>\n<style>${css}</style>`
    )
    assert.throws(
      () => compile(dir, { check: true }),
      (e) => e.message.includes('App.vue') && reason.test(e.message)
    )
  }
})

test('fractional grow and shrink factors use a natural basis and redistribute opposing constraints', async (t) => {
  const ui = await sheet(
    t,
    `
    <section><p>A</p><p>B</p><p>C</p></section>
    <div><p>D</p><p>E</p></div>
    <article><p>F</p><p>G</p></article>
    <nav><p>H</p><p>I</p></nav>`,
    `section,div,article,nav {display:flex;width:300px}
    section p{flex:1}
    section p:first-child{min-width:170px}
    section p:last-child{max-width:90px}
    div p{flex: .25 0 20px}
    article p{width:80px;flex-grow:1.5}
    article p:last-child{width:120px;flex-grow:.5}
    nav p{width:200px;flex-shrink:.5}
    nav p:first-child{flex-shrink:1.5}`
  )
  assert.deepEqual(
    [...'ABCDEFGHI'].map((s) => ui.find(s).w),
    [170, 65, 65, 85, 85, 155, 145, 125, 175]
  )
})

test('wrap-reverse flips line positions in both axes while preserving tab order', async (t) => {
  const ui = await sheet(
    t,
    `<section><button v-for="i in 3" :key="i" @click="picked=i">B{{i}}</button></section>
  <article><p>A</p><p>C</p><p>D</p></article><p>Picked {{picked}}</p>`,
    `section{display:flex;width:240px;height:104px;gap:4px;flex-flow:wrap-reverse row;align-content:stretch;align-items:flex-start}
  button{height:30px;width:112px}
  article{display:flex;flex-flow:column-reverse wrap-reverse;width:120px;height:84px;gap:4px;align-content:space-between}
  article p{width:50px;height:40px}`,
    'const picked=ref(0)'
  )
  assert.equal(ui.find('B1').y, 74)
  assert.equal(ui.find('B3').y, 20)
  assert.equal(ui.find('A').x, 70)
  assert.equal(ui.find('A').y, 148)
  assert.equal(ui.find('D').x, 0)
  ui.app.key(9)
  ui.app.key(13)
  assert.ok(ui.find('Picked 2'))
})

test('first baselines and cross-axis auto margins respect independent font sizes and padding', async (t) => {
  const ui = await sheet(
    t,
    `<section><p>Small</p><p>Large</p><p>Low</p></section>`,
    `
   section{display:flex;height:96px;align-items:baseline}
   p:first-child{font-size:12px;padding-top:3px}
   p:nth-child(2){font-size:32px}
   p:last-child{align-self:stretch;margin-top:auto}`
  )
  const small = ui.find('Small'),
    large = ui.find('Large')
  assert.equal(small.y + 3 + 11, large.y + 31)
  assert.equal(ui.find('Low').y, 76)
  assert.equal(ui.find('Low').h, 20)
})

test('dynamic column numbers and order move the matching interactive child', async (t) => {
  const ui = await sheet(
    t,
    `<section><button :style="{gridColumn:col,gridRow:1}" @click="col=3-col">Go</button><p>B</p></section>
  <nav><p :style="{order:col-1}">C</p><p>D</p></nav>`,
    `section{display:grid;grid-template-columns:repeat(2,1fr)}
  nav{display:flex}nav p{flex:1}`,
    'const col=ref(1)'
  )
  assert.equal(ui.find('Go').x, 0)
  assert.equal(ui.find('C').x, 0)
  ui.click('Go')
  assert.equal(ui.find('Go').x, 240)
  assert.equal(ui.find('B').x, 0)
  assert.equal(ui.find('C').x, 240)
})

test('content-box and border-box account for padding, asymmetric borders, images and field size', async (t) => {
  const dir = await scratch(t, await fs.readFile(new URL('./fixtures/sizing.vue', import.meta.url), 'utf8'))
  const ui = await preview(dir, 500, 420)
  const bounds = (id) => {
    const { x, y, w, h } = ui.id(id)
    return [x, y, w, h]
  }
  assert.deepEqual(bounds('outside'), [16, 68, 168, 34])
  assert.deepEqual(bounds('one'), [28, 76, 136, 17])
  assert.deepEqual(bounds('inside'), [194, 68, 200, 51])
  assert.deepEqual(bounds('two'), [206, 76, 168, 34])
  assert.deepEqual(
    ['a', 'b', 'c'].map((n) => ui.id(n).w),
    [130, 130, 140]
  )
  assert.deepEqual(bounds('icon'), [16, 187, 78, 46])
  assert.deepEqual(bounds('draft'), [106, 187, 102, 62])
  assert.equal(ui.rgb.filter((p) => p === 0x209067).length, 56 * 32)
  ui.tap('swap')
  assert.deepEqual(bounds('outside'), [16, 68, 200, 51])
  assert.deepEqual(bounds('one'), [28, 76, 168, 34])
  ui.tap('draft')
  ui.app.key(65544)
  ui.type('17')
  assert.ok(ui.find('Dock17 / 0'))
  ui.tap('b', 0.98, 0.5)
  assert.ok(ui.find('Dock17 / 2'))
})
test('content dimensions include decoration once in shrink weights, bounds, grid tracks and absolute placement', async (t) => {
  const ui = await sheet(
    t,
    `<section><div id="a"/><div id="b"/></section>
    <article><span id="c">One</span><span id="d">Two</span></article>
    <aside><div id="child"/></aside><p id="edge">I</p>`,
    `
    section {display:flex;width:220px}
    div, span,p {box-sizing:content-box;border:2px solid black;padding:8px}
    section div {flex:0 1 100px}
    #b{padding:8px 18px}
    article{display:grid;grid-template-columns:100px 100px}
    #c{width:100%;max-width:60px}
    #d{width:20%;min-width:50%}
    aside{position:relative;width:240px;height:80px}
    #child{position:absolute;right:10px;bottom:10px;width:50%;height:25%}
    #edge{box-sizing:border-box;width:1px;height:0}
    `
  )
  assert.deepEqual(
    ['a', 'b', 'c', 'd', 'child', 'edge'].map((v) => ui.id(v).w),
    [100, 120, 80, 70, 140, 20]
  )
  assert.equal(ui.id('child').x, 90)
  assert.equal(ui.id('child').h, 40)
  assert.equal(ui.id('edge').h, 20)
})
test('calc respects arithmetic precedence, variables, fractions and the containing block', async (t) => {
  const layout = `<section><div id="a"/><div id="b"/><div id="c"/></section>
    <p id="d">D</p><p id="e">E</p><p id="f">F</p><p id="g">G</p>`
  const css = `:root{--space:8px}
    section{width:400px;display:flex;gap:var(--space)}
    section div{flex:0 0 calc((100% - var(--space) * 2) / 3);height:calc(10px * (4 - 1))}
    #d{font-size:20px;width:calc(20vw + 1.5em - 0.5rem + calc(10vh / 2))}
    #e{width:calc(250px - 12.5%)}
    #f{width:12.5%;height:calc(1px - 2px)}
    #g{width:125%;max-width:calc((50% + 50%) * .75)}
  `
  const ui = await sheet(t, layout, css)
  assert.deepEqual(
    ['a', 'b', 'c'].map((id) => ui.id(id).x),
    [0, 136, 272]
  )
  assert.equal(ui.id('b').h, 30)
  assert.deepEqual(
    ['a', 'd', 'e', 'f', 'g'].map((id) => ui.id(id).w),
    [128, 134, 190, 60, 360]
  )
  assert.equal(ui.id('f').h, 0)
})
test('unrepresentable, invalid and unbounded CSS arithmetic fails at the declaration', async (t) => {
  const dir = await scratch(t)
  for (const [expr, error] of [
    ['12px / 0', /nonzero/],
    ['100% / 2rem', /unitless/],
    ['12px * 4vw', /Multiply/],
    ['1em + 1', /lengths/],
    ['8px * nope', /number/],
    ['1200%', /500%/],
    ['1px + 1000001px', /range/],
    ['4 * 3', /length/],
    [Array(68).fill('1px').join(' + '), /64/]
  ]) {
    await fs.writeFile(
      path.join(dir, 'App.vue'),
      `<template><p>Hello</p></template>
    <style>p{width:calc(${expr})}</style>`
    )
    assert.throws(
      () => compile(dir),
      (e) => e.line === 2 && error.test(e.message)
    )
  }
})

test('object and background positions follow the image map and the decoded video across crops', async (t) => {
  const dir = await scratch(t)
  await makeFraming(dir)
  const ui = await preview(dir, 500, 320)
  const sample = (id, x, y) => {
    const a = ui.id(id)
    assert.equal(a.w, 126)
    assert.equal(a.h, 126)
    return ui.rgb[(a.y + y) * 500 + a.x + x]
  }
  assert.equal(sample('film', 48, 10), 0xff0000)
  assert.equal(sample('film', 48, 108), 0)
  assert.equal(sample('photo', 76, 26), 0x59d0f7)
  assert.equal(sample('wall', 76, 26), 0x59d0f7)
  ui.tap('photo')
  assert.ok(ui.find('Map Sky'))
  ui.tap('swap')
  assert.equal(sample('film', 48, 10), 0)
  assert.equal(sample('film', 48, 108), 0xff0000)
  assert.equal(sample('photo', 76, 26), 0x296abf)
  assert.equal(sample('wall', 76, 26), 0x296abf)
  ui.tap('photo')
  assert.ok(ui.find('Map Sea'))
})
test('ratio derives either axis from a declared dimension and follows flex allocation', async (t) => {
  const dir = await scratch(
    t,
    `<template>
    <main>
      <section><div id="wide"/><div id="square"/></section>
      <article id="portrait"><b id="inside">Y</b></article>
      <img id="image" src="./strip.png" height="46"/>
      <aside id="fixed"/>
      <footer><span id="cell"/></footer>
    </main></template><style>
      main{padding:0;gap:0}
      section{display:flex;width:420px;gap:20px}
      div{flex:1}
      #wide{aspect-ratio:16/9}
      #square{aspect-ratio:1}
      article{height:60px;aspect-ratio:2/3;padding:4px 8px;box-sizing:content-box}
      article b{height:100%;width:100%}
      img{padding:2px 6px;border:1px solid black}
      aside{position:absolute;top:10px;right:10px;aspect-ratio:1.75;width:140px}
      footer{display:grid;grid-template-columns:150px;grid-template-rows:110px}
      span{aspect-ratio:3/2}
    </style>`
  )
  await fs.writeFile(path.join(dir, 'strip.png'), PNG.sync.write(new PNG({ width: 8, height: 4 })))
  const ui = await preview(dir, 480, 500)
  const size = (id) => [ui.id(id).w, ui.id(id).h]
  assert.deepEqual(size('wide'), [200, 112])
  assert.deepEqual(size('square'), [200, 200])
  assert.deepEqual(size('portrait'), [56, 68])
  assert.deepEqual(size('inside'), [40, 60])
  assert.deepEqual(size('image'), [94, 46])
  assert.deepEqual(size('fixed'), [140, 80])
  assert.deepEqual(size('cell'), [150, 100])
})

test('three bordered tiles in the published CSS example fit one flex row exactly', async (t) => {
  const guide = await fs.readFile(new URL('../docs/styles.md', import.meta.url), 'utf8')
  const css = guide.split('```css\n')[1].split('```')[0]
  const ui = await sheet(
    t,
    `<section><div v-for="i in 3" :key="i"><span :id="'item'+i">{{i}}</span></div></section>`,
    css + '\nsection span{height:100%;width:100%}'
  )
  assert.deepEqual(
    ['item1', 'item2', 'item3'].map((n) => {
      const { x, y, w, h } = ui.id(n)
      return [x, y, w, h]
    }),
    [
      [9, 9, 110, 78],
      [145, 9, 110, 78],
      [281, 9, 110, 78]
    ]
  )
})

test('unshrinkable bases contribute to nested auto rows and columns, including box edges', async (t) => {
  const ui = await sheet(
    t,
    `<section id="row"><button id="a">+</button><button id="b">-</button></section>
  <div id="column"><button id="c">X</button></div>`,
    `main{align-items:flex-start}
  section {display:flex;gap:8px}
  button {flex:0 0 64px}
  #a{max-width:60px}
  #b{box-sizing:content-box;padding:0 4px;border:1px solid black}
  #c{min-height:80px}`
  )
  assert.equal(ui.id('row').w, 60 + 8 + 74)
  assert.equal(ui.id('b').w, 74)
  assert.equal(ui.id('column').h, 80)
})

test('inherited accent colors paint choice marks, ranges and gauges, with a per-field reset', async (t) => {
  const ui = await sheet(
    t,
    `<input type="checkbox" checked id="check"/>
    <input type="radio" checked id="radio"/>
    <input type="range" id="amount"/>
    <progress id="progress" max="2" value="1"/>
    <meter value="80" max="100" id="level"/>
    <input id="local" type="range" />
    <input type="range" id="bound" :style="{accentColor: tint}"/>
    <button @click="tint='#f06e4c'">Change</button>`,
    `main{accent-color:#435dec}#local{accent-color:auto;color:#1c5f6b}`,
    "const tint=ref('#591ccc')"
  )
  function has(id, color) {
    const box = ui.id(id)
    for (let i = 0; i < box.h; i++) for (let j = 0; j < box.w; j++) if (ui.at(id, j, i) === color) return true
    return false
  }
  for (const id of ['check', 'radio', 'amount', 'progress', 'level']) assert.ok(has(id, 0x435dec), id)
  assert.ok(has('local', 0x1c5f6b) && !has('local', 0x435dec))
  assert.ok(has('bound', 0x591ccc))
  ui.click('Change')
  assert.ok(has('bound', 0xf06e4c))
})

test('screen queries combine exact dimensions, orientation, aspect ratios and alternative breakpoints', async (t) => {
  const ui = await sheet(
    t,
    '<div id="a"/><div id="b"/><div id="c"/>',
    `
    div { width:5px; height:10px }
    @media (max-width: 100px), only screen and (HEIGHT: 320px) and (orientation:landscape) { #a{width:63px} }
    @media not screen and (min-aspect-ratio: 16 / 9) {
      @media (aspect-ratio: 3/2) and (min-aspect-ratio: 1/1) { #b{width:84px} }
    }
    @media (max-aspect-ratio: 1/1), (width: 479px) { #c{width:91px} }
  `
  )
  assert.deepEqual(
    ['a', 'b', 'c'].map((n) => ui.id(n).w),
    [63, 84, 5]
  )
  for (const [query, message] of [
    ['(aspect-ratio: 3/0)', /positive/],
    ['(height: 1/2)', /Use px/],
    ['screen,', /screen width/]
  ]) {
    const dir = await scratch(
      t,
      `<template><main/></template><style>@media ${query}{main{width:1px}}</style>`
    )
    assert.throws(() => compile(dir), message)
  }
})

test('disabled controls respect opacity, exact theme colors and rounded outlines', async (t) => {
  const ui = await sheet(
    t,
    '<button id="a" disabled>Save</button><input id="b" value="Hello" disabled/><button id="c" disabled>Wait</button>',
    'main{background:#121212}button,input{width:128px;height:40px;border:0;border-radius:12px;background:#aabbcc}#a:disabled,#b:disabled{background:#224455;opacity:1;color:#cceeff}'
  )
  assert.equal(ui.at('a', 0, 0), 0x121212)
  for (const id of ['a', 'b']) assert.equal(ui.at(id, 20, 5), 0x224455)
  assert.ok(ui.at('c', 20, 5) < 0xaabbcc)
})
