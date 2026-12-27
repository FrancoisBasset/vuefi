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

test('explicit overflow alignment preserves the chosen edge on both flex axes', async (t) => {
  const ui = await boxes(
    t,
    `
  <div id="d" class="safe"><p id="a">A</p></div>
  <div id="e" class="bare"><p id="b">B</p></div>
  <div id="f" class="safe flip"><p id="c">C</p></div>
  <div id="g" class="bare flip"><p id="h">H</p></div>
  <div id="j" class="bare vertical"><p id="i">I</p></div>`,
    `div{display:flex;width:80px;height:40px;margin-left:100px;margin-top:30px}
   p{width:120px;height:60px;flex:none}
   .safe{justify-content:safe center;align-items:safe end}
   .bare{justify-content:unsafe center;align-items:unsafe end}
   .flip{flex-direction:row-reverse}
   #h{margin-left:auto}
   .vertical{flex-direction:column;justify-content:unsafe end;align-items:unsafe center}`
  )
  for (const [parent, child, x, y] of [
    ['d', 'a', 0, 0],
    ['e', 'b', -20, -20],
    ['f', 'c', -40, 0],
    ['g', 'h', -20, -20],
    ['j', 'i', -20, -20]
  ]) {
    assert.equal(ui.id(child).x - ui.id(parent).x, x, child + ' x')
    assert.equal(ui.id(child).y - ui.id(parent).y, y, child + ' y')
  }
})

test('wrapped alignment distributes a negative remainder without shrinking a row', async (t) => {
  const ui = await boxes(
    t,
    `
    <div id="top"><p id="a"/><p id="b"/></div>
    <div id="safe"><p id="c"/><p id="d"/></div>
    <div id="end"><p id="e"/><p id="f"/></div>
    <div id="reverse"><p id="g"/><p id="h"/></div>`,
    `div{display:flex;flex-flow:row wrap;width:100px;height:50px;gap:4px;margin-top:50px}
      p{width:70px;height:38px;flex:none}#safe{align-content:safe center}
      #end{align-content:unsafe end}
      #reverse{flex-wrap:wrap-reverse;align-content:unsafe center}`
  )
  for (const [parent, id, x, y] of [
    ['top', 'a', 0, 42],
    ['safe', 'c', 0, 42],
    ['end', 'e', -30, 12],
    ['reverse', 'g', 27, -15]
  ]) {
    assert.equal(ui.id(id).y - ui.id(parent).y, x, id)
    const second = ui.id(String.fromCharCode(id.charCodeAt(0) + 1))
    assert.equal(second.y - ui.id(parent).y, y, id)
    assert.equal(second.h, 38)
  }
})

test('physical and logical alignments account for both writing directions and the item direction', async (t) => {
  const ui = await boxes(
    t,
    `
    <div class="left"><p id="a"/></div>
    <div class="right"><p id="b"/></div>
    <div class="start"><p id="c"/></div>
    <div class="flip"><p id="d"/></div>
    <section>
      <p id="e" dir="ltr"/><p id="f"/><p id="g" dir="ltr"/><p id="h"/>
    </section>
    <article><p id="i"/><p id="j"/></article>`,
    `div,section,article {display:flex;direction:rtl;width:180px}
     p{width:30px;height:26px}
     .left{justify-content:left}.right{justify-content:right}
     .start{justify-content:start;flex-direction:row-reverse}
     .flip{justify-content:left;flex-direction:row-reverse}
     section{flex-direction:column;align-items:self-start}
     #g,#h{align-self:self-end}
     article{flex-direction:column;height:100px;justify-content:right}`
  )
  assert.deepEqual(
    [...'abcdefgh'].map((k) => ui.id(k).x),
    [0, 150, 150, 0, 0, 150, 150, 0]
  )
  assert.equal(ui.id('i').y, ui.id('j').y - 26)
  assert.equal(ui.id('i').y, 208)
})

test('grid reverses tracks and spans in RTL and respects multi-word place shorthands', async (t) => {
  const ui = await boxes(
    t,
    `
    <section :class="{ flipped: flip }">
      <p id="a"/><p id="b"/><p id="c"/><p id="d"/><p id="e"/>
    </section>
    <button @click="flip=!flip">Mirror</button>
    <article id="track"><p id="f"/></article>`,
    `section{width:300px;display:grid;grid-template-columns:90px 70px 100px;
       grid-template-rows:40px 40px;column-gap:10px;place-items:safe center self-start}
     .flipped{direction:rtl}
     p{width:30px;height:20px}
     #b{direction:ltr}
     #c{place-self:end right}
     #d{grid-column:span 2;justify-self:center}
     #e{justify-self:left}
     article{display:grid;width:60px;height:40px;margin:50px;grid-template:80px / 100px;
       place-content:unsafe center unsafe end;place-items:unsafe end safe center}
     #f{width:160px;height:90px}`,
    'const flip=ref(false)'
  )
  const cols = () => [...'abcde'].map((k) => ui.id(k).x)
  assert.deepEqual(cols(), [0, 100, 250, 70, 180])
  ui.click('Mirror')
  assert.deepEqual(cols(), [270, 130, 90, 200, 20])
  assert.equal(ui.id('a').y, 10)
  assert.equal(ui.id('c').y, 20)
  assert.equal(ui.id('f').x - ui.id('track').x, -40)
  assert.equal(ui.id('f').y - ui.id('track').y, -30)
})

