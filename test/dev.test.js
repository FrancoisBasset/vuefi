import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { once, EventEmitter } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'
import { serve } from '../src/dev/server.js'
import { paintFrame } from '../src/dev/frames.js'
import { snapshot, restore } from '../src/dev/state.js'
import { scratch, simulate } from './support.js'
import { build } from '../src/build.js'

test(
  'live preview serves only its own files, reports errors and recovers after an edit',
  { timeout: 20000 },
  async (t) => {
    const dir = await scratch(t, '<template><p>First</p></template>')
    await fs.mkdir(path.join(dir, 'dist'))
    await fs.writeFile(path.join(dir, '.env'), 'WIFI_PASSWORD=local-test-only\n')
    await fs.writeFile(path.join(dir, 'dist/vuefi-private.iso'), 'private data')
    const events = new EventEmitter()
    const server = await serve(dir, {
      port: 0,
      network: 'offline',
      report: (state) => events.emit('phase:' + state.phase, state)
    })
    t.after(() => server.close())
    const [first] = await once(events, 'phase:ready')
    const get = (url) => fetch(server.url + url)
    const html = await (await get('/')).text()
    assert.match(html, /Live preview/)
    assert.match(html, /data-network="offline"/)
    await assert.rejects(serve(dir, { port: 0, network: 'untrusted' }), /auto, slow or offline/)
    assert.equal((await get('/network.js')).status, 200)
    assert.equal((await get('/state.js')).status, 200)
    assert.equal((await get('/frames.js')).status, 200)
    for (const local of ['/App.vue', '/.env', '/dist/vuefi-private.iso'])
      assert.equal((await get(local)).status, 404)
    assert.equal((await fetch(server.url, { headers: { Origin: 'https://other.invalid' } })).status, 403)
    const stream = await get('/events')
    const reader = stream.body.getReader()
    assert.match(new TextDecoder().decode((await reader.read()).value), /"ready"/)
    async function snapshot() {
      const response = await get('/app.wasm')
      assert.equal(response.headers.get('content-type'), 'application/wasm')
      return (await simulate(await response.arrayBuffer())).texts()
    }
    assert.deepEqual(await snapshot(), ['First'])
    const failed = once(events, 'phase:error')
    await fs.writeFile(path.join(dir, 'App.vue'), '<template><p>{{ typo }}</p></template>')
    assert.match((await failed)[0].message, /typo/)
    const ready = once(events, 'phase:ready')
    await fs.writeFile(path.join(dir, 'App.vue'), '<template><p>Second</p></template>')
    const [next] = await ready
    assert.equal(first.epoch, next.epoch)
    assert.deepEqual(await snapshot(), ['Second'])
    const changed = once(events, 'phase:ready')
    await fs.writeFile(
      path.join(dir, 'App.vue'),
      '<script setup>const n = ref(3)</script><template><p>{{n}}</p></template>'
    )
    const [updated] = await changed
    assert.notEqual(updated.epoch, next.epoch)
    assert.deepEqual(await snapshot(), ['3'])
    await reader.cancel()
  }
)

test('a style edit preserves numeric and text ref storage without sharing the old memory', async (t) => {
  const dir = await scratch(t)
  async function render(color) {
    await fs.writeFile(
      path.join(dir, 'App.vue'),
      `<script setup>
      const n = ref(0)
      const input = ref('')
      const twice = computed(() => n.value * 2)
    </script><template><main><input v-model="input" /><button @click="n++">{{ twice.value }}</button></main></template>
    <style>main { background: ${color} }</style>`
    )
    return build(dir, { preview: true })
  }
  const first = await render('#fff')
  const { app: old } = await simulate(first.data)
  old.key(65)
  old.key(9)
  old.key(13)
  const second = await render('#abcfed')
  assert.equal(first.stateLayout, second.stateLayout)
  const { app, texts, rgb } = await simulate(second.data)
  const saved = snapshot(old)
  old.key(13)
  assert.equal(restore(app, saved.slice(0, 1)), false)
  assert.equal(restore(app, saved), true)
  assert.deepEqual(texts(), ['A', '2'])
  assert.ok(rgb.includes(0xabcfed))
})

