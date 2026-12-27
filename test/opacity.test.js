import test from 'node:test'
import fs from 'node:fs/promises'
import path from 'node:path'
import { makeFilm } from './film.js'
import assert from 'node:assert/strict'
import { compile } from '../src/compiler/index.js'
import { scratch, preview } from './support.js'

async function paint(t, body, css, script = '') {
  const ui = await preview(
    await scratch(
      t,
      `<script setup>${script}</script>
    <template><main>${body}</main></template>
    <style>main{padding:0;gap:0}${css}</style>`
    ),
    400,
    260
  )
  const at = (x, y) => ui.rgb[y * 400 + x]
  return { ...ui, at }
}
test('opacity blends the final group once, with opaque children and transparent corners', async (t) => {
  const ui = await paint(
    t,
    `<div><section/></div>`,
    `
    div{opacity:0.5;width:90px;height:80px;background:red;border-radius:20px}
    section{background:blue;width:40px;height:40px;margin-left:12px;margin-top:12px}`
  )
  assert.equal(ui.at(0, 0), 0xffffff)
  assert.equal(ui.at(25, 25), 0x7f7fff)
  assert.equal(ui.at(60, 12), 0xff7f7f)
  assert.equal(ui.at(90, 30), 0xffffff)
})
test('opacity groups nest, including transparent backgrounds, sibling order and negative offsets', async (t) => {
  const ui = await paint(
    t,
    `<div><section/><p/><article><b/></article></div>`,
    `
    div{position:relative;opacity:0.5;width:200px;height:115px;margin-left:20px}
    section,p,article{position:absolute;width:100px;height:72px;top:10px}
    section{background:red;z-index:2;left:-10px}
    p{background:blue;left:40px}
    article{opacity:0.5;left:142px;overflow:hidden}
    b{width:128px;height:50px;background:lime}
    `
  )
  assert.equal(ui.at(14, 32), 0xff7f7f)
  assert.equal(ui.at(84, 32), 0xff7f7f)
  assert.equal(ui.at(133, 32), 0x7f7fff)
  assert.equal(ui.at(180, 32), 0xbfffbf)
  assert.equal(ui.at(264, 32), 0xffffff)
})
test('transforms, color filters and opacity produce the same color on a rotated solid child', async (t) => {
  const ui = await paint(
    t,
    '<div><section/></div>',
    `
    div{width:80px;height:40px;margin:40px;transform:rotate(90deg);background:red;filter:invert(100%);opacity:50%}
    section{background:blue;width:80px;height:20px}`
  )
  assert.equal(ui.at(50, 60), 0xffffff)
  assert.equal(ui.at(65, 60), 0x7fffff)
  assert.equal(ui.at(95, 60), 0xffff7f)
})
test('an opacity keyframe alone creates a group and releases it on the next opaque frame', async (t) => {
  const ui = await paint(
    t,
    '<div><section/></div><footer/>',
    `
    div{height:40px;background:red;animation:fade 1s linear both}
    @keyframes fade{from{opacity:0}to{opacity:1}}
    section{background:blue;height:40px}
    footer{background:lime;height:40px}`
  )
  assert.equal(ui.at(6, 5), 0xffffff)
  ui.app.advance(500)
  assert.equal(ui.at(6, 5), 0x8080ff)
  assert.equal(ui.at(6, 60), 0x00ff00)
  ui.app.advance(500)
  assert.equal(ui.at(6, 5), 0x0000ff)
  assert.equal(ui.fault(), '')
})
test('opaque applications keep compositing out of the generated program', async (t) => {
  const dir = await scratch(t, '<template><main><button>Plain</button></main></template>')
  assert.match(compile(dir).body, /#define USE_COMPOSITE 0/)
})

test('opacity applies after opaque video pixels, including repeated rows and cropped edges', async (t) => {
  const dir = await scratch(t)
  await makeFilm(dir)
  await fs.writeFile(
    path.join(dir, 'App.vue'),
    `<template>
    <main>
      <section>
        <div><video width="320" height="180" autoplay muted src="./clip.mp4" /></div>
      </section>
    </main>
  </template><style>
    main{padding:0}
    section{margin:8px;width:191px;height:91px;overflow:hidden}
    div{opacity:0.5;background:lime;width:320px;height:180px}
  </style>`
  )
  const ui = await preview(dir, 360, 240)
  for (const blue of [false, true]) {
    if (blue) ui.app.advance(1200)
    const rgb = ui.rgb[26 * 360 + 40]
    assert.equal((rgb >> 8) & 255, 127)
    assert.ok(blue ? (rgb & 255) > 230 && rgb >> 16 === 127 : (rgb & 255) === 127 && rgb >> 16 > 230)
    assert.equal(ui.rgb[98 * 360 + 198], rgb)
    assert.equal(ui.rgb[99 * 360 + 198], 0xffffff)
    assert.equal(ui.rgb[98 * 360 + 199], 0xffffff)
  }
})

test('invisible groups still receive input and the opacity transition reaches its end value', async (t) => {
  const ui = await paint(
    t,
    `<div :class="{reveal:live}"><button id="hot" @click="live=!live">Flip</button></div>`,
    `
    div{opacity:0;transition:opacity 200ms linear;background:blue;width:100px;height:40px}
    div.reveal{opacity:1}
    button{width:100px;height:40px;border:0;background:red;outline-width:0}`,
    'const live=ref(false)'
  )
  assert.equal(ui.at(4, 4), 0xffffff)
  ui.tap('hot')
  ui.app.advance(100)
  assert.ok([0xff7f7f, 0xff8080].includes(ui.at(4, 4)))
  ui.app.advance(100)
  assert.equal(ui.at(4, 4), 0xff0000)
})

test('an oversized stack reports the surface limit before writing outside its backing area', async (t) => {
  const n = 3
  const dir = await scratch(
    t,
    `<template><main>${'<div>'.repeat(n)}<p>Limit</p>${'</div>'.repeat(n)}</main></template>
  <style>div{opacity:.99;width:600px;height:420px}</style>`
  )
  const ui = await preview(dir, 640, 480)
  assert.match(ui.fault(), /nested CSS surface/)
  assert.ok(ui.rgb.includes(0x991b1b))
})
