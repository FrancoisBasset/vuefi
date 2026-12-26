import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { scratch, preview } from './support.js'
import { compile } from '../src/compiler/index.js'
import { pathPoints } from '../src/compiler/svgpath.js'

test('SVG hit maps follow the visible shape, including holes and a scaled viewBox', async (t) => {
  const dir = await scratch(
    t,
    `<script setup>
  const pick=ref('none')
  </script>
  <template><main><svg viewBox="0 0 100 100" width="200" height="200">
    <rect id="base" width="100" height="100" fill="#204060" @click="pick='base'"/>
    <path id="ring" d="M10 50 A40 40 0 1 0 90 50 A40 40 0 1 0 10 50 Z
      M30 50 A20 20 0 1 0 70 50 A20 20 0 1 0 30 50 Z"
      fill-rule="evenodd" :fill="pick==='ring'?'yellow':'white'" @click="pick='ring'"/>
  </svg><p>{{ pick }}</p></main></template>`
  )
  const ui = await preview(dir, 400, 320)
  const at = (x, y) => ui.rgb[(y + 8) * 400 + x + 8]
  assert.equal(at(100, 100), 0x204060)
  assert.equal(at(100, 40), 0xffffff)
  assert.equal(at(26, 26), 0x204060)
  ui.app.pointer(108, 48, 1)
  assert.ok(ui.find('ring'))
  assert.equal(at(100, 40), 0xffff00)
  ui.app.pointer(108, 108, 1)
  assert.ok(ui.find('base'))
  ui.tap('ring', 0.05, 0.05)
  assert.ok(ui.find('base'))
})
test('SVG paths, transforms, text, gradients and keyed interactive shape loops', async (t) => {
  const dir = await scratch(
    t,
    `<script setup>const selected=ref(0)</script>
  <template><main>
  <svg width="320" height="160" viewBox="0 0 160 80">
   <defs>
    <linearGradient id="sky">
      <stop offset="0%" stop-color="#ff0000"/><stop offset="100%" stop-color="#0000ff"/>
    </linearGradient>
    <g id="badge"><path d="M0 -4l5 8h-10z"/></g>
   </defs>
   <rect width="100%" height="100%" fill="url(#sky)"/>
   <g transform="translate(5 4)" fill="white">
    <circle v-for="i in 3" :key="i" :cx="i*30" cy="12" :r="i===selected?11:7" @click="selected=i"/>
    <use href="#badge" x="125" y="12"/>
    <line x1="0" x2="150" y1="30" y2="30" stroke="#111111"/>
    <polygon points="15,36 30,46 4,46"/>
    <ellipse cx="70" cy="42" rx="14" ry="5"/>
    <polyline points="110 39 118 46 132 35" stroke="white" fill="none" stroke-width="2"/>
    <text x="20" y="66" font-size="12">Target {{selected}}</text>
   </g>
  </svg>
  <p>Picked {{ selected }}</p>
  </main></template>`
  )
  const ui = await preview(dir, 360, 240)
  const at = (x, y) => ui.rgb[(2 * y + 8) * 360 + 2 * x + 8]
  assert.ok(at(1, 1) >> 16 > 245 && (at(158, 1) & 255) > 245)
  assert.equal(at(130, 16), 0xffffff)
  assert.equal(at(75, 46), 0xffffff)
  ui.app.pointer(8 + 2 * 95, 8 + 2 * 16, 1)
  assert.ok(ui.find('Picked 3'))
  assert.equal(at(95, 25), 0xffffff)
  const bottom = ui.rgb.slice(126 * 360, 152 * 360)
  assert.ok(bottom.filter((c) => c === 0xffffff).length > 32 * 26)
})

