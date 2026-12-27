import test from 'node:test'
import fs from 'node:fs/promises'
import path from 'node:path'
import assert from 'node:assert/strict'
import { compile } from '../src/compiler/index.js'
import { scratch, preview } from './support.js'

async function page(t, body, css, script = '') {
  const ui = await preview(
    await scratch(
      t,
      `<script setup>${script}</script>
    <template><main>${body}</main></template>
    <style>main{padding:10px;gap:6px}${css}</style>`
    ),
    640,
    480
  )
  const bg = (id) => {
    const { x, y } = ui.id(id)
    return ui.rgb[(y + 2) * 640 + x + 2]
  }
  return { ...ui, bg }
}

test('relative selector lists mark ancestors, direct children, negation and variable inheritance', async (t) => {
  const ui = await page(
    t,
    `
    <button @click="on=!on">Toggle</button>
    <article id="outer">
      <p id="title">Title</p>
      <section id="inner"><span v-if="on" :data-check="on?'ok':'no'">Here</span></section>
    </article>
    <article id="other"><p>Other</p></article>`,
    `article{padding:8px;--fill:#887766;background:lime}
    article:has(.x, > section > span[data-check=ok]){--fill:#551199;background:red}
    article:has(> span){background:black}
    section{padding:8px}
    section:has(> :is(span,code)){background:blue}
    article:not(:has(span)){background:#456abc}
    article > p{background:var(--fill)}`,
    'const on=ref(true)'
  )
  for (let i = 0; i < 6; i++) {
    assert.equal(ui.bg('outer'), i % 2 ? 0x456abc : 0xff0000)
    assert.equal(ui.bg('title'), i % 2 ? 0x887766 : 0x551199)
    assert.equal(ui.bg('other'), 0x456abc)
    if (i % 2 === 0) assert.equal(ui.bg('inner'), 0xff)
    ui.click('Toggle')
  }
})

test('following siblings and mixed paths traverse only the current list in keyed and conditional rows', async (t) => {
  const ui = await page(
    t,
    `
    <button @click="rows.reverse()">Reverse</button>
    <button @click="hide=!hide">Skip</button>
    <div v-for="name in rows" :key="name" :id="name" :class="{active:name==='B'}">
      <b v-if="name==='B'">Flag</b><span>{{name}}</span>
    </div>
    <aside><div id="nested">End</div></aside>
    <section v-show="hide"><div id="marker">Hidden</div></section>`,
    `main>div{padding:8px;background:#aaa}
    div:has(~ .active){background:blue}
    div:has(+ .active > b + span){background:red}
    div:has(> b + span):has(+ div){background:lime}
    aside:has(+ section #marker){width:222px}
    #nested:has(~ .active){height:100px}`,
    `const rows=reactive(['A','B','C','D'])
    const hide=ref(false)`
  )
  assert.equal(ui.bg('A'), 0xff0000)
  assert.equal(ui.bg('B'), 0x00ff00)
  assert.equal(ui.bg('C'), 0xaaaaaa)
  assert.equal(ui.id('nested').w, 222)
  ui.click('Reverse')
  assert.equal(ui.bg('A'), 0xaaaaaa)
  assert.equal(ui.bg('D'), 0xff)
  assert.equal(ui.bg('C'), 0xff0000)
  assert.equal(ui.bg('B'), 0x00ff00)
  assert.ok(ui.id('nested').h < 100)
  ui.click('Skip')
  assert.equal(ui.id('nested').w, 222)
})

test('state selectors update parent and adjacent styles within the event that changes the field', async (t) => {
  const ui = await page(
    t,
    `
    <form id="form">
      <p id="caption">Account</p>
      <input id="name" required v-model="name"/>
      <div id="line"><input id="tick" type="checkbox" v-model="active"/></div>
    </form>`,
    `form{padding:8px;background:#333}
    form:has(input:invalid){background:red}
    form:has(input:valid):not(:has(input:invalid)){background:lime}
    p:has(+ input:focus){background:blue}
    #line{padding:6px;background:#aaa}
    #line:where(:has(> input:checked)){background:#004422}
    form:has(#tick:checked) #caption{height:42px}
    #line:has(:hover){width:132px}`,
    `const name=ref('')
    const active=ref(false)`
  )
  assert.equal(ui.bg('form'), 0xff0000)
  ui.tap('name')
  assert.equal(ui.bg('caption'), 0x0000ff)
  ui.type('Ada')
  assert.equal(ui.bg('form'), 0x00ff00)
  ui.tap('tick')
  assert.equal(ui.id('caption').h, 42)
  assert.equal(ui.bg('line'), 0x004422)
  const tick = ui.id('tick')
  ui.app.pointer(tick.x + 2, tick.y + 2, 0)
  assert.equal(ui.id('line').w, 132)
  ui.app.key(32)
  assert.equal(ui.bg('line'), 0xaaaaaa)
  assert.notEqual(ui.id('caption').h, 42)
})

