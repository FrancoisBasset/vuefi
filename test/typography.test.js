import test from 'node:test'
import fs from 'node:fs/promises'
import path from 'node:path'
import assert from 'node:assert/strict'
import { makeTypeface, makeTypeProject } from './typeface.js'
import { preview, scratch } from './support.js'
import { compile } from '../src/compiler/index.js'

test('OpenType CFF, local family inheritance, Latin Extended, Greek, Cyrillic and Vietnamese', async (t) => {
  const dir = await scratch(t)
  await makeTypeProject(dir)
  const result = compile(dir, { check: true })
  assert.ok(result.files.includes(path.join(dir, 'board.otf')))
  const ui = await preview(dir, 900, 450)
  assert.ok(ui.find('Grüße · Łódź · Αθήνα · Київ · Hà Nội'))
  assert.equal(ui.id('mark').w, 64)
  assert.ok(ui.rgb.filter((p) => p === 0x95f5bb).length > 600)
  ui.click('Change')
  assert.equal(ui.id('mark').w, 96)
  assert.ok(ui.rgb.includes(0xff9456))
  await fs.writeFile(path.join(dir, 'board.otf'), makeTypeface(1000))
  const fresh = await preview(dir)
  assert.equal(fresh.id('mark').w, 80, 'updated family is never served from a stale atlas')
})
test('unreadable, remote, duplicated and missing fonts produce a located error', async (t) => {
  const dir = await scratch(t)
  await fs.writeFile(path.join(dir, 'mark.otf'), makeTypeface())
  await fs.writeFile(path.join(dir, 'broken.ttf'), 'not a font')
  const face = `@font-face{font-family:Board;src:url(mark.otf)}`
  for (const [rules, error] of [
    [face + face, /once/],
    [face.replace('mark.otf', 'broken.ttf'), /decode/],
    [face.replace('mark.otf', 'https://example.org/font.ttf'), /vuefi asset/],
    [face.replace('mark.otf', 'unknown.ttf'), /Cannot load/],
    ['p{font-family:Unknown}', /font-family/]
  ]) {
    await fs.writeFile(path.join(dir, 'App.vue'), `<template><p>A</p></template><style>${rules}</style>`)
    assert.throws(
      () => compile(dir),
      (e) => e.message.includes('App.vue:1') && error.test(e.message)
    )
  }
})

test('auto direction isolates labels, keeps digits readable and leaves the logical value unchanged', async (t) => {
  const dir = await scratch(t)
  await fs.writeFile(path.join(dir, 'board.otf'), makeTypeface())
  await fs.writeFile(
    path.join(dir, 'App.vue'),
    `<script setup>const alt=ref(false)</script>
  <template><main>
    <p id="mixed" dir="auto">{{alt?'12 בדו':'בדו 12'}}</p>
    <p><bdo id="expected" dir="ltr">{{alt?'ודב 12':'12 ודב'}}</bdo></p>
    <p dir="rtl" id="numbers">12 K2</p>
    <p id="plain">12 K2</p>
    <p><bdi id="isolated">בדו 12</bdi></p>
    <p id="force" dir="ltr"><bdo dir="rtl">AB12</bdo></p>
    <p id="reference">21BA</p>
    <p id="nested" dir="auto"><bdi>בד</bdi> North</p>
    <p id="embedded" dir="ltr"><bdi>בד</bdi> North</p>
    <button @click="alt=!alt">Change</button>
    </main></template><style>
      @font-face { font-family: "Board"; src: url('./board.otf'); }
      main{font-family:Board;font-size:22px}
    </style>`
  )
  const ui = await preview(dir, 360, 600)
  const pixels = (name) => {
    const { x, y, h } = ui.id(name)
    return ui.rgb.slice(y * 360 + x, (y + h) * 360 + x)
  }
  assert.equal(ui.id('mixed').text, 'בדו 12')
  assert.deepEqual(pixels('mixed'), pixels('expected'))
  assert.deepEqual(pixels('numbers'), pixels('plain'))
  assert.deepEqual(pixels('isolated'), pixels('expected'))
  assert.deepEqual(pixels('force'), pixels('reference'))
  assert.deepEqual(pixels('nested'), pixels('embedded'))
  const original = pixels('mixed')
  ui.app.key(13)
  assert.equal(ui.id('mixed').text, '12 בדו')
  assert.deepEqual(pixels('mixed'), pixels('expected'))
  assert.notDeepEqual(pixels('mixed'), original)
})
