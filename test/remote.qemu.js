import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import http from 'node:http'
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
      .replace(
        '</article>',
        `
  <div v-if="loaded===3 && title==='Lagoon'" style="width:28px;height:7px;background:#a4f5c2"/>
  <div v-if="loaded===3 && title==='Lunar'" style="width:28px;height:7px;background:#a2e8ff"/>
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
    const next = await vm.until(
      (f) => f.rgb.includes(0xa2e8ff) && log.includes('GET /lunar.png'),
      'full image'
    )
    assert.ok(!next.rgb.includes(0xdecade))
  }
)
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
