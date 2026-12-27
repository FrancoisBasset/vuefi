import test from 'node:test'
import fs from 'node:fs/promises'
import path from 'node:path'
import assert from 'node:assert/strict'
import { compile } from '../src/compiler/index.js'
import { scratch, preview } from './support.js'

async function page(t, body, css, script = '') {
  return preview(
    await scratch(
      t,
      `<script setup>${script}</script>
    <template><main>${body}</main></template>
    <style>main{padding:10px;gap:6px}${css}</style>`
    ),
    640,
    480
  )
}

test('generated strings, escapes and data attributes render in source order without a second cascade', async (t) => {
  const ui = await page(
    t,
    `<p id="a" data-caption="VueFI">Start <b>here</b></p>
  <div id="b" :title="msg" v-text="msg"/>
  <p title="literal" id="c"/>`,
    String.raw`
  #a::before{content:attr(data-caption) "\3a  " ;color:red}
  #a::after {content:" \"\2192\" " attr(data-absent) "end"}
  #a > span{ background:#443322 }
  div::before{content:"Value [" attr(title) "]"}
  div::after{content:"var(--literal)"}
  #c:empty::after{content:"empty!"}
  #c:not(:empty)::after{content:"not empty"}
  `,
    "const msg=ref('abc')"
  )
  assert.deepEqual(ui.texts(), [
    'VueFI: ',
    'Start ',
    'here',
    ' "→" end',
    'Value [abc]',
    'abc',
    'var(--literal)',
    'empty!'
  ])
  assert.ok(ui.find('VueFI:').x < ui.find('Start').x)
  assert.ok(!ui.rgb.includes(0x443322))
})

test('generated parts never claim a pointer, focus or structural selector index', async (t) => {
  const ui = await page(
    t,
    `<section><button id="save" :data-qty="n" autofocus @click.self="n++">Store</button>
    <span v-if="n>1" id="new">New</span>
    <button id="exit">Exit</button></section>`,
    `
    section::before,section::after{content: "panel";padding:2px}
    section > button:first-child::before{content:"Qty " attr(data-qty);padding:4px;background:#992233}
    button + button:last-of-type::after{content:'Adjacent'}
    button:focus::after{content:"Focus"}
    section:has(#new) #save::before{background:#0033bb}`,
    'const n=ref(1)'
  )
  assert.ok(ui.id('save').focused && ui.find('Focus') && ui.find('Adjacent'))
  assert.ok(ui.rgb.includes(0x992233))
  const piece = ui.find('Qty 1')
  ui.app.pointer(piece.x + 2, piece.y + 2, 1, 0)
  ui.app.pointer(piece.x + 2, piece.y + 2, 0, 0)
  assert.ok(ui.id('save').focused && ui.find('Qty 2') && ui.find('New'))
  assert.ok(!ui.find('Adjacent') && ui.rgb.includes(0x0033bb))
  ui.click('Store')
  assert.ok(ui.find('Qty 3'))
  ui.app.key(9)
  assert.ok(ui.id('exit').focused)
  assert.ok(ui.find('Focus').y >= ui.id('exit').y)
})

test('conditional content on keyed rows survives reorder, variables, important and media queries', async (t) => {
  const ui = await page(
    t,
    `<button id="reverse" @click="rows.reverse()">Reverse</button>
  <p v-for="name in rows" :key="name" :data-tag="name" :class="{high:name==='B'}">{{name}}</p>`,
    `
  main{--text:"low "}
  p.high{--text:"HIGH "}
  p::before{content:var(--text) attr(data-tag)}
  p:first-of-type::after{content:"First" !important}
  p.high::after{content:"ignored"}
  p:last-of-type::after{content:none !important}
  @media (max-width:639px){p::before{content:"narrow"}}
  `,
    "const rows=ref(['A','B'])"
  )
  assert.deepEqual(ui.texts(), ['Reverse', 'low A', 'A', 'First', 'HIGH B', 'B'])
  ui.tap('reverse')
  assert.deepEqual(ui.texts(), ['Reverse', 'HIGH B', 'B', 'First', 'low A', 'A'])
})

test('empty decoration paints an absolute box, hover toggles normal and the inline text stays put', async (t) => {
  const ui = await page(
    t,
    '<p id="caption">Cabin</p>',
    `
  p{position:relative;width:180px;padding:8px}
  p::before{content:"";position:absolute;top:3px;right:5px;width:9px;height:7px;background:#15ff82}
  p:hover::before{content:normal}
  p::after{color:blue}
  `
  )
  const cabin = ui.find('Cabin')
  assert.equal(ui.rgb.filter((c) => c === 0x15ff82).length, 63)
  ui.app.pointer(cabin.x + 1, cabin.y + 1, 0, 0)
  assert.deepEqual(ui.find('Cabin'), cabin)
  assert.ok(!ui.rgb.includes(0x15ff82))
})

test('generated content is opt-in and invalid combinations are diagnosed at compile time', async (t) => {
  const dir = await scratch(t, '<template><p>Hello</p></template>')
  assert.match(compile(dir).body, /#define USE_GENERATED 0/)
  for (const [style, message] of [
    ['p {content:"oops"}', /only with/],
    ['p::before,p{content:"oops"}', /only with/],
    ['p::before::after{content:"oops"}', /selector/],
    ['p:has(::after){color:red}', /selector/],
    ['p::after:hover{content:"oops"}', /selector/],
    ['p::before{content:attr(data-name px)}', /attr\(name\)/],
    ['p::after{content:url(image.png)}', /background-image/],
    ['p::after{content:counter(section)}', /attr\(name\)/],
    ['p::after{content:"\\110000"}', /Unicode/],
    ['input::after{content:"no"}', /wrapper/]
  ]) {
    await fs.writeFile(
      path.join(dir, 'App.vue'),
      `<template><main><p>Hello</p><input/></main></template><style>${style}</style>`
    )
    assert.throws(() => compile(dir), message, style)
  }
})
