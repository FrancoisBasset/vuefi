import test from 'node:test'
import fs from 'node:fs/promises'
import path from 'node:path'
import assert from 'node:assert/strict'
import { compile } from '../src/compiler/index.js'
import { preview, scratch } from './support.js'

async function page(t, body, css, script = '') {
  const dir = await scratch(
    t,
    `<script setup>${script}</script>
    <template><main>${body}</main></template>
    <style>main{padding:0;gap:0}${css}</style>`
  )
  const ui = await preview(dir, 640, 480)
  const bg = (s) => {
    const n = ui.find(s)
    return ui.rgb[(n.y + 1) * 640 + n.x + 1]
  }
  return { ...ui, bg }
}

test('relative siblings include v-show, omit absent v-if items and retain loop and ancestor context', async (t) => {
  const ui = await page(
    t,
    `
    <button @click="show=!show">Change</button>
    <article><span class="anchor">A</span><small v-if="show">Block</small><span>B</span></article>
    <section><p v-for="i in 5" :key="i" :class="{active:i===3}">P{{i}}</p></section>
    <footer><span>End</span></footer>
    <aside><div class="flag">Start</div><div v-show="show">Hold</div><p>After</p></aside>`,
    `article{display:block}
    article > .anchor + span {background:red}
    .anchor ~ span {height:29px}
    .active + p {background:blue}
    .active + p + p {background:#123456}
    main > section + footer span{background:lime}
    .flag + p{background:blue}`,
    'const show=ref(false)'
  )
  assert.equal(ui.bg('B'), 0xff0000)
  assert.equal(ui.find('B').h, 29)
  assert.equal(ui.bg('P2'), 0xffffff)
  assert.equal(ui.bg('P4'), 0xff)
  assert.equal(ui.bg('P5'), 0x123456)
  assert.equal(ui.bg('End'), 0xff00)
  assert.equal(ui.bg('After'), 0xffffff)
  ui.click('Change')
  assert.equal(ui.bg('B'), 0xffffff)
  assert.equal(ui.find('B').h, 29)
  ui.click('Change')
  assert.equal(ui.bg('B'), 0xff0000)
})

test('structural indices follow the current tree, ignore anonymous text and support backward and type ranges', async (t) => {
  const ui = await page(
    t,
    `
  <section><p v-for="i in 5" :key="i">P{{i}}</p><div>Six</div><p>Last</p></section>
  <article>before <b>First</b> after</article>
  <button @click="show=!show">Toggle</button>
  <aside id="box"><p v-if="show">Here</p></aside>`,
    `p:nth-child(3n + 1){background:red}
  p:nth-last-child(-n+2){height:44px}
  p:nth-of-type(3n){width:66px}
  p:nth-last-of-type(2){height:37px}
  p:first-of-type{width:93px}
  div:only-of-type {background:blue}
  article b:only-child{color:#14a520}
  aside{height:16px}
  aside:empty{height:4px}`,
    'const show=ref(false)'
  )
  assert.deepEqual(
    ['P1', 'P2', 'P3', 'P4', 'P5', 'Six', 'Last'].map(ui.bg),
    [0xff0000, 0xffffff, 0xffffff, 0xff0000, 0xffffff, 0xff, 0xff0000]
  )
  assert.equal(ui.find('P1').w, 93)
  assert.equal(ui.find('P3').w, 66)
  assert.equal(ui.find('Last').w, 66)
  assert.equal(ui.find('P5').h, 37)
  assert.equal(ui.find('Last').h, 44)
  assert.ok(ui.rgb.includes(0x14a520))
  assert.equal(ui.id('box').h, 4)
  ui.click('Toggle')
  assert.equal(ui.id('box').h, 16)
})

test('selector lists honor :where specificity and :is or :not branches, including nested predicates', async (t) => {
  const ui = await page(
    t,
    '<p id="a">A</p><p class="wide">B</p><p class="tiny">C</p><span>D</span>',
    `p{height:30px}
  :where(#a,.wide){height:12px}
  p:is(.tiny, #a){background:red}
  p.tiny{background:blue}
  :is(p:not(.tiny,[id]),span){background:lime}
  :where(p):is(:nth-child(2n + 1)){width:210px}`
  )
  assert.deepEqual(['A', 'B', 'C', 'D'].map(ui.bg), [0xff0000, 0xff00, 0xff0000, 0xff00])
  assert.equal(ui.find('A').h, 30)
  assert.equal(ui.find('B').h, 30)
  assert.equal(ui.find('C').w, 210)
})

