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
