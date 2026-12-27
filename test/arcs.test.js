import test from 'node:test'
import assert from 'node:assert/strict'
import { scratch, preview } from './support.js'
import { compile } from '../src/compiler/index.js'

test('reactive elliptical arcs match static tessellation in both directions and at all rotations', async (t) => {
  const cases = [
    'M10 55 A45 45 0 0 1 100 55Z',
    'M10 55 a45 45 0 00 90 0z',
    'M15 40 A39 28 30 1 0 75 55L65 30 Z',
    'M15 40 a39 28 30 1 1 60 15L65 30 Z',
    'M10 62 a5 10 70 0 0 95 3l0 -15Z',
    'M15 60 A40 30 -15 0175 60 40 30 15 0 1 15 60z',
    'M10 50 A0 30 0 0 1 90 50 L80 85 Z',
    'M10 50 A12 31 0 1 1 10 50 L80 85 L25 70Z',
    'm32 80 a28 27 60 0 1 0 -54 48 30 33 0 1 30 54z'
  ]
  const dir = await scratch(
    t,
    `<template><main><svg id="map" width="660" height="330">
    ${cases
      .map(
        (d, i) => `<g transform="translate(${(i % 3) * 220} ${110 * Math.floor(i / 3)})">
      <path d="${d}" fill="#148858"/>
      <path transform="translate(110 0)" :d="'${d}'" fill="#148858"/>
    </g>`
      )
      .join('')}
  </svg></main></template>`
  )
  const ui = await preview(dir, 800, 600),
    { x, y } = ui.id('map')
  for (let i = 0; i < cases.length; i++) {
    let count = 0,
      mismatches = 0
    for (let j = 0; j < 110; j++)
      for (let k = 0; k < 110; k++) {
        const index = (y + 110 * Math.floor(i / 3) + j) * 800 + x + 220 * (i % 3) + k
        if (ui.rgb[index] !== 0xffffff) count++
        if (ui.rgb[index] !== ui.rgb[index + 110]) mismatches++
      }
    assert.ok(count > 100, cases[i])
    assert.ok(mismatches <= 5, cases[i] + ' differs by ' + mismatches + ' pixels')
  }
})

test('arc flags, path capacity and invalid skew fail clearly', async (t) => {
  for (const [command, message] of [
    ['A1 2 0 2 0 4 5', /large-arc/],
    ['a1 2 0 0 1 4', /Missing/],
    ['L1 2 '.repeat(1300) + 'a1 2 0 0 0 3 4 '.repeat(150), /Too many/]
  ]) {
    const dir = await scratch(t, `<template><svg><path :d="'M0 0 ${command}'"/></svg></template>`)
    assert.throws(() => compile(dir), message)
  }
  for (const [command, message] of [
    ['<path :d="\`M5 10 A10 10 0 \${n} 0 20 10\`"/>', /arc flags/],
    ['<path d="M5 10L0 0" :transform="\`skewX(\${n*45})\`"/>', /skew angle/]
  ]) {
    const dir = await scratch(
      t,
      `<script setup>const n=ref(2)</script><template><svg>${command}</svg></template>`
    )
    const ui = await preview(dir, 320, 240)
    assert.match(ui.fault(), message)
  }
})

test('arcTo computes tangents in the current transform and supports degenerate lines', async (t) => {
  const dir = await scratch(
    t,
    `<script setup>
  function draw(c){
    c.strokeStyle='#003366'
    c.lineWidth=4
    c.beginPath()
    c.arcTo(10,20,20,20,5)
    c.translate(0,10)
    c.arcTo(90,10,90,90,20)
    c.arcTo(90,90,120,90,0)
    c.arcTo(90,105,90,120,10)
    c.stroke()
    c.setTransform(1,0,0,-1,100,140)
    c.beginPath()
    c.moveTo(10,20)
    c.arcTo(90,20,90,100,20)
    c.lineTo(90,100)
    c.stroke()
  }
  </script><template><canvas id="art" @draw="draw" width="220" height="140"/></template>`
  )
  const ui = await preview(dir, 400, 320)
  const { x, y } = ui.id('art')
  const at = (u, v) => ui.rgb[(y + v) * 400 + x + u]
  for (const [a, b] of [
    [70, 20],
    [84, 26],
    [90, 50],
    [90, 112],
    [184, 114],
    [190, 48]
  ])
    assert.equal(at(a, b), 0x003366)
  for (const [a, b] of [
    [90, 20],
    [80, 40],
    [190, 120],
    [111, 102]
  ])
    assert.equal(at(a, b), 0xffffff)
})

