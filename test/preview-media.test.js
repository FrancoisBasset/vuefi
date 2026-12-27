import test from 'node:test'
import fs from 'node:fs/promises'
import path from 'node:path'
import { once, EventEmitter } from 'node:events'
import assert from 'node:assert/strict'
import { build } from '../src/build.js'
import { applyStyles } from '../src/dev/state.js'
import { serve } from '../src/dev/server.js'
import { PreviewCache } from '../src/dev/cache.js'
import { PreviewMediaCache } from '../src/dev/media-cache.js'
import { embedMedia, makeMedia } from '../src/media/convert.js'
import { makeFilm } from './film.js'
import { scratch, simulate } from './support.js'

test('the preview cache is limited by bytes and entries, refreshes on use and closes without retaining buffers', async (t) => {
  const dir = await scratch(t)
  const file = path.join(dir, 'source.mp4')
  await fs.writeFile(file, 'video')
  const cache = new PreviewMediaCache(40)
  let calls = 0
  function enter(fps, size) {
    const { previewAsset: asset } = cache.probe(file, true, { fps }, () => ({ width: ++calls }))
    if (size) cache.remember(file, asset, { data: Buffer.alloc(size), offsets: [0] })
    return asset
  }
  const first = enter(1, 12),
    second = enter(2, 12)
  assert.equal(cache.bytes, 40)
  assert.ok(cache.lookup(enter(1)))
  assert.equal(calls, 2)
  const third = enter(3, 12)
  assert.equal(cache.lookup(second), undefined)
  assert.ok(cache.lookup(first) && cache.lookup(third))
  assert.equal(cache.lookup(enter(4, 33)), undefined)
  assert.equal(cache.bytes, 40)
  const limit = new PreviewMediaCache()
  const many = Array.from({ length: 65 }, (_, i) => {
    const { previewAsset: asset } = limit.probe(file, true, { quality: 'q' + i }, () => ({}))
    limit.remember(file, asset, { data: Buffer.alloc(1), offsets: [] })
    return asset
  })
  assert.equal(limit.bytes, 64)
  assert.equal(limit.lookup(many[0]), undefined)
  cache.close()
  cache.remember(file, first, { data: Buffer.alloc(12), offsets: [0] })
  assert.equal(cache.bytes, 0)
  assert.equal(cache.lookup(first), undefined)
})

test('content, channel selection and profile determine reuse, interrupted conversions are discarded', async (t) => {
  const dir = await scratch(t)
  const file = path.join(dir, 'source.mp4')
  await fs.writeFile(file, 'one')
  const when = (await fs.stat(file)).mtime
  const cache = new PreviewMediaCache()
  const asset = (video = true, options = {}) => cache.probe(file, video, options, () => ({})).previewAsset
  const a = asset()
  const clip = { data: Buffer.alloc(16), offsets: [] }
  cache.remember(file, a, clip)
  assert.equal(cache.lookup(asset()), clip)
  for (const other of [
    asset(false),
    asset(true, { quality: 'hd' }),
    asset(true, { fps: 5 }),
    asset(true, { compression: 'jpeg' })
  ])
    assert.equal(cache.lookup(other), undefined)
  await fs.writeFile(file, 'two')
  await fs.utimes(file, when, when)
  const second = asset()
  assert.equal(cache.lookup(second), undefined)
  await fs.writeFile(file, 'one')
  assert.throws(() => cache.remember(file, second, clip), /changed during/)
  assert.equal(cache.lookup(second), undefined)
  assert.equal(cache.lookup(asset()), clip)
})

test('reuse cannot bypass the smaller embedded budget on a storage change', async (t) => {
  const dir = await scratch(t)
  const cache = new PreviewMediaCache()
  const file = path.join(dir, 'large.mp4')
  await fs.writeFile(file, 'large')
  const media = cache.probe(file, true, {}, () => ({ width: 320, height: 180 }))
  const clip = { data: Buffer.alloc(48 * 1024 * 1024 + 1), offsets: [] }
  cache.remember(file, media.previewAsset, clip)
  const items = new Map([
    [
      'large',
      {
        ...media,
        file,
        fail: (message) => {
          throw new Error(message)
        }
      }
    ]
  ])
  await assert.rejects(
    embedMedia(items, dir, () => {}, 'embedded', true, new Map(), cache),
    /48 MiB/
  )
})

