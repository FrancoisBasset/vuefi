import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import http from 'node:http'
import { PNG } from 'pngjs'
import { example } from './support.js'
import { listen, boot, press } from './net-fixture.js'
import { demoServer } from '../src/dev/demo.js'
import { pollRequests, closeRequests } from '../src/dev/network.js'
import { setTimeout as delay } from 'node:timers/promises'

test(
  'OVMF + preview · reactive gallery shares thumbnails and opens a new full image',
  { timeout: 110000 },
  async (t) => {
    const log = []
    const demo = await demoServer(0, (line) => log.push(line))
    t.after(() => demo.close())
    const source = (await fs.readFile(path.join(example('remote-gallery'), 'App.vue'), 'utf8'))
      .replaceAll(':8181', ':' + demo.port)
      .replace('<script setup>', "<script setup>\nconst featured = ref('')")
      .replace('<img :src="selected"', '<img :src="selected" @load="featured=title"')
      .replace(
        '</article>',
        `
  <div v-if="loaded===3 && featured==='Lagoon'" style="width:28px;height:7px;background:#a4f5c2"/>
  <div v-if="loaded===3 && featured==='Lunar'" style="width:28px;height:7px;background:#a2e8ff"/>
  <div v-if="error" style="width:28px;height:7px;background:#decade"/>
 </article>`
      )
    const vm = await boot(t, source, 'remote-gallery', {}, 0x101e23)
    const ui = vm.ui
    ui.app.advance(20)
    const load = ui.id('load')
    ui.tap('load')
    for (let i = 0; i < 100 && !ui.find('3 of 3 previews received · Select an image'); i++) {
      ui.app.advance(20)
      pollRequests(ui.app)
      await delay(10)
    }
    assert.ok(ui.find('3 of 3 previews received · Select an image'), ui.texts())
    closeRequests(ui.app)
    const expected = ['GET /photos', 'GET /lagoon.png', 'GET /ember.png', 'GET /lunar.png'].sort()
    assert.deepEqual(log.splice(0).sort(), expected)
    await press(vm, load)
    const frame = await vm.until(
      (f) => f.rgb.includes(0xa4f5c2) || f.rgb.includes(0xdecade),
      'gallery thumbnails'
    )
    await vm.capture('gallery', frame)
    assert.ok(frame.rgb.includes(0xa4f5c2))
    assert.deepEqual(log.splice(0).sort(), expected)
    await press(vm, 'photo2')
    const next = await vm.until((f) => f.rgb.includes(0xa2e8ff) || f.rgb.includes(0xdecade), 'full image')
    assert.ok(!next.rgb.includes(0xdecade))
    // The full-size copy can reuse the pixels of the still-mounted thumbnail.
    assert.deepEqual(log, [])
  }
)

