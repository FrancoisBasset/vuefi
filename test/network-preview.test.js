import test from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate } from 'node:timers/promises'
import { closeRequests, pollRequests, setNetworkProfile } from '../src/dev/network.js'
import { example, preview } from './support.js'

async function dashboard(t) {
  const ui = await preview(example('connected-dashboard'), 800, 600)
  const { app } = ui
  t.after(() => {
    closeRequests(app)
    app.unmount()
  })
  async function step(n = 7) {
    for (let i = 0; i < n; ++i) {
      app.advance(20)
      pollRequests(app)
      await setImmediate()
      assert.equal(ui.fault(), '')
    }
  }
  await step()
  const traffic = () => [0, 1, 2, 3].map((i) => app.network_stat(i))
  return { ui, app, step, traffic }
}

test('link monitor counts complete and failed requests once with bounded slow transfers', async (t) => {
  const { ui, app, step, traffic } = await dashboard(t)
  const waits = []
  t.mock.method(globalThis, 'setTimeout', (callback, ms) => {
    waits.push(ms)
    queueMicrotask(callback)
  })
  const fetch = t.mock.method(globalThis, 'fetch', async (url) => {
    assert.equal(url, 'http://127.0.0.1:8181/status')
    return new Response(new Uint8Array(8192), { status: 200, statusText: 'OK' })
  })
  setNetworkProfile(app, 'slow')
  assert.deepEqual(traffic(), [0, 0, 0, 0])
  ui.tap('send')
  await step()
  assert.equal(fetch.mock.callCount(), 1)
  assert.deepEqual(waits, [300, 62.5, 62.5])
  assert.deepEqual(traffic(), [1, 0, 0, 8])
  assert.equal(ui.id('requests').text, '1')
  assert.equal(ui.id('received').text, '8 KiB')
  assert.match(ui.id('result').text, /200.*OK/)
  assert.match(ui.id('time').text, /^[1-9][0-9]* ms$/)
  setNetworkProfile(app, 'auto')
  fetch.mock.mockImplementation(async () => new Response('missing', { status: 404 }))
  ui.tap('send')
  await step(60)
  assert.deepEqual(traffic(), [2, 0, 1, 8])
  assert.match(ui.texts().join(' '), /8199 bytes/)
  assert.match(ui.texts().join(' '), /preview · 1 s/)
  assert.equal(waits.length, 3)
  ui.tap('restart')
  await step()
  assert.match(ui.texts().join(' '), /preview · 0 s/)
  assert.deepEqual(traffic(), [2, 0, 1, 8])
})

test('offline cancels pending IO, prevents new requests and permits a fresh connection', async (t) => {
  const { ui, app, step, traffic } = await dashboard(t)
  let signal, finish
  const fetch = t.mock.method(globalThis, 'fetch', (_url, init) => {
    signal = init.signal
    return new Promise((resolve) => {
      finish = resolve
    })
  })
  ui.tap('send')
  await step()
  assert.deepEqual(traffic(), [1, 1, 0, 0])
  setNetworkProfile(app, 'offline')
  assert.ok(signal.aborted)
  finish(new Response('late'))
  await step()
  assert.deepEqual(traffic(), [1, 0, 1, 0])
  assert.match(ui.texts().join(' '), /offline/i)
  setNetworkProfile(app, 'auto', false)
  ui.tap('send')
  await step()
  assert.equal(fetch.mock.callCount(), 1)
  assert.deepEqual(traffic(), [2, 0, 2, 0])
  setNetworkProfile(app, 'auto', true)
  await step()
  fetch.mock.mockImplementation(async () => new Response('new'))
  ui.tap('send')
  await step()
  assert.equal(fetch.mock.callCount(), 2)
  assert.deepEqual(traffic(), [3, 0, 2, 0])
  assert.match(ui.texts().join(' '), /3 bytes/)
})