test(
  'dev reuses a film on a CSS edit, tracks raw VFM attachments and reloads a replacement video',
  { timeout: 60000 },
  async (t) => {
    const dir = await scratch(t)
    await makeFilm(dir)
    const input = path.join(dir, 'clip.mp4')
    const companion = path.join(dir, 'clip.vfm')
    await makeMedia(input)
    const template = (color) => `<template><main>
      <link rel="attachment" href="./clip.vfm"/>
      <video src="./clip.mp4" width="160" height="90" autoplay muted/>
      <audio src="./clip.mp4" autoplay/>
      <p>Film</p>
  </main></template><style>main{background:${color}}</style>`
    const app = path.join(dir, 'App.vue')
    await fs.writeFile(app, template('#abcdef'))
    const events = new EventEmitter()
    const server = await serve(dir, {
      port: 0,
      report: (state) => events.emit(state.phase === 'error' ? 'failed' : state.phase, state)
    })
    t.after(() => server.close())
    async function frame() {
      const response = await fetch(server.url + '/app.wasm')
      return simulate(await response.arrayBuffer(), 320, 224)
    }
    const [first] = await once(events, 'ready')
    assert.equal(first.reused, 0)
    const playing = await frame()
    assert.equal(playing.rgb[0], 0xabcdef)
    playing.app.advance(1200)
    const clock = playing.app.sound_clock()
    const audioRevision = playing.app.audio_revision()
    const samples = () => new Int16Array(playing.app.memory.buffer, playing.app.pcm(480, 0), 960).slice()
    const before = samples()
    const changed = once(events, 'ready')
    await fs.writeFile(app, template('#123456'))
    const [next] = await changed
    assert.equal(next.reused, 2)
    assert.equal(next.relinked, true)
    assert.equal(next.epoch, first.epoch)
    assert.equal(next.edition, first.edition)
    assert.equal((await fetch(server.url + '/styles.bin?v=' + first.revision)).status, 404)
    assert.equal((await fetch(server.url + '/app.wasm?v=' + first.revision)).status, 404)
    const latest = await fetch(server.url + '/app.wasm?v=' + next.revision)
    assert.ok(latest.ok)
    const ui = await simulate(await latest.arrayBuffer(), 320, 224)
    const css = await fetch(server.url + '/styles.bin?v=' + next.revision)
    assert.equal(css.headers.get('content-type'), 'application/octet-stream')
    const table = await css.arrayBuffer()
    assert.equal(table.byteLength, next.styleBytes)
    assert.equal(applyStyles(playing.app, table.slice(4)), false)
    assert.equal(playing.rgb[0], 0xabcdef)
    assert.equal(applyStyles(playing.app, table), true)
    assert.equal(playing.rgb[0], 0x123456)
    assert.equal(playing.app.sound_clock(), clock)
    assert.equal(playing.app.audio_revision(), audioRevision)
    assert.deepEqual(samples(), before)
    assert.equal(ui.rgb[0], 0x123456)
    const start = ui.rgb[20 * 320 + 20]
    ui.app.advance(1200)
    const address = ui.app.pcm(480, 0)
    assert.ok(address && new Int16Array(ui.app.memory.buffer, address, 960).some((v) => v > 100))
    assert.notEqual(ui.rgb[20 * 320 + 20], start)
    assert.deepEqual(ui.rgb, playing.rgb)
    const touched = once(events, 'ready')
    await fs.appendFile(companion, Buffer.from([1]))
    const [attachment] = await touched
    assert.equal(attachment.reused, 2)
    assert.equal(attachment.relinked, false)
    assert.notEqual(attachment.edition, next.edition)
    const failed = once(events, 'failed')
    const bytes = await fs.readFile(input)
    await fs.writeFile(input, Buffer.alloc(bytes.length))
    assert.match((await failed)[0].message, /Cannot read this media/)
    const ready = once(events, 'ready')
    await fs.writeFile(input, Buffer.concat([bytes, Buffer.from([0])]))
    const [last] = await ready
    assert.equal(last.reused, 0)
    assert.equal(last.relinked, false)
    assert.equal(last.revision, 4)
    assert.notEqual(last.edition, attachment.edition)
    assert.deepEqual((await frame()).texts(), ['Film'])
  }
)

test('the same cache is never consulted while linking a distributable EFI', async (t) => {
  const dir = await scratch(t)
  await makeFilm(dir)
  const cache = {
    get media() {
      assert.fail('development probe reached from build')
    }
  }
  const { data } = await build(dir, { write: false, previewCache: cache })
  assert.equal(data.toString('ascii', 0, 2), 'MZ')
})

