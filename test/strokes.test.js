import assert from 'node:assert/strict'
import test from 'node:test'
import { preview, scratch } from './support.js'
import { compile } from '../src/compiler/index.js'

test('Canvas composites one translucent stroke at joins, crossings and strip boundaries', async (t) => {
  const dir = await scratch(
    t,
    `<script setup>
  function draw(c){
    c.globalAlpha=0.5
    c.lineWidth=16
    c.lineCap='round'
    c.strokeStyle='black'
    c.beginPath()
    c.moveTo(20,20)
    c.lineTo(140,140)
    c.lineTo(140,20)
    c.lineTo(20,140)
    c.lineTo(20,20)
    c.stroke()
    c.beginPath()
    c.moveTo(10,80)
    c.lineTo(150,80)
    c.stroke()
  }
  </script><template><canvas id="ink" @draw="draw" width="160" height="160"/></template>`
  )
  const ui = await preview(dir, 400, 320),
    { x, y } = ui.id('ink')
  const color = (i, j) => ui.rgb[(y + j) * 400 + x + i] & 255
  for (let i = 20; i <= 140; i++) {
    const expected = i >= 72 && i < 88 ? 63 : 127
    for (const value of [color(i, i), color(20, i), color(140, i)])
      assert.ok(Math.abs(value - expected) <= 1, [value, expected, i])
  }
  assert.equal(color(11, 12), 255)
})

test('Canvas bevel, round, miter fallback and true corners remain distinct under a transform', async (t) => {
  const dir = await scratch(
    t,
    `<script setup>
  function draw(c){
    c.strokeStyle='#005588'
    c.lineWidth=20
    for(let i=0;i<4;i++){
      c.save()
      c.translate(i*80,0)
      c.beginPath()
      c.moveTo(12,20)
      c.lineTo(60,20)
      c.lineTo(60,64)
      if(i===0)c.lineJoin='bevel'
      else if(i===1)c.lineJoin='round'
      else c.lineJoin='miter'
      if(i===3)c.miterLimit=1
      c.stroke()
      c.restore()
    }
    c.scale(2,1)
    c.beginPath()
    c.moveTo(20,90)
    c.lineTo(20,140)
    c.lineTo(80,140)
    c.stroke()
  }
  </script><template><canvas id="ink" @draw="draw" width="320" height="160"/></template>`
  )
  const ui = await preview(dir, 400, 320),
    { x, y } = ui.id('ink')
  const at = (i, j) => ui.rgb[(y + j) * 400 + x + i]
  const ink = 0x005588
  assert.equal(at(66, 13), 0xffffff)
  assert.equal(at(146, 13), ink)
  assert.equal(at(149, 10), 0xffffff)
  assert.equal(at(229, 10), ink)
  assert.equal(at(306, 13), 0xffffff)
  assert.equal(at(21, 100), ink)
  assert.equal(at(59, 100), ink)
  assert.equal(at(61, 100), 0xffffff)
  assert.equal(at(120, 129), 0xffffff)
  assert.equal(at(120, 132), ink)
})

test('dashes repeat odd arrays, reset at subpaths and retain their state through save and restore', async (t) => {
  const dir = await scratch(
    t,
    `<script setup>
  const dash=ref(8)
  function draw(c){
    c.lineWidth=6
    c.strokeStyle='#772255'
    c.setLineDash([dash.value])
    c.beginPath()
    c.moveTo(10,10)
    c.lineTo(29,10)
    c.moveTo(10,20)
    c.lineTo(60,20)
    c.stroke()
    c.save()
    c.lineDashOffset=-4
    c.translate(0,20)
    c.beginPath()
    c.moveTo(10,10)
    c.lineTo(60,10)
    c.stroke()
    c.setLineDash([])
    c.beginPath()
    c.moveTo(10,20)
    c.lineTo(60,20)
    c.stroke()
    c.restore()
    c.beginPath()
    c.moveTo(10,50)
    c.lineTo(25,50)
    c.lineTo(60,50)
    c.stroke()
    c.setLineDash([0,18])
    c.lineCap='round'
    c.beginPath()
    c.moveTo(10,60)
    c.lineTo(60,60)
    c.stroke()
  }
  </script><template><main><canvas id="ink" @draw="draw" width="100" height="80"/>
  <button @click="dash=4">Short</button></main></template>`
  )
  const ui = await preview(dir, 400, 320),
    { x, y } = ui.id('ink')
  const solid = (i, j) => ui.rgb[(y + j) * 400 + x + i] === 0x772255
  for (let i = 0; i < 50; i++) {
    if (i < 19) assert.equal(solid(10 + i, 10), i % 16 < 8)
    for (const row of [20, 50]) assert.equal(solid(10 + i, row), i % 16 < 8)
    assert.equal(solid(10 + i, 30), (i + 12) % 16 < 8)
    assert.equal(solid(10 + i, 40), true)
  }
  assert.ok(solid(10, 60) && solid(28, 60) && !solid(20, 60))
  ui.click('Short')
  for (let i = 0; i < 50; i++) assert.equal(solid(10 + i, 20), i % 8 < 4)
})