test('external SVG images are self-contained and use local currentColor', async (t) => {
  const dir = await scratch(
    t,
    `<template><main><img src="./logo.svg" width="100" height="100" alt="Logo"/></main></template><style>main{color:#238855}</style>`
  )
  const file = path.join(dir, 'logo.svg')
  await fs.writeFile(
    file,
    `<?xml version="1.0"?><svg viewBox="0 0 20 20" xmlns="http://www.w3.org/2000/svg"><circle cx="10" cy="10" r="8" fill="currentColor"/></svg>`
  )
  const ui = await preview(dir, 200, 200)
  assert.equal(ui.rgb[58 * 200 + 58], 0x238855)
  assert.equal(ui.rgb[10 * 200 + 10], 0xffffff)
  assert.ok(compile(dir).files.includes(file))
  for (const body of [
    '<script>run()</script>',
    '<image href="./outside.png"/>',
    '<path @click="uefi.exit()"/>',
    '<path d="M0 0 F3"/>'
  ]) {
    await fs.writeFile(file, '<svg>' + body + '</svg>')
    assert.throws(() => compile(dir), /SVG|external|command/i)
  }
})
test('relative and repeated commands, smooth handles, close paths and malformed geometry', () => {
  const fail = (m) => {
    throw new Error(m)
  }
  const data = pathPoints('M 2 3 h8 v7 l4 2 q3 2 1 2 t4 0 c1 1 2 3 4 5 s3 1 5 5 z m-1 -1 l3.2-.5', fail)
  assert.deepEqual(data.at(-2), [1, 2, 1])
  assert.deepEqual(data.at(-1), [4.2, 1.5, 0])
  for (const bad of ['M', '1 1', 'M0 0 Q1 2', 'M0 0 Z 22', 'M10 12 A3 4 0 2 2 9 10', 'M0 0 L1e99 1'])
    assert.throws(() => pathPoints(bad, fail))
})

