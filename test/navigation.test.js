import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { PNG } from 'pngjs'
import { compile } from '../src/compiler/index.js'
import { scratch, preview } from './support.js'

test('named targets select compiled documents in either order and remount a view only after leaving it', async (t) => {
  const dir = await scratch(
    t,
    `<script setup>
  const last=ref('')
  const clicks=ref(0)
  const loaded=ref('')
  </script>
  <template><main @click="clicks++">
    <base href="./views/"/>
    <a autofocus id="start" target="help" href="Counter.vue" @click="last=$event.target.value">Counter</a>
    <a target="help" href="./Counter.vue">Again</a>
    <a target="help" href="about.html" @click.prevent="last='cancelled'">Cancel</a>
    <iframe name="help" id="box" src="about.html" width="300" @load="loaded=$event.target.value"/>
    <p>{{ loaded }}</p>
    <a id="back" target="help" href="./about.html">About</a>
    <p>{{ last }} / {{ clicks }}</p>
  </main></template>`
  )
  await fs.mkdir(path.join(dir, 'views'))
  await fs.writeFile(
    path.join(dir, 'views', 'Counter.vue'),
    `<script setup>
     const count=ref(0)
     onMounted(()=>{count.value+=10})
   </script><template><button @click="count++">Tap {{ count }}</button></template>`
  )
  await fs.writeFile(
    path.join(dir, 'views', 'about.html'),
    '<html><head><title>Welcome</title></head><body><p>{{ uefi.document.title }}</p></body></html>'
  )
  const ui = await preview(dir, 640, 360)
  assert.ok(ui.find('Welcome') && !ui.find('Tap 10') && ui.find('about.html'))
  assert.ok(ui.id('start').focused)
  ui.app.key(13)
  assert.ok(ui.find('Counter.vue / 1') && !ui.find('Welcome'), JSON.stringify(ui.texts()))
  ui.click('Tap 10')
  assert.ok(ui.find('Tap 11') && ui.find('Counter.vue / 1'))
  ui.click('Again')
  ui.click('Cancel')
  assert.ok(ui.find('Tap 11') && ui.find('cancelled / 3'))
  ui.tap('back')
  assert.ok(ui.find('./about.html'))
  assert.ok(ui.find('Welcome') && ui.id('back').focused && !ui.find('Tap 11'))
  ui.click('Counter')
  assert.ok(ui.find('Tap 10'))
  assert.equal(compile(dir).files.length, 3)
})

test('links and image maps have an instance-local destination and accept a blank initial frame', async (t) => {
  const dir = await scratch(
    t,
    `<script setup>import Panel from './Panel.vue'</script>
  <template><main><Panel/><Panel/></main></template>`
  )
  await fs.writeFile(
    path.join(dir, 'Panel.vue'),
    `<template><section>
    <img width="80" src="green.png" usemap="#image" />
    <map name="image"><area shape="default" target="desk" href="note.txt"/></map>
    <a target="desk" href="green.png">Tile</a>
    <iframe name="desk" width="120" height="32" />
  </section></template>`
  )
  const tile = new PNG({ width: 8, height: 4 })
  for (let i = 0; i < tile.data.length; i += 4) tile.data.writeUInt32BE(0x11995eff, i)
  await fs.writeFile(path.join(dir, 'green.png'), PNG.sync.write(tile))
  await fs.writeFile(path.join(dir, 'note.txt'), '<draft>')
  const ui = await preview(dir, 420, 360)
  assert.deepEqual(ui.texts(), ['Tile', 'Tile'])
  const img = ui.nodes().find((n) => n.w === 80 && n.h === 40)
  ui.app.pointer(img.x + 8, img.y + 8, 1)
  assert.deepEqual(ui.texts(), ['Tile', '<draft>', 'Tile'])
  ui.click('Tile')
  const last = ui.nodes().at(-1)
  assert.deepEqual([last.w, last.h], [8, 4])
  assert.equal(ui.rgb[last.y * 420 + last.x], 0x11995e)
  assert.ok(ui.find('<draft>'))
})