test('two-circle gradients honor transforms, reversed radii, transparent regions and degenerate cases', async (t) => {
  const dir = await scratch(
    t,
    `<script setup>
  function draw(c){
    c.fillStyle='#336688'
    c.fillRect(0,0,420,210)
    const cone=c.createRadialGradient(20.5,50.5,10,40.5,50.5,50)
    cone.addColorStop(0,'black')
    cone.addColorStop(1,'white')
    c.fillStyle=cone
    c.fillRect(0,0,100,100)
    c.save()
    c.translate(100,0)
    c.scale(2,1)
    c.fillRect(0,0,100,100)
    c.restore()
    const reverse=c.createRadialGradient(340.5,50.5,50,320.5,50.5,10)
    reverse.addColorStop(0,'white')
    reverse.addColorStop(1,'black')
    c.fillStyle=reverse
    c.fillRect(300,0,100,100)
    const strip=c.createRadialGradient(10.5,150.5,10,90.5,150.5,10)
    strip.addColorStop(0,'black')
    strip.addColorStop(1,'white')
    c.fillStyle=strip
    c.fillRect(0,100,100,100)
    const empty=c.createRadialGradient(100,100,10,100,100,10)
    empty.addColorStop(0,'red')
    c.fillStyle=empty
    c.fillRect(100,100,100,100)
    const ray=c.createRadialGradient(210.5,150.5,0,250.5,150.5,40)
    ray.addColorStop(0,'black')
    ray.addColorStop(1,'white')
    c.fillStyle=ray
    c.fillRect(200,100,100,100)
    const concentric=c.createRadialGradient(350.5,150.5,10,350.5,150.5,40)
    concentric.addColorStop(0,'black')
    concentric.addColorStop(1,'white')
    c.fillStyle=concentric
    c.fillRect(300,100,100,100)
  }</script>
  <template><canvas id="art" @draw="draw" width="420" height="210"/></template>`
  )
  const ui = await preview(dir, 640, 480),
    { x, y } = ui.id('art')
  const at = (u, v) => ui.rgb[(y + v) * 640 + x + u]
  function gray(u, v, value) {
    const c = at(u, v)
    assert.ok(Math.abs((c & 255) - value) <= 2 && (c & 255) === c >> 16, u + ',' + v + ' = ' + c.toString(16))
  }
  for (const [u, value] of [
    [20, 0],
    [30, 0],
    [60, 128],
    [90, 255]
  ]) {
    gray(u, 50, value)
    // At 2x, the ideal sample falls between two neighboring pixels.
    const left = at(100 + 2 * u, 50) & 255,
      right = at(101 + 2 * u, 50) & 255
    assert.ok(left <= right && Math.abs((left + right) / 2 - value) <= 2, [u, left, right])
    gray(u + 300, 50, value)
  }
  gray(40, 150, 128)
  gray(250, 150, 128)
  gray(375, 150, 128)
  gray(350, 150, 0)
  for (const u of [40, 110, 207]) assert.equal(at(u, 110), 0x336688)
})