test('a busy port is respected when explicit and skipped when automatic', async (t) => {
  const dir = await scratch(t, '<template><p>Preview</p></template>')
  const first = await serve(dir, { port: 0 })
  t.after(() => first.close())
  const port = Number(new URL(first.url).port)
  await assert.rejects(serve(dir, { port }), { code: 'EADDRINUSE' })
  const second = await serve(dir, { port, autoPort: true })
  t.after(() => second.close())
  assert.notEqual(first.url, second.url)
  assert.equal((await fetch(second.url)).status, 200)
})

test(
  'a write that finishes during compilation does not publish an error for the empty file',
  { timeout: 10000 },
  async (t) => {
    const dir = await scratch(t, '<template><p>First</p></template>')
    const events = new EventEmitter()
    const errors = []
    const server = await serve(dir, {
      port: 0,
      report(state) {
        if (state.phase === 'error') errors.push(state.message)
        events.emit(state.phase, state)
      }
    })
    t.after(() => server.close())
    await once(events, 'ready')
    const saving = once(events, 'building')
    const ready = once(events, 'ready')
    const file = path.join(dir, 'App.vue')
    await fs.writeFile(file, '')
    await saving
    await delay(10)
    await fs.writeFile(file, '<template><p>Complete</p></template>')
    await ready
    assert.deepEqual(errors, [])
    const ui = await simulate(await (await fetch(server.url + '/app.wasm')).arrayBuffer())
    assert.deepEqual(ui.texts(), ['Complete'])
  }
)

test('preview uploads only changed pixels and handles a fresh black framebuffer', () => {
  const frame = { width: 103, height: 91, data: new Uint8ClampedArray(103 * 91 * 4) }
  const pixels = new Uint32Array(103 * 91)
  const regions = []
  const context = {
    putImageData(image, x, y, ...region) {
      assert.equal(image, frame)
      assert.equal(x | y, 0)
      regions.push(region)
    }
  }
  paintFrame(context, frame, pixels)
  paintFrame(context, frame, pixels)
  assert.deepEqual(regions, [[0, 0, 103, 91]])
  pixels[103 * 82 + 91] = 0x123456
  pixels[103 * 81 + 99] = 0xabc123
  paintFrame(context, frame, pixels)
  assert.deepEqual(regions.at(-1), [91, 81, 9, 2])
  assert.deepEqual(
    Array.from(frame.data.subarray(4 * (103 * 82 + 91), 4 * (103 * 82 + 92))),
    [18, 52, 86, 255]
  )
  pixels[103 * 82 + 91] = 0
  paintFrame(context, frame, pixels)
  assert.deepEqual(regions.at(-1), [91, 82, 1, 1])
})

test(
  'large preview delivers only checked ranges of the current film to its own origin',
  { timeout: 60000 },
  async (t) => {
    const { makeLargeFilm } = await import('./large-film.js')
    const dir = await scratch(t)
    const length = 2 ** 32 + 425000
    const file = await makeLargeFilm(dir, length)
    const events = new EventEmitter()
    const server = await serve(dir, { port: 0, report: (s) => events.emit('phase:' + s.phase, s) })
    t.after(() => server.close())
    const [ready] = await once(events, 'phase:ready')
    const url = server.url + '/media/1?v=' + ready.revision
    const headers = { Range: 'bytes=' + 2 ** 32 + '-' + (2 ** 32 + 1023) }
    const response = await fetch(url, { headers })
    assert.equal(response.status, 206)
    assert.equal(response.headers.get('content-range'), 'bytes 4294967296-4294968319/' + length)
    const fd = await fs.open(file, 'r')
    const expected = Buffer.alloc(1024)
    try {
      await fd.read(expected, 0, 1024, 2 ** 32)
    } finally {
      await fd.close()
    }
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), expected)
    assert.equal((await fetch(url, { headers: { ...headers, Origin: 'https://other.invalid' } })).status, 403)
    assert.equal((await fetch(url.replace('/1?', '/2?'), { headers })).status, 404)
    assert.equal((await fetch(url)).status, 416)
    assert.equal((await fetch(url, { headers: { Range: 'bytes=0-9000000' } })).status, 416)
    assert.equal((await fetch(url, { headers: { Range: 'bytes=1-' + length } })).status, 416)
    await fs.rename(file, file + '.old')
    await fs.writeFile(file, 'changed')
    assert.ok([404, 409].includes((await fetch(url, { headers })).status))
  }
)
