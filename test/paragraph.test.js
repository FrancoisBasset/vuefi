import fs from 'node:fs/promises'
import test from 'node:test'
import assert from 'node:assert/strict'
import { scratch, preview } from './support.js'

test('mixed text fills the remainder of a line, including backgrounds, links and punctuation', async (t) => {
  const dir = await scratch(t, await fs.readFile(new URL('./fixtures/letter.vue', import.meta.url), 'utf8'))
  const ui = await preview(dir, 430, 500)
  const { x, y, w, h } = ui.id('ridge')
  const color = (x, y) => ui.rgb[y * 430 + x]
  assert.equal(h, 48)
  assert.equal(ui.id('entry').h, 72)
  assert.equal(color(x + 3, y + 1), 0xffffff)
  assert.equal(color(x + 3, y + 25), 0xffdf80)
  assert.equal(color(x + w - 4, y + 1), 0xffdf80)
  assert.equal(color(x + w - 4, y + 25), 0xffffff)
  const a = ui.id('notes')
  assert.equal(a.h, 48)
  const click = (x, y, want) => {
    ui.app.pointer(x, y, 1)
    ui.app.pointer(x, y, 0)
    assert.ok(ui.find('Notes ' + want), ui.texts())
  }
  click(a.x + 5, a.y + 8, 0)
  click(a.x + 5, a.y + 36, 1)
  click(a.x + a.w - 4, a.y + 36, 1)
  click(a.x + a.w - 4, a.y + 8, 2)
  assert.ok(ui.id('notes').focused)
  ui.app.key(9)
  assert.ok(ui.id('mode').focused)
  ui.app.key(13)
  assert.equal(ui.id('notes').h, 24)
  assert.equal(ui.id('entry').h, 48)
  assert.ok(ui.find(', then continue.').x <= ui.id('notes').x)
  ui.app.key(13)
  assert.equal(ui.id('entry').h, 72)
  assert.ok(ui.find('Notes 2'))
})

test('words span formatting boundaries, optional breaks and inline blocks stay distinct', async (t) => {
  const ui = await preview(
    await scratch(
      t,
      `<template>
    <main>
      <p>0123 <strong id="first">ab</strong><em id="last">cd</em>.</p>
      <p>0123 <strong id="hint">ab</strong><wbr/><em id="second">cd</em>.</p>
      <p>0123 <b id="nowrap" style="display:inline-block">ab cd</b></p>
      <p>0123 <b id="flexible">ab cd</b></p>
      <p id="letters"><span>0123456789012345678901234567</span></p>
      <p id="cross">0123 <i>ab&nbsp;cd</i></p>
      <p id="double"><b>Two</b><br/><br/><small>Newlines</small></p>
    </main></template>
    <style>main{padding:0}p{font-size:20px;font-family:monospace;width:128px;line-height:24px}</style>`
    ),
    400,
    500
  )
  const { id } = ui
  assert.equal(id('first').x, 0)
  assert.equal(id('first').y, id('last').y)
  assert.equal(id('hint').x, 80)
  assert.equal(id('hint').y + 24, id('second').y)
  assert.equal(id('nowrap').h, 24)
  assert.equal(id('nowrap').x, 0)
  assert.equal(id('flexible').h, 48)
  assert.equal(id('letters').h, 96)
  assert.equal(ui.find('ab\u00a0cd').x, 0)
  assert.equal(id('double').h, 72)
})

test('nested runs retain line alignment and clipping in scroll boxes after repeated changes', async (t) => {
  const ui = await preview(
    await scratch(
      t,
      `<script setup>
    const short=ref(false)
    const word=ref('test   word')
    </script><template>
    <main>
      <section id="box">
        <p id="flow" :class="{short}">
          <mark id="ink">One <em>{{word}}</em> <span>and <strong>two</strong></span></mark>
        </p>
      </section>
      <button id="mode" @click="short=!short">Swap</button>
    </main></template><style>
      main{padding:0}
      section{width:260px;height:40px;overflow:auto}
      p{text-align:right;font-size:20px;font-family:monospace;width:160px;line-height:24px}
      .short{width:240px}
    </style>`
    ),
    380,
    260
  )
  assert.ok(ui.find('test word'))
  const original = ui.id('flow')
  assert.equal(original.h, 72)
  assert.equal(ui.id('ink').w, 128)
  assert.equal(ui.id('ink').x, 32)
  assert.equal(ui.find('two').x, 112)
  assert.equal(ui.rgb[42 * 380 + 90] === 0xffff00, false)
  for (let i = 0; i < 60; i++) {
    ui.app.key(13)
    assert.equal(ui.id('flow').h, i % 2 ? 72 : 48)
    assert.equal(ui.find('two').x, i % 2 ? 112 : 192)
  }
  ui.app.pointer(80, 20, 0, -1)
  assert.ok(ui.find('two').y < 40)
  assert.equal(ui.fault(), '')
})

test('fragment bounds stop a pathological line count before painting beyond the arena', async (t) => {
  const dir = await scratch(
    t,
    `<template><main><p>
    <strong v-for="i in 85" :key="i">abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ</strong>
    </p></main></template><style>p{width:1px}</style>`
  )
  assert.match((await preview(dir, 400, 300)).fault(), /4096 inline text fragments/)
})