test('clipPath geometry and luminance masks affect both pixels and event targets', async (t) => {
  const dir = await scratch(
    t,
    `<script setup>
  const radius=ref(12)
  const target=ref('none')
  </script><template><main>
  <svg id="map" width="200" height="160" viewBox="0 0 100 80">
    <defs>
      <rect id="stamp" x="85" y="12" width="10" height="12"/>
      <clipPath id="window">
        <circle cx="45" cy="40" r="36" fill="none" />
        <use href="#stamp"/>
      </clipPath>
      <mask id="donut">
        <rect width="100" height="80" fill="white"/>
        <circle cx="45" cy="40" :r="radius" fill="black"/>
      </mask>
    </defs>
    <rect width="100" height="80" fill="#112233" @click="target='rear'"/>
    <g clip-path="url(#window)" @click="target='front'">
      <rect width="100" height="80" mask="url(#donut)" fill="#ff9900"/>
    </g>
    <rect width="4" height="4" fill="lime"/>
  </svg>
  <p>{{target}}</p>
  <button @click="radius=30">Expand</button>
  </main></template>`
  )
  const ui = await preview(dir, 800, 600)
  const { x, y } = ui.id('map')
  const pixel = (i, j) => ui.rgb[(y + j * 2) * 800 + x + i * 2]
  assert.equal(pixel(2, 2), 0x00ff00)
  assert.equal(pixel(6, 5), 0x112233)
  assert.equal(pixel(45, 40), 0x112233)
  assert.equal(pixel(65, 40), 0xff9900)
  assert.equal(pixel(90, 18), 0xff9900)
  ui.tap('map', 0.45, 0.5)
  assert.ok(ui.find('rear'))
  ui.tap('map', 0.65, 0.5)
  assert.ok(ui.find('front'))
  ui.click('Expand')
  assert.equal(pixel(65, 40), 0x112233)
  ui.tap('map', 0.65, 0.5)
  assert.ok(ui.find('rear'))
})
test('mask alpha, gradient luminance, bounds, stacking and transformed clip-rule in an external SVG', async (t) => {
  const dir = await scratch(t, `<template><main><img id="icon" src="./mask.svg"/></main></template>`)
  await fs.writeFile(
    path.join(dir, 'mask.svg'),
    `<svg width="200" height="80">
  <defs>
    <linearGradient id="depth"><stop offset="0" stop-color="black"/><stop offset="100%" stop-color="white"/></linearGradient>
    <mask mask-type="alpha" id="a" maskUnits="userSpaceOnUse" x="10" width="180">
      <rect width="200" height="80" fill="black" opacity="0.5"/>
    </mask>
    <mask id="b"><rect width="200" height="80" fill="url(#depth)"/></mask>
    <clipPath id="c" transform="translate(40 14)">
      <path clip-rule="evenodd" d="M0 0h80v40h-80Z M30 10h10v20h-10Z"/>
    </clipPath>
  </defs>
  <g mask="url(#a)"><rect width="200" height="80" fill="#000000" mask="url(#b)"/></g>
  <rect width="200" height="80" fill="red" clip-path="url(#c)"/>
  </svg>`
  )
  const ui = await preview(dir, 800, 600)
  const { x, y } = ui.id('icon')
  const pixel = (i, j) => ui.rgb[(y + j) * 800 + x + i]
  assert.equal(pixel(8, 4), 0xffffff)
  assert.equal(pixel(192, 4), 0xffffff)
  assert.ok(Math.abs((pixel(100, 4) & 255) - 191) <= 2, pixel(100, 4))
  assert.ok(pixel(18, 4) > pixel(180, 4))
  assert.equal(pixel(65, 30), 0xff0000)
  assert.notEqual(pixel(75, 30), 0xff0000)
})
test('invalid references, unsupported coordinate units and recursive masks are diagnosed', async (t) => {
  for (const [defs, attr, match] of [
    ['', 'mask="url(#x)"', /referencing/],
    ['<mask id="x" maskContentUnits="objectBoundingBox"/>', 'mask="url(#x)"', /userSpaceOnUse/],
    ['<clipPath id="x"><circle r="5" clip-path="url(#x)"/></clipPath>', 'clip-path="url(#x)"', /nested/]
  ]) {
    const dir = await scratch(
      t,
      `<template><svg><defs>${defs}</defs><rect width="2" height="5" ${attr}/></svg></template>`
    )
    assert.throws(() => compile(dir), match)
  }
})

test('numeric SVG expressions compile to native path, points and transform operations', async (t) => {
  const dir = await scratch(
    t,
    [
      '<script setup>const n=ref(20)</script>',
      '<template><main>',
      '<svg id="map" width="160" height="120">',
      '<g :transform="`translate(\${n}, 0)`">',
      '<polygon :points="`0,0 \${n},0 0,20`" fill="#007799"/>',
      '</g>',
      '<path :d="`M10 60 h\${n} v20 H10z`" fill="#881133"/>',
      '<path :d="`M0 90 Q20 \${n} 40 95 t40 0 c10 0 15 -10 20 0 s10 5 20 0`" fill="none" stroke="#667788"/>',
      '<rect x="65" y="0" width="10" height="10" fill="#fabc00" :transform="n===20 ? \'translate(0 20)\' : \'translate(50 0)\'"/>',
      '</svg>',
      '<button @click="n=50">Move</button>',
      '</main></template>'
    ].join('\n')
  )
  const ui = await preview(dir, 800, 600)
  const { x, y } = ui.id('map')
  const color = (i, j) => ui.rgb[(y + j) * 800 + x + i]
  assert.equal(color(25, 4), 0x007799)
  assert.equal(color(69, 24), 0xfabc00)
  assert.equal(color(45, 69), 0xffffff)
  ui.click('Move')
  assert.equal(color(25, 4), 0xffffff)
  assert.equal(color(69, 24), 0xffffff)
  assert.equal(color(119, 4), 0xfabc00)
  assert.equal(color(55, 4), 0x007799)
  assert.equal(color(45, 69), 0x881133)
})