test('live numeric styles relink identical code, change real pixels and fall back when a handler changes', async (t) => {
  const dir = await scratch(t)
  const source = (color, width, delta) => `<script setup>
  const n=ref(4)
  </script>
  <template><main><button id="pick" autofocus @click="n+=${delta}">{{n}}</button></main></template>
  <style>main{padding:10px;background:#d3d9e8}
  button{position:relative;width:${width}px;height:62px;background:${color};color:white;
  border:0;border-bottom:3px solid black;border-radius:7px;opacity:0.65}
  button::before{content:"Test ";color:#bbdaff}
  button:hover{background:#176a59;left:2px}
  </style>`
  const previewCache = new PreviewCache()
  t.after(() => previewCache.close())
  async function render(color, width, delta, linked) {
    await fs.writeFile(path.join(dir, 'App.vue'), source(color, width, delta))
    const result = await build(dir, { preview: true, previewCache })
    assert.equal(result.relinked, linked)
    const regular = await build(dir, { preview: true })
    const a = await simulate(result.data, 320, 165)
    const b = await simulate(regular.data, 320, 165)
    for (const run of [(ui) => {}, (ui) => ui.tap('pick'), (ui) => ui.app.pointer(0, 0, 0)]) {
      for (const ui of [a, b]) run(ui)
      assert.equal(a.fault(), '')
      assert.equal(a.id('pick').w, width)
      assert.deepEqual(a.nodes(), b.nodes())
      assert.ok(a.rgb.every((value, i) => value === b.rgb[i]))
    }
    assert.ok(a.find(String(4 + delta)))
    return a.rgb[23 * 320 + 23]
  }
  const first = await render('#123455', 145, 1, false)
  const second = await render('#459864', 206, 1, true)
  assert.notEqual(first, second)
  await render('#412740', 142, 2, false)
})

test('the preview cache preserves non-empty spans around zero buffers and a short last block', async (t) => {
  const dir = await scratch(t)
  const out = await scratch(t)
  const cache = new PreviewCache()
  const block = 65536
  const data = Buffer.alloc(64 * block + 71)
  for (const [i, n] of [1, 5, 6, 15, 16, 30, 31, 63, 64].entries()) data[n * block + i] = i + 1
  await fs.writeFile(path.join(dir, 'app.o'), data)
  await cache.remember('code', dir)
  assert.equal(cache.bytes, 8 * block + 71)
  assert.equal(await cache.reuse('other', out), false)
  assert.equal(await cache.reuse('code', out), true)
  assert.deepEqual(await fs.readFile(path.join(out, 'app.o')), data)
  cache.close()
  assert.equal(cache.bytes, 0)
  assert.equal(await cache.reuse('code', out), false)
})

test('live styles preserve focus, a mid-word caret and Canvas pixels and also apply before restart', async (t) => {
  const dir = await scratch(t)
  const previewCache = new PreviewCache()
  t.after(() => previewCache.close())
  async function render(color) {
    await fs.writeFile(
      path.join(dir, 'App.vue'),
      `<script setup>
      const name=ref('')
      const canvas=ref(null)
      function draw() {
        const ctx=canvas.value.getContext('2d')
        ctx.fillStyle='#fe6750'
        ctx.fillRect(0,0,36,36)
      }
    </script><template><main><canvas id="art" ref="canvas" width="36" height="36" @click="draw"/>
    <input id="name" v-model="name"/><p>{{name}}</p></main></template>
    <style>main{padding:10px;background:${color}}</style>`
    )
    return build(dir, { preview: true, previewCache })
  }
  const first = await render('#123123')
  const ui = await simulate(first.data, 320, 180)
  ui.tap('art')
  ui.tap('name')
  ui.type('Ac')
  ui.app.key(65538)
  const next = await render('#e6f4f4')
  assert.equal(first.styleCode, next.styleCode)
  assert.equal(next.relinked, true)
  const table = Buffer.alloc(4 * next.styleValues.length)
  next.styleValues.forEach((value, i) => table.writeInt32LE(value, 4 * i))
  assert.ok(applyStyles(ui.app, table))
  assert.equal(ui.rgb[0], 0xe6f4f4)
  assert.ok(ui.id('name').focused)
  ui.type('b')
  assert.ok(ui.find('Abc'))
  assert.ok(ui.rgb.includes(0xfe6750))
  const {
    instance: { exports: app }
  } = await WebAssembly.instantiate(first.data)
  assert.ok(applyStyles(app, table, false))
  const rgb = new Uint32Array(app.memory.buffer, app.init(320, 180), 320 * 180)
  assert.equal(rgb[0], 0xe6f4f4)
  assert.ok(!rgb.includes(0xfe6750))
})