test('OVMF · 30 remote tiles render progressively and remount from cache', { timeout: 110000 }, async (t) => {
  // More distinct URLs than network source slots. Tile 30 repeats tile 1.
  const files = new Map()
  const color = (n) => 0x206090 + (n === 30 ? 1 : n) * 0x060301
  for (let n = 1; n <= 29; n++) {
    const png = new PNG({ width: 8, height: 8 })
    for (let i = 0; i < png.data.length; i += 4) png.data.writeUInt32BE(color(n) * 256 + 255, i)
    files.set('/' + n, PNG.sync.write(png))
  }
  const requests = []
  let finishLast
  const base = await listen(
    t,
    http.createServer((req, res) => {
      requests.push(req.url)
      const file = files.get(req.url)
      if (!file) return res.writeHead(404).end()
      res.writeHead(200, {
        'Content-Type': 'image/png',
        'Content-Length': file.length,
        'Cache-Control': 'max-age=300'
      })
      if (req.url === '/29' && !finishLast) finishLast = () => res.end(file)
      else res.end(file)
    })
  )
  const vm = await boot(
    t,
    `<script setup>
 const visible=ref(false)
 const loaded=ref(0)
 const failed=ref(false)
 </script>
 <template><main style="background:#101e29;padding:24px;color:white">
 <button id="toggle" @click="visible=!visible">Toggle</button>
 <section v-if="visible">
   <img v-for="n in 30" :key="n" :id="'tile'+n" :src="'${base}/'+(n===30 ? 1 : n)"
        width="40" height="40" @load="loaded++" @error="failed=true" />
 </section>
 <div v-if="failed" style="background:#decade"/>
 <div v-else-if="loaded===30" style="background:#a4f5c2"/>
 <div v-else-if="loaded===60" style="background:#a2e8ff"/>
 </main></template>
 <style>
 button{width:112px;background:white;color:black}
 section{display:grid;grid-template-columns:repeat(6,40px);grid-auto-rows:40px;gap:4px}
 div{width:28px;height:7px}
 </style>`,
    'remote-grid'
  )
  vm.ui.tap('toggle')
  const tiles = Array.from({ length: 30 }, (_, i) => vm.ui.id('tile' + (i + 1)))
  const verify = async (marker, name) => {
    const frame = await vm.until((f) => f.rgb.includes(marker) || f.rgb.includes(0xdecade), name)
    await vm.capture(name, frame)
    assert.ok(!frame.rgb.includes(0xdecade), 'unexpected image error')
    for (const [i, { x, y }] of tiles.entries())
      assert.equal(frame.rgb[(y + 20) * frame.w + x + 20], color(i + 1), 'tile ' + (i + 1))
    assert.deepEqual([...requests].sort(), [...files.keys()].sort())
  }
  await press(vm, 'toggle')
  // Keep the final response pending until earlier tiles reach the screen.
  const partial = await vm.until((f) => finishLast && f.rgb.includes(color(1)), 'partial grid')
  assert.ok(!partial.rgb.includes(color(29)))
  finishLast()
  await verify(0xa4f5c2, 'remote-grid-loaded')
  await press(vm, 'toggle')
  await vm.until((f) => !f.rgb.includes(color(1)), 'removed grid')
  await press(vm, 'toggle')
  await verify(0xa2e8ff, 'remote-grid-remounted')
})

test('OVMF · an animated GIF over three validated HTTP ranges', { timeout: 100000 }, async (t) => {
  const gif = await fs.readFile(path.join(example('viewer'), 'aurora.gif'))
  const sent = []
  const base = await listen(
    t,
    http.createServer((req, res) => {
      const [, a, b] = /^bytes=(\d+)-(\d+)$/.exec(req.headers.range)
      const start = Number(a),
        end = Math.min(gif.length - 1, Number(b))
      sent.push([start, end, req.headers['if-range']])
      res.writeHead(206, {
        'Content-Range': `bytes ${start}-${end}/${gif.length}`,
        ETag: '"original"',
        'Content-Length': end - start + 1
      })
      res.end(gif.subarray(start, end + 1))
    })
  )
  const vm = await boot(
    t,
    `<script setup>const image=ref(null)</script>
 <template><main style="background:#101e29;padding:24px;color:white">
 <img ref="image" src="${base}/aurora.gif" width="640" height="360"/>
 <p>Frame {{ image.currentFrame }} / {{ image.error }}</p>
 <div v-if="image.currentFrame>1" style="height:8px;width:40px;background:#a4f5c2"/>
 <div v-if="image.error" style="width:28px;height:7px;background:#decade"/>
 </main></template>`,
    'remote-gif'
  )
  const frame = await vm.until((f) => f.rgb.includes(0xa4f5c2) || f.rgb.includes(0xdecade), 'moving GIF')
  await vm.capture('remote-gif', frame)
  assert.ok(frame.rgb.includes(0xa4f5c2))
  assert.deepEqual(sent, [
    [0, 262143, undefined],
    [262144, 524287, '"original"'],
    [524288, gif.length - 1, '"original"']
  ])
})
