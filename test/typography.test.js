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
    [face.replace('mark.otf', 'https://example.org/font.ttf'), /local/],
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
