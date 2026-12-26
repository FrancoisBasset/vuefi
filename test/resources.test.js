import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { PNG } from 'pngjs'
import { compile } from '../src/compiler/index.js'
import { scratch, preview } from './support.js'

async function tile(dir, name, color) {
  const image = new PNG({ width: 100, height: 50 })
  for (let i = 0; i < image.data.length; i += 4) image.data.writeUInt32BE(color * 256 + 255, i)
  await fs.writeFile(path.join(dir, name), PNG.sync.write(image))
}
test('local head metadata, JSON, base, linked CSS, document frame and object parameters', async (t) => {
  const dir = await scratch(
    t,
    `<template>
  <html lang="fr"><head>
   <title>Orbit</title><meta charset="UTF-8"/><meta name="author" content="Helena"/>
   <base href="./assets/" /><link rel="stylesheet" href="theme.css"/>
   <script type="application/json" id="app">{"rev":4,"display":{"name":"Vega"}}</script>
   <style>body{gap:4px}</style>
  </head><body>
  <p>{{ uefi.document.title }} / {{ uefi.document.lang }} / {{ uefi.document.meta.author }}</p>
  <div>{{ uefi.document.data.app.display.name }} {{ uefi.document.data.app.rev }}</div>
  <iframe src="help.html" width="300"/>
  <object data="Count.vue"><param name="name" value="Clicks"/></object>
  <embed src="notes.txt" type="text/plain"/>
  <noscript>Offline</noscript>
  </body></html></template>`
  )
  const base = path.join(dir, 'assets')
  await fs.mkdir(base)
  await fs.writeFile(path.join(base, 'theme.css'), 'html { background: #e8ebee }')
  await fs.writeFile(
    path.join(base, 'help.html'),
    '<!DOCTYPE html><html><head><title>Help</title></head><body><p>{{ uefi.document.title }}</p></body></html>'
  )
  await fs.writeFile(
    path.join(base, 'Count.vue'),
    `<script setup>
  const props=defineProps({name:String})
  const n=ref(0)
  </script><template><button @click="n++">{{ props.name }} {{ n }}</button></template>`
  )
  await fs.writeFile(path.join(base, 'notes.txt'), 'Line A\nLine B')
  const ui = await preview(dir)
  assert.deepEqual(ui.texts(), [
    'Orbit / fr / Helena',
    'Vega 4',
    'Help',
    'Clicks 0',
    'Line A\nLine B',
    'Offline'
  ])
  assert.equal(ui.rgb[0], 0xe8ebee)
  assert.equal(ui.find('Help').w, 300)
  ui.click('Clicks 0')
  assert.ok(ui.find('Clicks 1'))
  assert.equal(compile(dir).files.length, 5)
})
test('picture sources, srcset, switching image paths and a native object image', async (t) => {
  const dir = await scratch(
    t,
    `<script setup>const flip=ref(false)</script>
  <template><main><picture>
  <source type="image/png" media="(min-width: 700px)" srcset="blue.png"/>
  <img id="icon" src="red.png"/></picture>
  <img id="auto" srcset="red.png 500w, blue.png 700w"/>
  <img id="switch" @click="flip=!flip" :src="flip?'blue.png':'red.png'" />
  <object data="./red.png" type="image/png">red</object>
  </main></template>`
  )
  await tile(dir, 'blue.png', 0x0000ff)
  await tile(dir, 'red.png', 0xff0000)
  for (const w of [400, 800]) {
    const ui = await preview(dir, w, 500)
    const color = (id) => ui.rgb[(ui.id(id).y + 1) * w + ui.id(id).x + 1]
    assert.equal(color('icon'), w === 800 ? 0xff : 0xff0000)
    assert.equal(color('auto'), w === 800 ? 0xff : 0xff0000)
    assert.equal(color('switch'), 0xff0000)
    ui.tap('switch')
    assert.equal(color('switch'), 0xff)
    assert.equal(ui.rgb[ui.nodes().at(-1).y * w + 10], 0xff0000)
  }
})
test('scaled image maps have shape-aware hit testing and first-match order', async (t) => {
  const dir = await scratch(
    t,
    `<script setup>const selected=ref('none')</script>
  <template><main>
  <img width="300" src="./map.png" usemap="#map"/>
  <map name="map"><area shape="rect" coords="0,0,20,20" @click="selected='rect'"/>
  <area shape="circle" coords="45,25,15" @click="selected='circle'"/>
  <area shape="poly" coords="75,5,95,5,95,45" @click="selected='poly'"/>
  <area shape="default" @click="selected='rest'"/></map>
  <p>{{selected}}</p>
  </main></template>`
  )
  await tile(dir, 'map.png', 0x2266aa)
  const ui = await preview(dir)
  for (const [x, y, name] of [
    [5, 5, 'rect'],
    [45, 25, 'circle'],
    [32, 12, 'rest'],
    [93, 9, 'poly'],
    [76, 38, 'rest']
  ]) {
    ui.app.pointer(8 + 3 * x, 8 + 3 * y, 1)
    assert.ok(ui.find(name), JSON.stringify(ui.nodes()))
  }
})
test('JPEG, BMP and WebP are decoded by the host and packaged as RGBA', async (t) => {
  const dir = await scratch(
    t,
    `<template><main>
    <img src="./a.jpg"/><img src="./a.jpeg"/><img src="./a.bmp"/><img src="./a.webp"/>
    </main></template>`
  )
  await tile(dir, 'orig.png', 0xff0000)
  for (const ext of ['jpg', 'jpeg', 'bmp', 'webp'])
    execFileSync(
      process.env.VUEFI_FFMPEG || 'ffmpeg',
      ['-v', 'error', '-i', 'orig.png', '-threads', '1', 'a.' + ext],
      { cwd: dir, stdio: ['ignore', 'pipe', 'pipe'] }
    )
  const ui = await preview(dir, 400, 400)
  for (const n of ui.nodes().slice(1)) {
    assert.equal(n.w, 100)
    assert.equal(n.h, 50)
    assert.ok(ui.rgb[n.y * 400 + n.x] >> 16 > 245)
  }
})
test('selectedcontent tracks native selection, resource paths and unsupported scripts are diagnosed', async (t) => {
  const dir = await scratch(
    t,
    `<template><select id="port">
  <button><selectedcontent /></button><option>A</option><option>B</option>
  </select></template>`
  )
  const ui = await preview(dir)
  assert.equal(ui.id('port').text, 'A')
  ui.app.key(65537)
  assert.equal(ui.id('port').text, 'B')
  for (const [html, re] of [
    ['<main><script>external()</script></main>', /script setup/],
    ['<iframe src="https://example.com"/>', /local/],
    ['<html><head><base href="../"/></head><body/></html>', /inside the project/],
    ['<main><map name="z"><area shape="default"/></map></main>', /usemap/],
    ['<main><link rel="stylesheet" href="/tmp/theme.css"/></main>', /local/],
    ['<img usemap="#missing" src="x.png"/>', /Cannot load/]
  ]) {
    await fs.writeFile(path.join(dir, 'App.vue'), '<template>' + html + '</template>')
    assert.throws(() => compile(dir), re)
  }
})