test('a selector program supports bit 63, rejects nested relations and drops the engine if unused', async (t) => {
  const dir = await scratch(t)
  const put = (css) =>
    fs.writeFile(
      path.join(dir, 'App.vue'),
      `<template><main><p id="label">Mark</p><p class="end63">Here</p></main></template><style>${css}</style>`
    )
  await put('')
  assert.match(compile(dir).body, /#define USE_RELATIONS 0/)
  const rules = (n) =>
    Array.from({ length: n }, (_, i) => `main:has(> .end${i}) #label {width:${100 + i}px}`).join('\n')
  await put(rules(64))
  assert.equal((await preview(dir)).id('label').w, 163)
  await put(rules(65))
  assert.throws(() => compile(dir), /64 distinct/)
  for (const name of [
    ':has(p:has(.inner))',
    ':has(:not(:has(+ button)))',
    ':has()',
    ':has(>)',
    ':has(.a,)',
    ':has(, p)',
    ':has(.a, , b)',
    ':has(::before)'
  ]) {
    await put('p' + name + '{background:red}')
    assert.throws(
      () => compile(dir),
      (e) => e.line === 1 && /selector/.test(e.message),
      name
    )
  }
})

test('form state selectors distinguish editable inputs, real readonly attributes, and ordinary content', async (t) => {
  const ui = await page(
    t,
    `
    <button @click="locked=!locked">Lock</button>
    <p id="label">Ordinary label</p>
    <section id="row">
      <input id="line" v-model="text" placeholder="Type" :readonly="locked"/>
      <input id="box" type="checkbox"/>
      <textarea id="note" :disabled="locked" placeholder="Notes"/>
    </section>`,
    `p:enabled, p:optional, p:read-write {height:111px}
    input:optional{width:181px}
    textarea:enabled{width:177px}
    textarea:disabled{width:179px}
    :read-write {height:61px}
    :read-only {height:43px}
    input[readonly]{width:193px}
    section{padding:10px;background:#aabbcc}
    section:has(input:placeholder-shown){background:#ddd}
    section:has(textarea:placeholder-shown):not(:has(input:placeholder-shown)){background:lime}`,
    "const locked=ref(false); const text=ref('')"
  )
  assert.equal(ui.id('label').h, 43)
  assert.equal(ui.id('box').h, 43)
  assert.equal(ui.id('box').w, 181)
  assert.equal(ui.id('line').h, 61)
  assert.equal(ui.id('line').w, 181)
  assert.equal(ui.id('note').h, 61)
  assert.equal(ui.id('note').w, 177)
  assert.equal(ui.bg('row'), 0xdddddd)
  ui.tap('line')
  ui.type('A')
  assert.equal(ui.bg('row'), 0x00ff00)
  ui.tap('note')
  ui.type('B')
  assert.equal(ui.bg('row'), 0xaabbcc)
  ui.click('Lock')
  assert.equal(ui.id('line').h, 43)
  assert.equal(ui.id('line').w, 193)
  assert.equal(ui.id('note').h, 43)
  assert.equal(ui.id('note').w, 179)
})

test('in-range and out-of-range distinguish bounds from step and other validity errors', async (t) => {
  const ui = await page(
    t,
    `
    <button @click="high=!high">Limits</button>
    <input id="qty" type="number" value="4" min="1" :max="high?10:3" step="2"/>
    <input id="date" type="date" value="2026-03-01" :min="high?'2026-04-01':'2026-03-01'"/>
    <input id="normal" required/>
    <input id="off" disabled type="number" min="2" value="0"/>`,
    `input{width:100px}
    input:in-range{width:200px}
    input:out-of-range{width:300px}
    input:invalid:in-range{width:400px}`,
    'const high=ref(false)'
  )
  assert.equal(ui.id('qty').w, 300)
  assert.equal(ui.id('date').w, 200)
  ui.click('Limits')
  assert.equal(ui.id('qty').w, 400)
  assert.equal(ui.id('date').w, 300)
  for (const name of ['off', 'normal']) assert.equal(ui.id(name).w, 100)
})

test('boolean attributes stay distinct from inherited disabled state and live checkedness', async (t) => {
  const ui = await page(
    t,
    `
    <button @click="locked=!locked">Switch</button>
    <fieldset id="group" :disabled="locked">
      <legend id="legend">Modes</legend>
      <input id="local" :disabled="!locked"/>
      <input id="toggle" type="checkbox" checked/>
    </fieldset>`,
    `input{width:100px}
    input:disabled{width:125px}
    input[disabled]{width:150px}
    input[checked]:enabled:not(:checked){width:180px}
    legend{height:40px}
    legend:disabled{height:50px}
    fieldset:has(> input[disabled]){width:301px}
    fieldset:not(:has(> input[disabled])){width:302px}`,
    'const locked=ref(true)'
  )
  assert.equal(ui.id('group').w, 302)
  assert.equal(ui.id('legend').h, 40)
  assert.equal(ui.id('local').w, 125)
  assert.equal(ui.id('toggle').w, 125)
  ui.click('Switch')
  assert.equal(ui.id('group').w, 301)
  assert.equal(ui.id('local').w, 150)
  assert.equal(ui.id('toggle').w, 100)
  ui.tap('toggle')
  assert.equal(ui.id('toggle').w, 180)
})
