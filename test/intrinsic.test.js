import test from 'node:test'
import assert from 'node:assert/strict'
import { preview, scratch } from './support.js'

async function boxes(t, html, css, script = '') {
  const dir = await scratch(
    t,
    `<script setup>${script}</script>
 <template><main>${html}</main></template>
 <style>main{padding:0;gap:0; align-items:flex-start}${css}</style>`
  )
  const ui = await preview(dir, 640, 520)
  const size = (...ids) => ids.map((id) => ui.id(id).w)
  return { ...ui, size }
}
test('flex resolves each base before min and max constraints, including auto bases', async (t) => {
  const ui = await boxes(
    t,
    `<section><p id="a">A</p><p id="b">B</p></section>
 <div><p id="c">C</p><p id="d">D</p></div>
 <aside><p id="e">E</p><p id="f">F</p></aside>`,
    `section,div,aside{display:flex;width:180px} p{width:200px} #a,#c{max-width:100px}
 div p{flex:1 1 auto}aside{width:300px} aside p{width:80px;flex-grow:1} #e{min-width:120px}`
  )
  assert.deepEqual(ui.size('a', 'b', 'c', 'd', 'e', 'f'), [90, 90, 90, 90, 150, 150])
})

test('the automatic flex minimum keeps a whole word unless explicitly released', async (t) => {
  const ui = await boxes(
    t,
    `<p id="word">Orchid</p>
 <section><p id="keep">Orchid Reef</p><p id="rest">B</p></section>
 <section><p id="zero">Orchid Reef</p><p>Z</p></section>
 <section><p id="crop">Orchid Reef</p><p>Y</p></section>
 <div><p id="nowrap">Orchid Reef</p><p>W</p></div>
 <p id="line">Orchid Reef</p>`,
    `section,div{display:flex;width:84px}
 section p,div p{flex:1}#zero{min-width:0} #crop{overflow:hidden} #nowrap{white-space:nowrap}`
  )
  const w = ui.id('word').w
  assert.ok(w > 42 && w < 70)
  assert.deepEqual(ui.size('keep', 'rest', 'zero', 'crop', 'nowrap'), [w, 84 - w, 42, 42, ui.id('line').w])
})

test('min-content, max-content and fit-content measure the live text and decoration once', async (t) => {
  const ui = await boxes(
    t,
    `
    <p id="one">Orchid</p><p id="both">Orchid Field</p>
    <p id="min">Orchid Field</p><p id="max">Orchid Field</p>
    <section><p id="mid">Orchid Field</p></section>
    <article><p id="tight">Orchid Field</p></article>
    <div><p id="wide">Orchid Field</p></div>
    <p id="cap">Orchid Field</p><p id="floor">Orchid Field</p>
    <p id="vary">{{word}}</p>
    <button @click="word='Ridge'">Rename</button>
    <p id="target">Ridge</p>`,
    `
    #min,#max{box-sizing:content-box;padding:2px 6px;border:1px solid red}
    #min,#vary{width:min-content}#max{width:max-content}
    #mid,#tight,#wide{width:fit-content;margin-left:4px}
    section{width:75px}article{width:20px}div{width:240px}
    #cap{width:200px;max-width:max-content}#floor{width:10px;min-width:min-content}`,
    "const word=ref('Orchid Field')"
  )
  const [one, both] = ui.size('one', 'both')
  assert.deepEqual(ui.size('min', 'max', 'mid', 'tight', 'wide', 'cap', 'floor', 'vary'), [
    one + 14,
    both + 14,
    71,
    one,
    both,
    both,
    one,
    one
  ])
  assert.equal(ui.id('min').h, ui.id('one').h * 2 + 6)
  ui.click('Rename')
  assert.equal(ui.id('vary').w, ui.id('target').w)
})
test('content bases can override a declared width, with unwrapped items or column text', async (t) => {
  const ui = await boxes(
    t,
    `
 <p id="a">Orchid</p><p id="both">Orchid Field</p>
 <section><p id="raw">Orchid Field</p><p id="small">Orchid Field</p><p id="large">Orchid Field</p></section>
 <div><p id="unwrapped">Orchid Field</p></div>
 <aside><p id="height">Orchid Field</p><p id="grow">B</p></aside>`,
    `section,div,aside{display:flex}section{width:540px}section p{width:140px;}
 #raw{flex:0 0 content}#small{flex:0 0 min-content}#large{flex:0 0 max-content}
 div{width:72px} #unwrapped{flex:none}
 aside{flex-direction:column;width:55px;height:110px}
 #height{height:13px;flex:0 0 content} #grow{flex:1}`
  )
  const [one, both] = ui.size('a', 'both')
  assert.deepEqual(ui.size('raw', 'small', 'large', 'unwrapped'), [both, one, both, both])
  assert.equal(ui.id('height').h, 2 * ui.id('a').h)
  assert.equal(ui.id('grow').h, 110 - 2 * ui.id('a').h)
})