test('direction is inherited, can override dir and preserves physical text edges', async (t) => {
  const ui = await boxes(
    t,
    `
  <article dir="ltr">
    <p id="a">Turn</p><p id="b">Turn</p><p id="c">Turn</p>
    <p id="d" dir="ltr">Turn</p><p id="e" dir="rtl">Turn</p>
  </article>`,
    `article{direction:rtl}p{width:200px;height:30px;text-align:start}
  #b{text-align:right}#c{text-align:left}#e{text-align:end}`
  )
  const pixels = (k) => {
    const { x, y, w, h } = ui.id(k)
    return Array.from({ length: h }, (_, j) => ui.rgb.slice((y + j) * 640 + x, (y + j) * 640 + x + w))
  }
  assert.deepEqual(pixels('a'), pixels('b'))
  assert.deepEqual(pixels('c'), pixels('d'))
  assert.deepEqual(pixels('c'), pixels('e'))
  assert.notDeepEqual(pixels('a'), pixels('c'))
})

test('invalid combinations of axis, edge and overflow keywords are diagnosed', async (t) => {
  const { compile } = await import('../src/compiler/index.js')
  for (const entry of [
    'align-self:left',
    'align-content:safe stretch',
    'justify-items:unsafe baseline',
    'place-content:safe',
    'place-items:start end center',
    'justify-content:self-start',
    'place-self:unsafe auto',
    'align-items:safe first baseline',
    'direction:auto'
  ]) {
    const dir = await scratch(t, `<template><main/></template><style>main{${entry} }</style>`)
    assert.throws(() => compile(dir), /App\.vue.*[\s\S]*Invalid /, entry)
  }
})

test('collapsing a flex item preserves the original line height and releases its width and margins', async (t) => {
  const ui = await boxes(
    t,
    `
    <section id="row" :class="{ shrink }">
      <button id="incoming" @click="shrink=!shrink">Fold</button>
      <article id="notice"><button id="nested">Close</button></article>
      <button id="outgoing">Next</button>
    </section>
    <footer id="footer">Waiting</footer>`,
    `section{width:312px;display:flex;gap:6px;align-items:center}
     section>button{flex:1;min-width:0;height:30px}
     article{display:flex;width:80px;height:60px;margin:6px;flex:none}
     .shrink article{visibility:collapse}
     #nested{visibility:visible}
     footer{height:30px}`,
    'const shrink=ref(false)'
  )
  assert.deepEqual(ui.size('incoming', 'outgoing'), [104, 104])
  assert.equal(ui.id('footer').y, 72)
  ui.app.key(13)
  assert.ok(ui.id('notice').hidden && ui.id('nested').hidden)
  assert.deepEqual(ui.size('incoming', 'outgoing'), [153, 153])
  assert.equal(ui.id('outgoing').x, 159)
  assert.equal(ui.id('outgoing').y, 21)
  assert.equal(ui.id('footer').y, 72)
  ui.app.key(9)
  assert.ok(ui.id('outgoing').focused)
  ui.tap('incoming')
  assert.deepEqual(ui.size('incoming', 'outgoing'), [104, 104])
  assert.ok(!ui.id('nested').hidden)
  assert.equal(ui.fault(), '')
})

test('wrapped and all-collapsed lines preserve the largest strut after reflow', async (t) => {
  const ui = await boxes(
    t,
    `
    <section id="s">
      <p class="fold"/><p id="a"/><p class="fold small"/><p id="b"/><p id="c"/>
    </section>
    <div id="d"><p class="fold"/><p class="fold small"/></div>
    <article id="col"><p class="fold"/><p id="last"/></article>`,
    `section,div,article{display:flex;align-items:flex-start;gap:8px}
     section{width:132px;flex-wrap:wrap}
     p{width:62px;height:20px;flex:none}
     .fold{visibility:collapse;height:60px}
     .small{height:36px}
     div{width:200px}article{display:inline-flex;flex-direction:column}
     #col .fold{width:116px}`
  )
  assert.equal(ui.id('s').h, 88)
  assert.equal(ui.id('a').y, 0)
  assert.equal(ui.id('b').x, 70)
  assert.equal(ui.id('c').y, 68)
  assert.equal(ui.id('d').h, 60)
  assert.equal(ui.id('col').w, 116)
  assert.equal(ui.id('col').h, 20)
  assert.equal(ui.id('last').y, 148)
})

test('nested struts in an inline flex row keep their cross size and do not leave a phantom gap', async (t) => {
  const ui = await boxes(
    t,
    `<article id="outer">
    <div id="left"><p id="a"/><p class="tall"/></div>
    <div id="right"><p class="short"/><p id="b"/></div>
    <p class="short"/>
  </article>`,
    `article,div{display:inline-flex;gap:10px;align-items:center}
     p{width:40px;height:20px;flex:none}
     .short,.tall{visibility:collapse;width:80px;height:36px}
     .tall{height:80px}
    `
  )
  assert.deepEqual(ui.size('outer', 'left', 'right'), [90, 40, 40])
  assert.equal(ui.id('outer').h, 80)
  assert.equal(ui.id('b').x, 50)
  assert.equal(ui.id('b').y, 30)
})
