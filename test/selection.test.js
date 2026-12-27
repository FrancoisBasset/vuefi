import test from 'node:test'
import assert from 'node:assert/strict'
import { scratch, preview, makeRecipe } from './support.js'

function key(ui, value, mods = 2) {
  const code = typeof value === 'number' ? value : value.charCodeAt(0)
  ui.app.key_event(code, mods, 1)
  ui.app.key_event(code, mods, 0)
}
function drag(ui, start, from, end, to, y = 9, dy = 9) {
  const a = ui.id(start),
    b = ui.id(end),
    p = ui.app.pointer
  p(a.x + from, a.y + y, 1, 0)
  p(b.x + to, b.y + dy, 2, 0)
  p(b.x + to, b.y + dy, 0, 0)
}
async function project(t, body, extra = '') {
  const dir = await scratch(
    t,
    `<template><main>${body}</main></template><style>
    main{font-family:monospace;font-size:20px;gap:12px;padding:24px}
    .off{user-select:none}${extra}</style>`
  )
  return preview(dir, 640, 550)
}
test('document selection crosses styled runs both ways and pastes into a field', async (t) => {
  const dir = await scratch(t)
  await makeRecipe(dir, 'selection')
  const ui = await preview(dir, 620, 520)
  const result = () => ui.id('result').text
  ui.tap('code', 0.15)
  assert.ok(ui.rgb.includes(0xa7c8f8))
  key(ui, 'c')
  assert.equal(result(), '[FR-2418]')
  ui.tap('memo')
  key(ui, 'v')
  assert.equal(ui.id('memo').text, 'FR-2418')
  drag(ui, 'flight', 1, 'last', 135)
  key(ui, 'c')
  assert.equal(result(), '[ORION à 12 h.\nFR-2418\nPorte 6]')
  drag(ui, 'last', 135, 'flight', 1)
  assert.equal(ui.id('status').text, 'Copies 2 · 29 caractères')
  key(ui, 'c')
  assert.equal(result(), '[ORION à 12 h.\nFR-2418\nPorte 6]')
  key(ui, 'a')
  key(ui, 'c')
  assert.equal(result(), '[Vol ORION à 12 h.\nFR-2418\nPorte 6]')
  ui.tap('tip')
  assert.ok(ui.rgb.includes(0xa7c8f8), 'user-select: none keeps the range')
  key(ui, 65540, 0)
  assert.ok(!ui.rgb.includes(0xa7c8f8))
  ui.click('Copier la note')
  assert.equal(ui.id('status').text, 'Copies 5 · 33 caractères')
  assert.equal(result(), '[Vol ORION à 12 h.\nFR-2418\nPorte 6]')
})

test('drag respects wrap, RTL offsets and surrogate pairs in the displayed order', async (t) => {
  const ui = await project(
    t,
    `<p id="a">1234567890</p>
  <bdo dir="rtl" id="b">ABC🚀DEF</bdo>
  <p id="c">AB🚀C⚙️DE</p>
  <pre class="off" id="result">[{{uefi.selection}}]</pre>`,
    '#a{width:80px}#b{width:112px}'
  )
  drag(ui, 'a', 16, 'a', 48, 6, 30)
  assert.equal(ui.id('result').text, '[2345678]')
  drag(ui, 'b', 16, 'b', 64)
  assert.equal(ui.id('result').text, '[🚀DE]')
  drag(ui, 'c', 32, 'c', 80)
  assert.equal(ui.id('result').text, '[🚀C⚙️]')
})

test('double click selects one word and two distant taps do not form a double click', async (t) => {
  const ui = await project(
    t,
    `<p id="a" @copy.prevent="uefi.copy('private')">Alpha Bravo</p>
    <p id="result" class="off">[{{uefi.selection}}][{{uefi.clipboard}}]</p>`
  )
  ui.tap('a', 0.03)
  ui.tap('a', 0.2)
  assert.equal(ui.id('result').text, '[][]')
  ui.tap('a', 0.2)
  assert.equal(ui.id('result').text, '[Bravo][]')
  key(ui, 'c')
  assert.equal(ui.id('result').text, '[Bravo][private]')
})