test('inline flex stays compact and logical and flex-start alignments follow direction independently', async (t) => {
  const ui = await boxes(
    t,
    `
  <section id="mini"><p>X</p><p>Y</p></section>
  <div id="right" dir="rtl"><p id="a">A</p><p id="b">B</p></div>
  <div id="reverse"><p id="c">C</p><p id="d">D</p></div>
  <div id="start"><p id="e">E</p><p id="f">F</p></div>
  <div id="flip" dir="rtl"><p id="g">G</p><p id="h">H</p></div>
  <aside dir="rtl"><p id="i">I</p><p id="j">J</p></aside>`,
    `main{align-items:normal} section{display:inline-flex;gap:8px;padding:4px}
  p{width:30px}
  div,aside{display:flex;width:240px;gap:10px;justify-content:flex-start}
  #reverse,#start,#flip{flex-direction:row-reverse}
  #start,#flip{justify-content:start}aside{flex-direction:column;align-items:flex-start}
  #j{align-self:flex-end}`
  )
  assert.equal(ui.id('mini').w, 76)
  assert.deepEqual(
    [...'abcdefghij'].map((id) => ui.id(id).x),
    [210, 170, 210, 170, 40, 0, 170, 210, 210, 0]
  )
})
test('first and last baseline groups share the corresponding text line, independently of top margins', async (t) => {
  const ui = await boxes(
    t,
    `
 <section><p id="a">Orchid Field</p><p id="b">X</p></section>
 <div><p id="c">Orchid Field</p><p id="d">Y</p></div>`,
    `section,div{display:flex;width:300px;height:80px}
 section{align-items:first baseline}div{align-items:last baseline}
 p{width:55px;line-height:24px}#a,#c{margin:8px 0 6px}`
  )
  const { id } = ui
  assert.equal(id('a').y, 8)
  assert.equal(id('b').y, 8)
  assert.equal(id('c').y, 160 - 6 - 48)
  assert.equal(id('d').y, id('c').y + 24)
})

test('cross-axis wrapping stretches lines by default and automatic margins use the last odd pixel', async (t) => {
  const ui = await boxes(
    t,
    `<div><p id="a">X</p><p id="b">Y</p></div>
 <article><p id="c">C</p><p id="d">D</p></article>
 <section><p id="e">E</p><p id="f">F</p></section>`,
    `
 div,article,section{display:flex;width:101px}
 div,article{height:83px;flex-wrap:wrap;row-gap:2px}
 p{width:64px}article{flex-wrap:wrap-reverse;align-items:start}
 section p{width:20px;margin-left:auto}`
  )
  const { id } = ui
  assert.equal(id('a').h + id('b').h + 2, 83)
  assert.equal(id('b').y, id('a').h + 2)
  assert.equal(id('d').y, 83)
  assert.equal(id('c').y, 83 + 43)
  assert.equal(id('f').x + 20, 101)
})

test('stretched lines resolve descendant percentages and nested flex growth in the final box', async (t) => {
  const ui = await boxes(
    t,
    `
  <section><div id="a"><span id="one"/></div><div id="b"><span id="two"/></div></section>
  <article><div id="c"><p id="three">A</p></div><div id="d"><p id="four">B</p></div></article>
  <nav><aside><span id="five"/></aside><p id="tall">Tall</p></nav>`,
    `section,article,nav {display:flex; width:180px}
  section,article{flex-wrap:wrap;height:120px;gap:4px}
  section div{width:120px;display:flex;align-items:start}
  section span,nav span{height:50%;width:30px}
  article{flex-direction:column}article div{height:80px}
  article p{width:100%}nav aside{width:60px}#tall{height:82px}`
  )
  assert.deepEqual(
    ['a', 'b', 'one', 'two', 'five'].map((id) => ui.id(id).h),
    [58, 58, 29, 29, 41]
  )
  assert.deepEqual(ui.size('c', 'd', 'three', 'four'), [88, 88, 88, 88])
})

test('column bases include wrapped text nested inside a container before sharing free height', async (t) => {
  const ui = await boxes(
    t,
    `<div><section id="wrapped"><p id="label">Orchid Field</p></section>
 <aside id="rest"><button id="action" @click="picked=true">B</button></aside></div>
 <output>{{picked?'OK':'Wait'}}</output>`,
    `
 div{display:flex;flex-direction:column;width:60px;height:120px;}
 section {padding:2px;flex-shrink:0}
 aside{flex:1;display:flex;align-items:flex-end}
 p{line-height:24px}button{height:32px}`,
    'const picked=ref(false)'
  )
  assert.equal(ui.id('label').h, 48)
  assert.equal(ui.id('wrapped').h, 52)
  assert.equal(ui.id('rest').h, 68)
  assert.equal(ui.id('action').y, 88)
  ui.tap('action')
  assert.ok(ui.find('OK'))
})
