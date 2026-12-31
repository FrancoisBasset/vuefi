import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { setImmediate } from 'node:timers/promises'
import { preview, scratch, example } from './support.js'
import { compile } from '../src/compiler/index.js'
import { pollRequests, closeRequests } from '../src/dev/network.js'

async function open(t, source) {
  const dir = await scratch(t, source)
  await fs.copyFile(path.join(example('viewer'), 'ember.png'), path.join(dir, 'wait.png'))
  const ui = await preview(dir, 800, 600)
  t.after(() => {
    closeRequests(ui.app)
    ui.app.unmount()
  })
  return ui
}
async function advance(ui, n = 10) {
  for (let i = 0; i < n; ++i) {
    ui.app.advance(20)
    pollRequests(ui.app)
    await setImmediate()
    assert.equal(ui.fault(), '')
  }
}
function page(file, headers, tag = '"one"') {
  const [, a, b] = /^bytes=(\d+)-(\d+)$/.exec(headers.get('Range'))
  const start = Number(a),
    end = Math.min(file.length - 1, Number(b))
  return new Response(file.subarray(start, end + 1), {
    status: 206,
    headers: { 'Content-Range': `bytes ${start}-${end}/${file.length}`, ETag: tag }
  })
}
test('remote PNG, CSS background and dynamic src share one transfer, trigger load once and keep a local fallback', async (t) => {
  const png = await fs.readFile(path.join(example('viewer'), 'lagoon.png'))
  const requests = []
  t.mock.method(globalThis, 'fetch', async (url, { headers }) => {
    requests.push(url)
    return url.endsWith('/404') ? new Response('missing', { status: 404 }) : page(png, headers)
  })
  const ui = await open(
    t,
    `<script setup>
 const src=ref('https://images.test/1')
 const img=ref(null)
 const loads=ref(0)
 const error=ref('')
 </script>
 <template><main>
 <div id="cover"></div>
 <img ref="img" id="pic" :src="src" fallback="./wait.png" width="144" height="80" @load="loads++" @error="error=$event.error" />
 <p>{{loads}} / {{img.naturalWidth}} x {{img.naturalHeight}} / {{img.complete}}</p>
 <p>{{error}}</p>
 <button @click="src='https://images.test/404'">Change</button>
 </main></template>
 <style>#cover{background-image:url('https://images.test/1');width:144px;height:80px}</style>`
  )
  const pixel = (id) => {
    const { x, y } = ui.id(id)
    return ui.rgb[(y + 15) * 800 + x + 14]
  }
  const waiting = pixel('pic')
  assert.ok(ui.find('0 / 0 x 0 / false'), ui.texts())
  await advance(ui)
  assert.ok(ui.find('1 / 576 x 320 / true'), ui.texts())
  assert.deepEqual(requests, ['https://images.test/1'])
  assert.notEqual(pixel('pic'), waiting)
  assert.equal(pixel('cover'), pixel('pic'))
  ui.click('Change')
  await advance(ui)
  assert.ok(ui.find('Remote asset needs HTTP 200 or 206'), ui.texts())
  assert.equal(requests.length, 2)
  assert.equal(pixel('pic'), waiting)
})
test('CORS preview retries a hidden first image range once and bounds the complete response', async (t) => {
  const png = await fs.readFile(path.join(example('viewer'), 'lagoon.png'))
  const requests = []
  let cancelled = 0
  const cors = (response) => Object.defineProperty(response, 'type', { value: 'cors' })
  t.mock.method(globalThis, 'fetch', async (url, { headers, signal }) => {
    requests.push([url, headers.get('Range'), signal])
    if (url.endsWith('/visible')) return cors(page(png, headers))
    if (headers.has('Range')) {
      // The browser permits the request but hides Content-Range from JS.
      const body = new ReadableStream({ cancel: () => cancelled++ })
      return cors(new Response(body, { status: 206, headers: { 'Content-Type': 'image/png' } }))
    }
    if (url.endsWith('/large')) return cors(new Response(new Uint8Array(1048577)))
    if (url.endsWith('/partial')) return cors(new Response(png, { status: 206 }))
    return cors(new Response(png))
  })
  const ui = await open(
    t,
    `<script setup>
 const src=ref('')
 const img=ref(null)
 const loads=ref(0)
 const errors=ref(0)
 const base='https://images.test/'
 </script><template><main>
 <img v-if="src" ref="img" :src="src" width="250" height="250" @load="loads++" @error="errors++"/>
 <p>{{loads}} / {{errors}} / {{img.naturalWidth}} / {{img.error}}</p>
 <button @click="src=base+'sprite'">Load</button><button @click="src=base+'visible'">Visible</button>
 <button @click="src=base+'large'">Large</button><button @click="src=base+'partial'">Partial</button>
 </main></template>`
  )
  for (const [button, expected] of [
    ['Load', /^1 \/ 0 \/ 576/],
    ['Visible', /^2 \/ 0 \/ 576/],
    ['Large', /^2 \/ 1 \/ 0 \/ .*byte limit/],
    ['Partial', /^2 \/ 2 \/ 0/]
  ]) {
    ui.click(button)
    await advance(ui)
    assert.match(ui.texts()[0], expected)
  }
  const first = 'bytes=0-262143'
  assert.deepEqual(
    requests.map(([, range]) => range),
    [first, null, first, first, null, first, null]
  )
  assert.equal(cancelled, 3)
  for (const i of [0, 3, 5]) {
    assert.equal(requests[i][0], requests[i + 1][0])
    assert.equal(requests[i][2], requests[i + 1][2])
  }
})
test('a hidden range never restarts a later image page, media or an explicit fetch', async (t) => {
  const gif = await fs.readFile(path.join(example('viewer'), 'aurora.gif'))
  const requests = []
  t.mock.method(globalThis, 'fetch', async (url, { headers }) => {
    const range = headers.get('Range')
    requests.push([url.split('/').pop(), range])
    if (url.endsWith('/image') && range === 'bytes=0-262143') return page(gif, headers)
    return Object.defineProperty(new Response('partial', { status: 206 }), 'type', { value: 'cors' })
  })
  const ui = await open(
    t,
    `<script setup>
 const failures=ref(0)
 onMounted(async()=>{
   try { await fetch('https://images.test/data',{headers:{Range:'bytes=0-262143'}}) }
   catch(e) { failures.value++ }
 })
 </script><template><main>
 <img src="https://images.test/image" width="160" height="90" @error="failures++"/>
 <audio src="https://images.test/tone.wav" controls autoplay @error="failures++"/>
 <p>Errors {{failures}}</p>
 </main></template>`
  )
  await advance(ui, 20)
  assert.deepEqual(requests.sort(), [
    ['data', 'bytes=0-262143'],
    ['image', 'bytes=0-262143'],
    ['image', 'bytes=262144-524287'],
    ['tone.wav', 'bytes=0-262143']
  ])
  assert.ok(ui.find('Errors 3'), ui.texts())
})
test('three Range reads, If-Range, animation, changed validators and clean remount', async (t) => {
  const gif = await fs.readFile(path.join(example('viewer'), 'aurora.gif'))
  const sent = []
  let modified = false
  t.mock.method(globalThis, 'fetch', async (url, { headers }) => {
    sent.push([headers.get('Range'), headers.get('If-Range')])
    return page(gif, headers, modified && headers.has('If-Range') ? '"new"' : '"old"')
  })
  const ui = await open(
    t,
    `<script setup>
 const pic=ref(null)
 const visible=ref(true)
 </script>
 <template><main>
 <img ref="pic" v-if="visible" src="https://images.test/a.gif" width="160" height="90" />
 <p>{{pic.animated}} {{pic.currentFrame}} / {{pic.error}}</p>
 <button @click="visible=!visible">Toggle</button>
 </main></template>`
  )
  await advance(ui, 30)
  assert.deepEqual(sent, [
    ['bytes=0-262143', null],
    ['bytes=262144-524287', '"old"'],
    ['bytes=524288-557562', '"old"']
  ])
  assert.match(ui.texts().join(''), /true [1-9]/)
  ui.click('Toggle')
  modified = true
  ui.click('Toggle')
  await advance(ui)
  assert.match(ui.texts().join(''), /file changed/)
  assert.equal(sent.length, 5)
})
test('remote errors stay isolated, cancel stale URLs, and never fall through to local storage', async (t) => {
  const png = await fs.readFile(path.join(example('viewer'), 'lagoon.png'))
  const logged = []
  const pending = {}
  t.mock.method(globalThis, 'fetch', (url, { headers, signal }) => {
    logged.push(url)
    if (url.endsWith('/slow')) {
      // Changing src must also cancel a full-image retry already in flight.
      if (headers.has('Range'))
        return Object.defineProperty(new Response('partial', { status: 206 }), 'type', { value: 'cors' })
      return new Promise((resolve) => Object.assign(pending, { resolve, signal }))
    }
    if (url.endsWith('/oversized'))
      return new Response(new Uint8Array(262144), {
        status: 206,
        headers: { 'Content-Range': 'bytes 0-262143/5724777' }
      })
    if (url.endsWith('/wrong'))
      return new Response('foo', { status: 206, headers: { 'Content-Range': 'bytes 1-3/4' } })
    if (url.endsWith('/ignored')) return new Response('small', { headers: { 'Content-Length': '1844000' } })
    return new Response(png)
  })
  const ui = await open(
    t,
    `<script setup>
 const src=ref('https://images.test/slow')
 const pic=ref(null)
 const failures=ref(0)
 const base='https://images.test/'
 </script><template><main>
 <img ref="pic" :src="src" @error="failures++" width="100" height="50"/>
 <p>{{failures}} / {{pic.error}} / {{pic.complete}}</p>
 <button @click="src=base+'ok'">OK</button><button @click="src=base+'oversized'">Huge</button>
 <button @click="src=base+'wrong'">Invalid</button><button @click="src=base+'ignored'">Ignored</button>
 <button @click="src='file:///EFI/BOOT/'">Local</button>
 </main></template>`
  )
  await advance(ui)
  ui.click('OK')
  await advance(ui)
  assert.equal(pending.signal.aborted, true)
  pending.resolve(new Response('bad'))
  await advance(ui)
  assert.match(ui.texts().join(''), /0 \/  \/ true/)
  for (const [i, [button, msg]] of [
    ['Huge', 'exceeds 4 MiB'],
    ['Invalid', 'HTTP'],
    ['Ignored', 'ignored HTTP Range'],
    ['Local', 'absolute HTTP']
  ].entries()) {
    ui.click(button)
    await advance(ui)
    assert.match(ui.texts().join(''), new RegExp(i + 1 + ' / .*' + msg))
  }
  assert.ok(logged.every((url) => url.startsWith('https://images.test/')))
  assert.equal(logged.length, 6)
})
test('remote syntax errors identify conflicting sources and malformed URLs', async (t) => {
  for (const [tag, message] of [
    ['<img src="https://images.test/logo" :file="path"/>', /one remote src/],
    ['<img src="https://user:test@images.test/file.png"/>', /without credentials/],
    ['<img src="https://images.test/logo#fragment"/>', /fragment/],
    ["<img :src=\"true ? './wait.png' : 'https://images.test/logo'\"/>", /separate/]
  ]) {
    const dir = await scratch(t, '<template>' + tag + '</template>')
    assert.throws(() => compile(dir), message)
  }
})