test('linked text areas set the native string capacity and navigation resets only the frame scroll', async (t) => {
  const dir = await scratch(
    t,
    `<template><main><a href="editor.vue" target="page">Edit</a>
  <a href="./note.txt" target="page">Notes</a>
  <iframe src="./note.txt" name="page" id="page" height="76" width="290"/>
  </main></template><style>iframe { overflow: auto; } pre {height:400px;}</style>`
  )
  await fs.writeFile(path.join(dir, 'note.txt'), 'Notes\n'.repeat(30))
  await fs.writeFile(
    path.join(dir, 'editor.vue'),
    `<script setup>const value=ref('')</script>
  <template><section><textarea id="draft" maxlength="800" v-model="value" /><p>{{ value.length }} letters</p>
  <div style="height:450px"></div></section></template>`
  )
  const ui = await preview(dir, 600, 450)
  const place = ui.id('page')
  const pos = () => ui.nodes().at(place.index + 1).y
  const top = pos()
  ui.app.pointer(place.x + 10, place.y + 10, 0, -1)
  assert.ok(pos() < top)
  ui.click('Edit')
  assert.equal(pos(), top)
  ui.tap('draft')
  ui.type('a')
  ui.type('b'.repeat(294))
  assert.ok(ui.find('295 letters'))
  ui.click('Notes')
  assert.equal(pos(), top)
})

test('ambiguous, remote and unsupported destinations fail before native compilation', async (t) => {
  const dir = await scratch(t)
  await fs.writeFile(path.join(dir, 'saved.txt'), 'Ready')
  await fs.writeFile(path.join(dir, 'file.bin'), 'Ready')
  const link = '<a href="saved.txt" target="p">View</a>'
  const frame = '<iframe name="p"/>'
  for (const [html, re] of [
    [link, /iframe name="p"/],
    [link + frame + frame, /single iframe/],
    [link + '<iframe v-for="i in 2" name="p"/>', /outside v-for/],
    ['<a href="#page" target="p"/>', /omit target/],
    ['<a href="https://example.com" target="p"/>', /local/],
    ['<a href="file.bin" target="p"/>' + frame, /image, video/],
    ['<a href="saved.txt" target="_blank"/>', /name of a local iframe/],
    ['<a href="saved.txt" target="p" direct/>' + frame, /audio or video/],
    ['<a href="App.vue" target="p"/>' + frame, /Circular/],
    ['<a href="saved.txt"/>', /target=/],
    ['<a :target="name" href="saved.txt"/>', /literal target/],
    ['<iframe src="saved.txt"><button/></iframe>', /local source file/],
    ['<a target="p"/>', /local project file/]
  ]) {
    await fs.writeFile(path.join(dir, 'App.vue'), '<template><main>' + html + '</main></template>')
    assert.throws(() => compile(dir), re, html)
  }
})

test('frame load fires once per mounted document, including a new activation after v-if', async (t) => {
  const dir = await scratch(
    t,
    `<script setup>
  const show=ref(true)
  const loads=ref(0)
  const first=ref(0)
  const last=ref('')
  </script><template><main>
  <a href="./one.txt" target="note">One</a>
  <a href="./two.txt" target="note">Two</a>
  <button @click="show=!show">Toggle</button>
  <iframe v-if="show" name="note" @load="loads++; last=$event.target.name+$event.target.value" @load.once="first++"/>
  <p>{{loads}} | {{first}} | {{last}}</p></main></template>`
  )
  await fs.writeFile(path.join(dir, 'one.txt'), 'First')
  await fs.writeFile(path.join(dir, 'two.txt'), 'Second')
  const ui = await preview(dir, 640, 420)
  assert.ok(ui.find('0 | 0 |'))
  ui.click('One')
  ui.app.refresh()
  ui.click('One')
  assert.ok(ui.find('1 | 1 | note./one.txt'))
  ui.click('Two')
  assert.ok(ui.find('Second') && ui.find('2 | 1 | note./two.txt'))
  ui.click('Toggle')
  assert.ok(!ui.find('Second'))
  ui.click('Toggle')
  assert.ok(ui.find('Second') && ui.find('3 | 2 | note./two.txt'), JSON.stringify(ui.texts()))
})

test('anchors and explicit labels cannot escape into a different document with a matching ID', async (t) => {
  const dir = await scratch(
    t,
    `<script setup>const opened=ref(false)</script>
  <template><main>
  <input id="mark" type="checkbox"/>
  <iframe src="inner.html" @load="opened=true"/>
  <label for="mark">Outer</label>
  <p v-if="opened">Ready</p></main></template>`
  )
  await fs.writeFile(
    path.join(dir, 'inner.html'),
    `<section><label for="mark">Inner</label>
    <a href="#mark">Target</a><input type="checkbox" id="mark" /></section>`
  )
  const ui = await preview(dir, 480, 300)
  assert.ok(ui.find('Ready'))
  ui.click('Inner')
  assert.ok(!ui.id('mark').checked)
  ui.click('Target')
  assert.ok(!ui.id('mark').focused)
  ui.app.key(32)
  assert.ok(!ui.id('mark').checked)
  ui.click('Outer')
  assert.ok(ui.id('mark').checked)
})