test('attribute operators and a data snapshot work through native refs, event bubbling and reactive classes', async (t) => {
  const ui = await page(
    t,
    `
  <button ref="go" data-unit-name="Door" :data-code="active ? 'en-US' : 'fr-FR'"
    :data-index="index" @click="choose" :title="active ? 'MAIN pane' : 'other'">
    <strong data-unit-name="Inner" @mousemove="moves++">Select</strong>
  </button>
  <p data-k="red green">Palette</p>
  <p>{{result}}</p>
  <p>{{go.dataset.code}}</p>`,
    `button{width:210px;height:40px}
  [data-code|="en"][title^="main" i]{width:260px}
  [data-code$="FR"][data-code*="-F"][data-index="8"]{height:60px}
  [data-k~="green"][data-k$="EEN" i]{background:red}`,
    `const active=ref(true)
  const result=ref('ready')
  const go=ref(null)
  const index=ref(8)
  const moves=ref(0)
  function choose(event){
    result.value = event.target.dataset.unitName + '-' + event.currentTarget.dataset.unitName + '-' + go.value.dataset.index
    active.value=!active.value
  }`
  )
  assert.equal(ui.nodes()[1].w, 260)
  assert.equal(ui.bg('Palette'), 0xff0000)
  ui.click('Select')
  assert.ok(ui.find('Inner-Door-8'))
  assert.ok(ui.find('fr-FR'))
  assert.equal(ui.nodes()[1].w, 210)
  assert.equal(ui.nodes()[1].h, 60)
  ui.app.key(13)
  assert.ok(ui.find('Door-Door-8'))
  assert.ok(ui.find('en-US'))
})

test('invalid selectors and ambiguous data names report the source location', async (t) => {
  const dir = await scratch(t)
  for (const name of [
    'p:nth-of-type(3n+-1)',
    'p:nth-child(2.5n)',
    'article:where(p strong)',
    'p:is()',
    'p +',
    'p:nth-last-child'
  ]) {
    await fs.writeFile(
      path.join(dir, 'App.vue'),
      `<template><p>Test</p></template><style>${name}{width:8px}</style>`
    )
    assert.throws(
      () => compile(dir, { check: true }),
      (e) => e.message.includes('App.vue') && e.message.includes('selector')
    )
  }
  await fs.writeFile(path.join(dir, 'App.vue'), '<template><p data-invalid--key="x">Test</p></template>')
  assert.throws(() => compile(dir, { check: true }), /data names/)
})

test('custom properties inherit through reactive classes, media queries, hover and nested fallbacks', async (t) => {
  const ui = await page(
    t,
    `
    <button @click="active=!active">Change</button>
    <section :class="{active}" :style="{'--w':active?'132px':'88px'}">
      <p>Inherited</p><p class="special">Hover</p>
    </section>
    <p>Outside</p>`,
    `:root{--panel: #123456;--g: 8px}
    section.active{--panel:#225500;--g:10px}
    p{background:var(--ink,var(--panel));height:calc(20px + var(--g));width:var(--w,125px)}
    .special:hover{--ink:#ff8800}
    @media (max-width:680px) { :root{ --g:6px } }`,
    'const active=ref(false)'
  )
  assert.equal(ui.find('Inherited').w, 88)
  assert.equal(ui.find('Inherited').h, 26)
  assert.equal(ui.bg('Hover'), 0x123456)
  ui.click('Change')
  assert.equal(ui.find('Inherited').w, 132)
  assert.equal(ui.find('Inherited').h, 30)
  assert.equal(ui.bg('Inherited'), 0x225500)
  assert.equal(ui.bg('Outside'), 0x123456)
  assert.equal(ui.find('Outside').w, 125)
  const hover = ui.find('Hover')
  ui.app.pointer(hover.x + 4, hover.y + 4, 0)
  assert.equal(ui.bg('Hover'), 0xff8800)
  ui.app.pointer(-1, -1, 0)
  assert.equal(ui.bg('Hover'), 0x225500)
})

test('native mouse prevention survives the paired pointer event and nested self guards', async (t) => {
  const ui = await page(
    t,
    `
    <button @mousedown.prevent @click="n++">Guard</button>
    <section @click.self="n += 3"><button @click="n++">Save</button></section>
    <output>Count {{ n }}</output>`,
    '',
    'const n=ref(0)'
  )
  ui.click('Guard')
  assert.ok(ui.find('Count 0'))
  ui.click('Save')
  assert.ok(ui.find('Count 1'))
})

test('custom property cycles, non-finite style choices and combinatorial growth stop at compile time', async (t) => {
  const dir = await scratch(t)
  const compilePage = async (body, style, reason) => {
    await fs.writeFile(
      path.join(dir, 'App.vue'),
      `<script setup>const on=ref(false)</script>
    <template><main>${body}</main></template><style>${style}</style>`
    )
    assert.throws(
      () => compile(dir, { check: true }),
      (e) => e.message.includes('App.vue') && reason.test(e.message)
    )
  }
  await compilePage('<p>Label</p>', 'p{--x:red;color:var(--x)}p:hover{--x:var(--x)}', /Circular/)
  await compilePage('<p :style="{\'--size\':on}">Value</p>', '', /literal/)
  const chain = Array.from({ length: 65 }, (_, i) => `.a${i} + p{color:red}`).join('')
  await compilePage('<p>Label</p>', chain, /64 distinct/)
})