test('reactive text replacement, reordered keys and removal never transfer a selection to another row', async (t) => {
  const dir = await scratch(
    t,
    `<script setup>
  const rows=ref(['Red','Sky','Sea'])
  const show=ref(true)
  const long=ref(true)
  </script>
  <template><main>
    <section v-if="show">
      <p v-for="name in rows" :key="name" :id="name">{{name}}{{long?' notes':''}}</p>
    </section>
    <button @click="rows.reverse()">Flip</button>
    <button @click="long=false">Short</button>
    <button @click="show=false">Hide</button>
    <p id="chosen">[{{uefi.selection}}]</p>
  </main></template><style>section p { user-select:all; }</style>`
  )
  const ui = await preview(dir, 640, 500)
  ui.tap('Red', 0.02)
  assert.equal(ui.id('chosen').text, '[Red notes]')
  ui.click('Flip')
  assert.equal(ui.id('chosen').text, '[Red notes]')
  ui.click('Short')
  assert.equal(ui.id('chosen').text, '[Red]')
  ui.click('Hide')
  assert.equal(ui.id('chosen').text, '[]')
  assert.equal(ui.fault(), '')
})

test('clipboard capacity is visible and a pictogram is never split at the limit', async (t) => {
  const ui = await project(
    t,
    `<article id="block"><p>${'a'.repeat(127)}</p><p>${'b'.repeat(126)}🚀</p></article>
    <p id="status">{{uefi.selectionTruncated?'short':'ok'}} {{uefi.selection.length}} / {{uefi.clipboard.length}}</p>`,
    'article{user-select:all}'
  )
  ui.tap('block', 0.1, 0.12)
  key(ui, 'c')
  assert.equal(ui.id('status').text, 'short 254 / 254')
  assert.equal(ui.fault(), '')
})

test('copy skips generated content, respects explicit breaks and separates table cells', async (t) => {
  const dir = await scratch(
    t,
    `<script setup>
    const table=ref(null)
    const group=ref(null)
  </script>
  <template><main>
    <section ref="group"><p>One<br/><br/>Two <em>and</em> three</p>
    <table ref="table"><tbody>
      <tr><td>Port</td><td>Depth</td></tr>
      <tr><td>Brest</td><td>18</td></tr>
    </tbody></table>
    </section>
    <button @click="group.copy()">Copy</button>
    <button @click="table.select()">Table</button>
    <pre id="result">[{{uefi.clipboard}}]</pre>
  </main></template><style>p::before{content:'Note: '}td{padding:8px}</style>`
  )
  const ui = await preview(dir)
  ui.click('Copy')
  assert.equal(ui.id('result').text, '[One\n\nTwo and three\nPort\tDepth\nBrest\t18]')
  ui.click('Table')
  key(ui, 'c')
  assert.equal(ui.id('result').text, '[Port\tDepth\nBrest\t18]')
})

test('drag follows a scrolled and translated line, even after a selection reversal', async (t) => {
  const dir = await scratch(
    t,
    `<script setup>const text=ref(null)</script>
    <template><main>
      <pre ref="text" id="text">ABCDEFGHIJKLMNO</pre>
      <button @click="text.scrollTo(64,0)">Scroll</button>
      <p id="result">[{{uefi.selection}}]</p>
    </main></template><style>
      main { padding:0; }
      pre { font-family: monospace; font-size: 20px; width:120px; height:56px;
        padding:0; transform:translateX(40px) scale(1.5); transform-origin:left top; overflow:auto; user-select:text; }
    </style>`
  )
  const ui = await preview(dir, 640, 420)
  ui.click('Scroll')
  assert.equal(ui.id('text').x, 40)
  drag(ui, 'text', 1, 'text', 96, 25, 25)
  assert.equal(ui.id('result').text, '[EFGH]')
  drag(ui, 'text', 96, 'text', 1, 25, 25)
  assert.equal(ui.id('result').text, '[EFGH]')
})

test('three short hard lines fit, and selecting and painting use their combined height', async (t) => {
  const ui = await project(
    t,
    `<pre id="lines">abc
def
ghi</pre><p id="result">[{{uefi.selection}}]</p>`,
    '#lines { height:105px; padding: 10px; white-space: pre-wrap; background: white; color: black; }'
  )
  const box = ui.id('lines')
  const ink = (y) => {
    let n = 0
    for (let i = 0; i < 25; i++)
      for (let x = 0; x < 48; x++) if (ui.rgb[(box.y + y + i) * 640 + box.x + 10 + x] !== 0xffffff) n++
    return n
  }
  for (const y of [15, 40, 65]) assert.ok(ink(y) > 40, 'missing glyphs at ' + y)
  drag(ui, 'lines', 10, 'lines', 58, 77, 77)
  assert.equal(ui.id('result').text, '[ghi]')
})