test('pathLength calibrates dash patterns, gradient stroke and SVG hit regions use visible segments', async (t) => {
  const dir = await scratch(
    t,
    `<script setup>
  const n=ref(5)
  const clicks=ref(0)
  </script>
  <template><main><svg id="map" width="240" height="160">
    <g stroke="#225588" stroke-width="8" :stroke-dasharray="\`\${n},5\`">
      <line x1="20" y1="30" x2="220" y2="30" pathLength="100" @click="clicks++"/>
      <line x1="20" y1="50" x2="220" y2="50" pathLength="100" stroke-dashoffset="5"/>
      <line x1="20" y1="70" x2="220" y2="70" pathLength="100" stroke-dasharray="0,0"/>
      <line x1="20" y1="90" x2="220" y2="90" stroke-dasharray="none"/>
      <line x1="20" y1="110" x2="220" y2="110" :stroke-dasharray="[n,5]"/>
    </g>
  </svg><p>Hits {{clicks}}</p><button @click="n=10">Grow</button></main></template>`
  )
  const ui = await preview(dir, 400, 320),
    { x, y } = ui.id('map')
  const ink = (i, j) => ui.rgb[(y + j) * 400 + x + i] === 0x225588
  for (let i = 0; i < 200; i++) {
    assert.equal(ink(20 + i, 30), i % 20 < 10)
    assert.equal(ink(20 + i, 50), i % 20 >= 10)
    assert.ok(ink(20 + i, 70) && ink(20 + i, 90))
    assert.equal(ink(20 + i, 110), i % 10 < 5)
  }
  for (const i of [25, 35, 45]) {
    ui.app.pointer(x + i, y + 30, 1)
    ui.app.pointer(x + i, y + 30, 0)
  }
  assert.ok(ui.find('Hits 2'))
  ui.click('Grow')
  for (let i = 0; i < 200; i++) assert.equal(ink(20 + i, 30), i % 30 < 20)
})

test('invalid dash lengths fail at source, and excessive repeated paths are bounded at runtime', async (t) => {
  for (const [source, why] of [
    ['<svg><line stroke-dasharray="-1,2"/></svg>', /dash lengths/i],
    ['<svg><path d="M1 1L0 0" pathLength="0"/></svg>', /pathLength/],
    ['<svg><rect width="4" height="2" stroke-linejoin="unknown"/></svg>', /miter/],
    [
      '<svg><rect width="4" height="2" stroke-dasharray="1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17"/></svg>',
      /dash lengths/
    ]
  ]) {
    const dir = await scratch(t, `<template>${source}</template>`)
    assert.throws(() => compile(dir), why)
  }
  const dir = await scratch(
    t,
    `<template><svg width="200" height="100"><path d="M0 50 L200 50" stroke="blue" stroke-dasharray="0.001 0.001"/></svg></template>`
  )
  const ui = await preview(dir)
  assert.match(ui.fault(), /too many dashes/)
})

test('elliptic and independent radii agree in Canvas and SVG, with negative sizes and clamping', async (t) => {
  const dir = await scratch(
    t,
    `<script setup>
  const rx=ref(42)
  function draw(c){
    c.fillStyle='#175533'
    c.beginPath()
    c.roundRect(0,0,120,60,{x:rx.value,y:15})
    c.fill()
    c.beginPath()
    c.roundRect(260,0,-120,60,[30,0,15,0])
    c.fill()
    c.beginPath()
    c.roundRect(280,0,120,60,[60,100,60,100])
    c.fill()
  }
  </script>
  <template><main><canvas id="ink" @draw="draw" width="410" height="70"/>
    <svg id="map" width="410" height="70">
      <rect width="120" height="60" :rx="rx" ry="15" fill="#175533"/>
      <rect x="140" width="120" height="60" rx="120" ry="15" fill="#175533"/>
    </svg>
    <button @click="rx=60">Stretch</button>
  </main></template>`
  )
  const ui = await preview(dir, 600, 320)
  const read = (id) => {
    const { x, y } = ui.id(id)
    return (i, j) => ui.rgb[(y + j) * 600 + x + i]
  }
  const a = read('ink'),
    b = read('map')
  for (let i = 0; i < 120; i++) for (let j = 0; j < 60; j++) assert.equal(a(i, j), b(i, j))
  assert.equal(a(141, 1), 0x175533)
  assert.equal(a(257, 1), 0xffffff)
  assert.equal(a(141, 58), 0xffffff)
  assert.equal(a(258, 58), 0x175533)
  assert.equal(a(299, 2), 0x175533)
  assert.equal(a(282, 2), 0xffffff)
  ui.click('Stretch')
  for (let i = 0; i < 120; i++) for (let j = 0; j < 60; j++) assert.equal(a(i, j), b(140 + i, j))
})
