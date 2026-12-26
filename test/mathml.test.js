import test from 'node:test'
import assert from 'node:assert/strict'
import { scratch, preview, example } from './support.js'
import { compile } from '../src/compiler/index.js'

test('fractions, roots, Greek tokens, superscripts and limits receive their own boxes', async (t) => {
  const dir = await scratch(
    t,
    `<template>
    <main>
      <math display="block">
        <mi>x</mi><mo>=</mo>
        <mfrac id="fraction">
          <mrow><mi>α</mi><mo>±</mo>
            <msqrt id="root"><msup><mi>b</mi><mn>2</mn></msup></msqrt>
          </mrow>
          <mn>12</mn>
        </mfrac>
      </math>
      <math><munderover><mo>∑</mo><mi>i</mi><mi>n</mi></munderover>
        <msub><mi>a</mi><mi>j</mi></msub><mo>≤</mo><mi>π</mi></math>
    </main>
    </template>`
  )
  const ui = await preview(dir, 400, 300)
  const get = ui.find
  assert.ok(get('α').y < get('12').y)
  assert.ok(get('b').y > get('2').y && get('b').x < get('2').x)
  assert.ok(get('i').y > get('∑').y && get('n').y < get('∑').y)
  assert.ok(get('a').y < get('j').y)
  assert.ok(get('x').x > 100)
  const f = ui.id('fraction')
  const y = get('12').y - 4
  for (let x = f.x + 1; x < f.x + f.w - 1; x++) assert.equal(ui.rgb[y * 400 + x], 0)
  const root = ui.id('root')
  assert.equal(ui.rgb[(root.y + 1) * 400 + root.x + root.w - 1], 0)
  for (const name of ['α', 'π', '∑', '≤']) {
    const n = get(name)
    let ink = 0
    for (let j = n.y; j < n.y + n.h; j++)
      for (let i = n.x; i < n.x + n.w; i++) if (ui.rgb[j * 400 + i] !== 0xffffff) ink++
    assert.ok(ink > 8, name)
  }
  const bad = await scratch(t, '<template><math><mfrac><mn>1</mn></mfrac></math></template>')
  assert.throws(() => compile(bad), /requires 2/)
})
test('Orbit lab uses real timer deltas, pointer selection, a numeric model and complete reset', async () => {
  const ui = await preview(example('orbits'), 800, 600)
  const before = ui.rgb.slice()
  ui.app.key(32)
  ui.app.advance(1000)
  assert.ok(ui.find('60°') && ui.find('Pause'))
  ui.tap('speed', 0.99)
  assert.equal(ui.id('speed').text, '4')
  assert.ok(ui.find('6'))
  ui.app.advance(500)
  assert.ok(ui.find('90°'))
  const sky = ui.id('sky')
  const pixel = (r) => ui.rgb[(sky.y + 164 + r) * 800 + sky.x + 195]
  assert.equal(pixel(114), 0x85eed8)
  ui.app.pointer(510, 424, 1)
  assert.equal(pixel(72), 0x85eed8)
  ui.app.key(114)
  assert.ok(ui.find('30°') && ui.find('Play'))
  assert.ok(ui.id('run').focused)
  assert.ok(before.every((p, i) => ui.rgb[i] === p))
})