test('SVG gradients resolve the local bounding box, focal circles, transforms and spread', async (t) => {
  const dir = await scratch(
    t,
    `<script setup>const offset=ref(0)</script>
  <template><main><svg id="map" width="400" height="220">
  <defs>
    <radialGradient id="oval"><stop offset="0" stop-color="black"/><stop offset="100%" stop-color="white"/></radialGradient>
    <radialGradient id="spot" gradientUnits="userSpaceOnUse" cx="280.5" cy="50.5" r="50" fx="260.5" fy="50.5" fr="10">
      <stop offset="0" stop-color="black"/><stop offset="1" stop-color="white"/>
    </radialGradient>
    <linearGradient id="mirror" x2="25%" spreadMethod="reflect" :gradientTransform="\`translate(\${offset/100} 0)\`">
      <stop offset="0" stop-color="black"/><stop offset="1" stop-color="white"/>
    </linearGradient>
    <linearGradient id="tile" x2="25%" spreadMethod="repeat">
      <stop offset="0" stop-color="black"/><stop offset="1" stop-color="white"/>
    </linearGradient>
  </defs>
  <rect width="200" height="100" fill="url(#oval)"/>
  <rect x="200" width="200" height="100" fill="url(#spot)"/>
  <rect y="110" width="200" height="100" fill="url(#mirror)"/>
  <rect x="200" y="110" width="200" height="100" fill="url(#tile)"/>
  </svg><button @click="offset=25">Shift</button></main></template>`
  )
  const ui = await preview(dir, 640, 400),
    { x, y } = ui.id('map')
  const at = (u, v) => ui.rgb[(y + v) * 640 + x + u] & 255
  for (const [i, j] of [
    [150, 50],
    [100, 75],
    [300, 50]
  ])
    assert.ok(Math.abs(at(i, j) - 128) < 4)
  assert.ok(at(0, 150) < 4 && at(50, 150) > 250 && at(100, 150) < 4)
  assert.ok(at(200, 150) < 4 && at(250, 150) < 4 && at(299, 150) > 250)
  ui.click('Shift')
  assert.ok(at(0, 150) > 250 && at(50, 150) < 4 && at(100, 150) > 250)
})

test('gradient scanlines agree with independent narrow fills including shifted stops and shrinking circles', async (t) => {
  const ramps = [
    'LinearGradient(0,0,96,0)',
    'LinearGradient(88,80,2,-2)',
    'RadialGradient(48.5,50.5,0,48.5,50.5,52)',
    'RadialGradient(27,25,4,50,53,64)',
    'RadialGradient(50,53,64,27,25,4)',
    'RadialGradient(30.5,40.5,6,66.5,42.5,43)'
  ]
  const cases = ramps
    .map(
      (call, i) => `
    const g${i}=c.create${call}
    g${i}.addColorStop(${i % 2 ? '0.2' : '0'},'#0088ef')
    g${i}.addColorStop(${i % 2 ? '0.85' : '1'},'#f12266')
    c.fillStyle=g${i}
    c.fillRect(0,0,96,96)
    c.translate(0,100)
    for(let i=0;i<12;i++) c.fillRect(i*8,0,8,96)
    c.translate(100,-100)`
    )
    .join('\n')
  const dir = await scratch(
    t,
    `<script setup>
    function draw(c){${cases}}
  </script>
  <template><canvas id="ramps" width="600" height="200" @draw="draw"/></template>`
  )
  const ui = await preview(dir, 640, 240)
  const { x, y } = ui.id('ramps')
  for (let i = 0; i < 96; i++) {
    const p = (y + i) * 640 + x
    assert.deepEqual(ui.rgb.slice(p, p + 600), ui.rgb.slice(p + 64000, p + 64600), 'gradient row ' + i)
  }
})

test('fractional drawing constants retain precision across geometric operations', async (t) => {
  const dir = await scratch(
    t,
    `<script setup>
  const angle=ref(45)
  function draw(c){
    const phase=angle.value*Math.PI/180
    const a=20.25
    const b=Math.sqrt(400)+Math.hypot(3,4)
    const tilted=Math.atan2(1,1)
    const x=a+Math.sin(tilted)*Math.sqrt(2)*10
    const y=b+Math.tan(phase)*5
    c.fillStyle='#cc3311'
    c.fillRect(x,y,10,10)
  }
  </script>
  <template><main><canvas id="art" @draw="draw" width="100" height="80"/>
  <button @click="angle=0">Move</button></main></template>`
  )
  const ui = await preview(dir, 400, 320)
  const { x, y } = ui.id('art')
  const at = (u, v) => ui.rgb[(y + v) * 400 + x + u]
  assert.equal(at(33, 32), 0xcc3311)
  assert.ok(at(30, 33) !== 0xffffff && at(30, 33) !== 0xcc3311)
  assert.equal(at(33, 26), 0xffffff)
  ui.click('Move')
  assert.equal(at(33, 26), 0xcc3311)
})
