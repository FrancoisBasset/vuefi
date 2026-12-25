import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { once, EventEmitter } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'
import { serve } from '../src/dev/server.js'
import { snapshot, restore } from '../src/dev/state.js'
import { scratch, simulate } from './support.js'
import { build } from '../src/build.js'

test(
  'live preview serves only its own files, reports errors and recovers after an edit',
  { timeout: 20000 },
  async (t) => {
    const dir = await scratch(t, '<template><p>First</p></template>')
    const events = new EventEmitter()
    const server = await serve(dir, {
      port: 0,
      report: (state) => events.emit('phase:' + state.phase, state)
    })
    t.after(() => server.close())
    const [first] = await once(events, 'phase:ready')
    const get = (url) => fetch(server.url + url)
    assert.match(await (await get('/')).text(), /Live preview/)
    assert.equal((await get('/state.js')).status, 200)
    assert.equal((await get('/App.vue')).status, 404)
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
