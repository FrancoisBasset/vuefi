import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { setImmediate, setTimeout as delay } from 'node:timers/promises'
import { preview, scratch, example } from './support.js'
import { compile } from '../src/compiler/index.js'
import { pollRequests, closeRequests } from '../src/dev/network.js'

async function panel(t, source, request) {
  t.mock.method(globalThis, 'fetch', request)
  const project = source ? await scratch(t, source) : example('downloads')
  const ui = await preview(project, 800, 600)
  t.after(() => {
    closeRequests(ui.app)
    ui.app.unmount()
  })
  async function step(n = 6) {
    for (let i = 0; i < n; ++i) {
      ui.app.advance(20)
      pollRequests(ui.app)
      await setImmediate()
      if (i % 10 === 9) await delay(15)
      assert.equal(ui.fault(), '')
    }
  }
  return { ui, step, display: () => ui.texts().join(' ') }
}
test('download starter inspects metadata before GET, verifies more than 1 MiB and cannot save to the host', async (t) => {
  const bytes = Buffer.alloc(1024 * 1024 + 781, 72)
  const calls = []
  const { ui, step, display } = await panel(t, null, async (url, { method, signal }) => {
    calls.push([method, url, signal])
    return new Response(method === 'HEAD' ? null : bytes, {
      headers: { ETag: '"file"', 'Content-Length': String(bytes.length), 'Content-Type': 'video/mp4' }
    })
  })
  await step()
  assert.equal(calls.length, 0)
  ui.click('Inspect')
  await step()
  assert.match(display(), /video\/mp4 · Ready/)
  assert.deepEqual(
    calls.map((c) => c[0]),
    ['HEAD']
  )
  ui.app.key(65543)
  await step()
  assert.equal(calls.length, 1)
  ui.click('Verify only')
  await step(140)
  assert.match(display(), /1025 \/ 1025 KiB/)
  assert.match(display(), /All bytes received/)
  assert.deepEqual(
    calls.map((c) => c[0]),
    ['HEAD', 'GET']
  )
  assert.ok(calls.every((c) => c[1] === 'http://127.0.0.1:8181/cove.mp4' && c[2].aborted))
})
const source = `<script setup>
 const job=useDownload()
 const url=ref('https://files.invalid/source')
 </script>
 <template><main>
 <button @click="job.prepare(url)">Inspect</button>
 <button @click="job.verify()">Verify</button>
 <button @click="job.save(0,'png')">Save</button>
 <button @click="job.cancel()">Cancel</button>
 <p>{{job.status}} · {{job.progress}}% · {{job.totalKiB}} KiB · {{job.name}}</p>
 <p>{{job.error}}</p>
 </main></template>`
test('rejects unknown and FAT32-sized responses, changed tags, partial bodies and attempts to write in preview', async (t) => {
  const queue = []
  const { ui, display, step } = await panel(t, source, async () => queue.shift())
  function response(n, tag = 'a', body = null) {
    const headers = { ETag: tag }
    if (n) headers['Content-Length'] = String(n)
    return new Response(body, { headers })
  }
  for (const n of [0, 4294967296]) {
    queue.push(response(n))
    ui.click('Inspect')
    await step()
    assert.match(display(), /4 GiB/)
  }
  queue.push(response(4294967295))
  ui.click('Inspect')
  await step()
  assert.match(display(), /4194304 KiB/)
  ui.click('Save')
  await step()
  assert.match(display(), /Preview cannot write/)
  ui.click('Cancel')
  await step()
  assert.match(display(), /cancelled/)
  for (const [next, reason] of [
    [response(4, 'b', 'test'), /version changed/],
    [response(5, 'a', 'other'), /size changed/],
    [response(4, 'a', 'no'), /Incomplete HTTP response/]
  ]) {
    queue.push(response(4), next)
    ui.click('Inspect')
    await step()
    ui.click('Verify')
    await step()
    assert.match(display(), reason)
  }
})
test('CORS downloads require the decoded stream to match the size advertised by HEAD', async (t) => {
  let data
  const { ui, display, step } = await panel(t, source, async (_, { method }) => {
    const body = method === 'HEAD' ? null : data
    const response = new Response(body, { headers: { 'Content-Length': '4' } })
    return Object.defineProperty(response, 'type', { value: 'cors' })
  })
  for (const [body, expected] of [
    ['test', /verified/],
    ['too long', /Download size changed/],
    ['abc', /Incomplete download/]
  ]) {
    data = body
    ui.click('Inspect')
    await step()
    assert.match(display(), /ready/)
    ui.click('Verify')
    await step()
    assert.match(display(), expected)
  }
})

test('download paths and executable extensions fail at compile time', async (t) => {
  const dir = await scratch(t, source)
  const program = compile(dir)
  assert.ok(program.network && program.web)
  for (const target of ['"efi"', '"../a"', 'url', '"tmp"', '"nsh"']) {
    await fs.writeFile(path.join(dir, 'App.vue'), source.replace("'png'", target.replaceAll('"', "'")))
    assert.throws(() => compile(dir), /literal data or media extension/)
  }
})
