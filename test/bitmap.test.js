import fs from 'node:fs/promises'
import path from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from '../src/build.js'
import { ffmpeg } from './film.js'
import { preview, scratch, example } from './support.js'

function chart(bits, top) {
  const count = bits / 8,
    stride = (3 * count + 3) & ~3
  const b = Buffer.alloc(54 + stride * 2)
  b.write('BM')
  b.writeUInt32LE(b.length, 2)
  b.writeUInt32LE(54, 10)
  b.writeUInt32LE(40, 14)
  b.writeUInt32LE(3, 18)
  b.writeInt32LE(top ? -2 : 2, 22)
  b.writeUInt16LE(1, 26)
  b.writeUInt16LE(bits, 28)
  for (const [i, color] of [0xff2233, 0x33ff11, 0x2233ff, 0xffff00, 0x00ffff, 0xff00ff].entries()) {
    const row = i < 3 === top ? 0 : 1
    b.writeUIntLE(color, 54 + stride * row + (i % 3) * count, 3)
  }
  return b
}
const source = (names) => `<script setup>
  const path=ref('\\\\EFI\\\\BOTTOM.BMP')
  const pic=ref(null)
  const message=ref('')
  const loads=ref(0)
  const visible=ref(true)
</script>
<template>
  <main>
    ${names.map((n) => `<link rel="attachment" href="./${n}.bmp"/>`).join('')}
    <img id="photo" v-if="visible" ref="pic" :file="path" src="./sky.png" @load="loads++;message='Ready'" @error="message=$event.error" width="60" height="40"/>
    <p>{{message}} / {{loads}} / {{pic.naturalWidth}} x {{pic.naturalHeight}} / {{pic.complete}}</p>
    ${names.map((n) => `<button @click="path='\\\\EFI\\\\${n.toUpperCase()}.BMP'">${n}</button>`).join('')}
    <button @click="path='\\\\EFI\\\\NONE.BMP'">Missing</button>
    <button @click="path=''">Default</button>
    <button @click="visible=!visible">Toggle</button>
  </main>
</template>`
test('dynamic BMP reads padded rows in both orientations, emits one event per change and releases on removal', async (t) => {
  const dir = await scratch(t, source(['bottom', 'top']))
  await fs.copyFile(path.join(example('cinema'), 'dawn.png'), path.join(dir, 'sky.png'))
  for (const [name, bits, top] of [
    ['bottom', 24, false],
    ['top', 32, true]
  ])
    await fs.writeFile(path.join(dir, name + '.bmp'), chart(bits, top))
  const result = await build(dir)
  assert.equal(result.assets.length, 2)
  const ui = await preview(dir, 800, 600)
  for (const [i, name] of ['bottom', 'top', 'bottom'].entries()) {
    ui.click(name)
    assert.ok(ui.find(`Ready / ${i + 1} / 3 x 2 / true`), ui.texts().join(' '))
    const { x, y } = ui.id('photo')
    for (const [k, c] of [0xff2233, 0x33ff11, 0x2233ff, 0xffff00, 0x00ffff, 0xff00ff].entries()) {
      assert.equal(ui.rgb[(y + 10 + Math.floor(k / 3) * 20) * 800 + x + 10 + (k % 3) * 20] & 0xffffff, c)
    }
  }
  ui.click('Missing')
  assert.ok(ui.find('Image file missing / 3 / 0 x 0 / false'), ui.texts().join(' '))
  ui.click('Default')
  assert.match(ui.texts().join(' '), /Ready \/ 4 \/ [1-9]\d* x [1-9]\d* \/ true/)
  ui.click('Toggle')
  ui.click('Toggle')
  assert.match(ui.texts().join(' '), /Ready \/ 5/)
})
test('invalid headers, dimensions, compression and truncation cannot prevent opening the next file', async (t) => {
  const names = ['bottom']
  const dir = await scratch(t)
  await fs.copyFile(path.join(example('cinema'), 'dawn.png'), path.join(dir, 'sky.png'))
  await fs.writeFile(path.join(dir, 'bottom.bmp'), chart(24, false))
  for (const i of [0, 10, 14, 18, 22, 26, 28, 30, 54]) {
    const b = chart(24, false)
    const name = 'bad' + i
    names.push(name)
    b.writeUInt32LE(0x80000000, i)
    await fs.writeFile(path.join(dir, name + '.bmp'), i === 54 ? b.subarray(0, 55) : b)
  }
  await fs.writeFile(path.join(dir, 'App.vue'), source(names))
  const ui = await preview(dir)
  for (const n of names.slice(1)) {
    ui.click(n)
    assert.match(ui.texts().join(' '), /BMP.* \/ 1 \/ 0 x 0 \/ false/, n)
  }
  ui.click('bottom')
  assert.ok(ui.find('Ready / 2 / 3 x 2 / true'))
})
test('static image refs work without any storage driver', async (t) => {
  const dir = await scratch(
    t,
    `<script setup>const img=ref(null)
  const size=ref(0)</script>
  <template><main><img src="./a.png" ref="img" @load="size=img.naturalWidth"/><p>{{size}}</p></main></template>`
  )
  await fs.copyFile(path.join(example('cinema'), 'dawn.png'), path.join(dir, 'a.png'))
  const ui = await preview(dir)
  assert.ok(Number(ui.texts().at(-1)) > 0)
})

test('image handles and load events work after inline SVG and animated GIF lowering', async (t) => {
  const dir = await scratch(
    t,
    `<script setup>
  const gif=ref(null)
  const logo=ref(null)
  const n=ref(0)
  function draw(c){
    c.drawImage(logo.value,1,1)
    c.drawImage(gif.value,15,2)
  }
  </script>
  <template><main>
    <img ref="logo" src="./logo.svg" @load="n++"/>
    <img ref="gif" src="./clip.gif" @load="n++"/>
    <canvas id="pad" width="72" height="32" @draw="draw"/>
    <p>{{n}} {{logo.naturalWidth}} {{gif.naturalHeight}} {{gif.complete}}</p>
  </main></template>`
  )
  await fs.writeFile(
    path.join(dir, 'logo.svg'),
    '<svg width="12" height="12"><circle cx="6" cy="6" r="5" fill="#0055bb"/></svg>'
  )
  await ffmpeg(dir, ['-f', 'lavfi', '-i', 'color=red:s=32x24:r=12:d=1', '-threads', '1', 'clip.gif'])
  const ui = await preview(dir, 800, 600)
  const { x, y } = ui.id('pad')
  assert.ok(ui.find('2 12 24 true'), ui.texts().join(' '))
  assert.equal(ui.rgb[(y + 7) * 800 + x + 7], 0x0055bb)
  assert.ok(ui.rgb[(y + 10) * 800 + x + 25] >> 16 > 180)
})
