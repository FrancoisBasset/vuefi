import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { setImmediate } from 'node:timers/promises'
import { preview, scratch, example } from './support.js'
import { makeReel } from './reel.js'
import { compile } from '../src/compiler/index.js'
import { pollRequests, closeRequests } from '../src/dev/network.js'

async function open(t, source) {
  const ui = await preview(await scratch(t, source), 800, 600)
  t.after(() => {
    closeRequests(ui.app)
    ui.app.unmount()
  })
  return ui
}
async function advance(ui, n = 10, ms = 20) {
  for (let i = 0; i < n; ++i) {
    ui.app.advance(ms)
    pollRequests(ui.app)
    await setImmediate()
    assert.equal(ui.fault(), '')
  }
}
function page(file, headers) {
  const [, a, b] = /^bytes=(\d+)-(\d+)$/.exec(headers.get('Range'))
  const start = Number(a),
    end = Math.min(file.length - 1, Number(b))
  return new Response(file.subarray(start, end + 1), {
    status: 206,
    headers: { 'Content-Range': `bytes ${start}-${end}/${file.length}`, ETag: '"one"' }
  })
}
function pcm(app) {
  const pos = app.pcm(4096, 0)
  return pos ? Math.max(...new Int16Array(app.memory.buffer, pos, 8192)) : 0
}
test('MP4 preload, playback, stalled seek and source switch preserve the media clock and metadata', async (t) => {
  const film = await fs.readFile(path.join(example('library'), 'cove.mp4'))
  const signal = await fs.readFile(path.join(example('testcard'), 'card.mp4'))
  const log = []
  let release
  t.mock.method(globalThis, 'fetch', async (url, { headers }) => {
    const range = headers.get('Range')
    log.push([url, range])
    if (url.endsWith('v=2')) return page(signal, headers)
    if (range === 'bytes=524288-786431')
      await new Promise((resolve) => {
        release = resolve
      })
    return page(film, headers)
  })
  const ui = await open(
    t,
    `<script setup>
 const v=ref(null)
 const src=ref('https://video.test/cove.mp4')
 const starts=ref(0)
 const waits=ref(0)
 const ready=ref(0)
 const progress=ref(0)
 const seeked=ref(0)
 </script>
 <template><main>
 <video ref="v" :src="src" preload="none" formats="mp4" width="320" height="180" controls
  @load="starts++" @canplay="ready++" @buffering="waits++"
  @progress="progress=$event.bytesLoaded" @seeked="seeked++"/>
 <p>Time {{v.currentTimeMs}} of {{v.durationMs}} / {{v.playing}} / {{v.buffering}}</p>
 <p>Status {{v.ready}} / {{v.error}}</p>
 <p>Totals {{v.totalBytes}} / {{progress}} / {{v.bufferedBytes}} / {{v.progress}}</p>
 <p>Events {{starts}} {{waits}} {{ready}} {{seeked}}</p>
 <button @click="v.value.play()">Play</button>
 <button @click="v.value.pause()">Pause</button>
 <button @click="v.value.seekMs(9200)">Jump</button>
 <button @click="src='https://video.test/watch?v=2'">Switch</button>
 </main></template>`
  )
  await advance(ui)
  assert.equal(log.length, 0)
  ui.click('Play')
  await advance(ui, 22)
  assert.ok(ui.find('Events 1 1 1 0'), ui.texts())
  assert.ok(ui.find('Totals 903271 / 524288 / 524288 / 58'), ui.texts())
  assert.match(ui.texts().join(''), /of 12000 \/ true \/ false/)
  assert.ok(pcm(ui.app) > 50)
  ui.click('Pause')
  ui.click('Jump')
  ui.click('Play')
  await advance(ui, 15, 100)
  assert.ok(ui.find('Time 9200 of 12000 / true / true'), ui.texts())
  assert.equal(pcm(ui.app), 0)
  assert.ok(ui.find('Events 1 2 1 0'), ui.texts())
  ui.click('Pause')
  release()
  await advance(ui)
  assert.ok(ui.find('Events 1 2 2 1'), ui.texts())
  assert.match(ui.texts().join(''), /Time 9200 of 12000 \/ false \/ false/)
  ui.click('Switch')
  await advance(ui)
  assert.equal(ui.find('Time 0 of 0 / false / false') !== undefined, true)
  ui.click('Play')
  await advance(ui)
  assert.ok(ui.find('Events 2 3 3 1'), ui.texts())
  assert.ok(ui.find('Totals 227750 / 227750 / 227750 / 100'), ui.texts())
  assert.equal(log.at(-1)[0], 'https://video.test/watch?v=2')
  assert.match(ui.texts().join(''), /of 6000 \/ true \/ false/)
})
test('concurrent remote WAV and Ogg play without a video decoder', async (t) => {
  const wav = await fs.readFile(path.join(example('testcard'), 'tone.wav'))
  const ogg = await fs.readFile(path.join(example('audio'), 'coast.ogg'))
  t.mock.method(globalThis, 'fetch', async (url, { headers }) =>
    page(url.endsWith('tone.wav') ? wav : ogg, headers)
  )
  const ui = await open(
    t,
    `<script setup>
 const a=ref(null)
 const b=ref(null)
 </script>
 <template><main>
 <audio ref="a" src="https://video.test/tone.wav" controls autoplay/>
 <audio ref="b" src="https://video.test/coast.ogg" controls autoplay/>
 <p>{{a.playing}} / {{b.playing}} / {{a.error}} / {{b.error}}</p>
 <button @click="a.value.stop()">Silence first</button>
 <button @click="b.value.stop()">Silence second</button>
 </main></template>`
  )
  await advance(ui, 16)
  assert.ok(ui.find('true / true / /'), ui.texts())
  assert.ok(pcm(ui.app) > 50)
  ui.click('Silence first')
  assert.ok(pcm(ui.app) > 50)
  ui.click('Silence second')
  assert.equal(pcm(ui.app), 0)
})

test('metadata waits for play, automatic reconnection resumes the pending range and a live URL never opens a volume', async (t) => {
  const film = await fs.readFile(path.join(example('library'), 'cove.mp4'))
  const log = []
  let stopped
  t.mock.method(globalThis, 'fetch', async (url, { headers, signal }) => {
    const range = headers.get('Range')
    log.push(range)
    if (log.length === 2)
      return new Promise((resolve) => {
        stopped = { signal, resolve }
      })
    return page(film, headers)
  })
  const ui = await open(
    t,
    `<script setup>
 const v=ref(null)
 const src=ref('https://host.test/long.mp4?token=sample')
 const loads=ref(0)
 const errors=ref(0)
 </script>
 <template><main>
 <video ref="v" :src="src" formats="mp4,mov" preload="metadata" width="300" height="180" @error="errors++" @load="loads++" />
 <p>{{v.durationMs}} / {{v.ready}} / {{v.buffering}} / {{v.playing}}</p>
 <p>{{loads}} / {{errors}} / {{v.error}}</p>
 <button @click="v.value.play()">Start</button>
 <button @click="src='file:///boot/firmware.mp4'">Local</button>
 </main></template>`
  )
  await advance(ui, 22)
  assert.deepEqual(log, ['bytes=0-262143'])
  assert.ok(ui.find('12000 / false / false / false'), ui.texts())
  ui.click('Start')
  await advance(ui)
  assert.ok(ui.find('12000 / true / false / true'), ui.texts())
  ui.app.network_online(0)
  await advance(ui, 2)
  assert.equal(stopped.signal.aborted, true)
  ui.app.network_online(1)
  await advance(ui, 22)
  assert.deepEqual(log, ['bytes=0-262143', 'bytes=262144-524287', 'bytes=262144-524287'])
  assert.ok(ui.find('12000 / true / false / true'), ui.texts())
  assert.ok(ui.find('1 / 0 /'), ui.texts())
  ui.click('Local')
  await advance(ui)
  assert.match(ui.texts().join(''), /1 \/ 1 \/ Use an absolute HTTP/)
  assert.equal(log.length, 3)
})
test('stream reader selection diagnoses unsupported URLs, storage options and preload modes', async (t) => {
  for (const [attrs, pattern] of [
    ['src="https://video.test/path"', /formats/],
    ['src="https://video.test/film.mkv"', /formats/],
    ['src="https://video.test/film.vfs"', /local drives/],
    ['src="https://video.test/a.mp4" storage="embedded"', /original source/],
    ['src="https://video.test/a.mp4" preload="later"', /metadata/],
    ['src="https://video.test/a.mp4" direct', /original source/],
    ['src="https://video.test/a.mp4" fps="25"', /local source/],
    ['src="https://video.test/a.mp4" quality="high"', /local source/]
  ]) {
    const dir = await scratch(t, '<template><video ' + attrs + '/></template>')
    assert.throws(() => compile(dir), pattern)
  }
})

test('5 GiB H.264 over HTTP coalesces fast reads, slows down on a delayed response and resets after a seek', async (t) => {
  const movie = await makeReel(await scratch(t))
  const log = []
  let resume
  t.mock.method(globalThis, 'fetch', async (url, { headers }) => {
    const [, a, b] = /^bytes=(\d+)-(\d+)$/.exec(headers.get('Range'))
    const start = Number(a),
      end = Math.min(movie.size - 1, Number(b))
    const n = end - start + 1
    log.push([start, n, headers.get('If-Range')])
    if (log.length === 3)
      await new Promise((resolve) => {
        resume = resolve
      })
    return new Response(movie.read(start, n), {
      status: 206,
      headers: { 'Content-Range': `bytes ${start}-${end}/${movie.size}`, ETag: '"loop"' }
    })
  })
  const ui = await open(
    t,
    `<script setup>
    const clip=ref(null)
    </script><template><main>
    <video width="320" height="180" autoplay ref="clip" src="http://video.test/dense.mp4"/>
    <p>{{clip.currentFrame}} / {{clip.frameCount}} / {{clip.buffering}} / {{clip.error}}</p>
    <button @click="clip.value.pause()">Pause</button>
    <button @click="clip.value.seekMs(clip.value.durationMs-1)">End</button>
    <button @click="clip.value.seekMs(0)">Restart</button>
    </main></template>`
  )
  await advance(ui, 30, 50)
  assert.ok(resume, ui.texts())
  await advance(ui, 12, 100)
  resume()
  await advance(ui, 40, 50)
  ui.click('Pause')
  await advance(ui)
  const before = log.length
  ui.click('End')
  await advance(ui, 30)
  assert.ok(ui.find(`${movie.frames - 1} / ${movie.frames} / false /`), ui.texts())
  ui.click('Restart')
  await advance(ui, 10)
  assert.ok(ui.find(`0 / ${movie.frames} / false /`), ui.texts())
  const page = 256 * 1024
  t.diagnostic(JSON.stringify({ log, before }))
  assert.deepEqual(
    log.slice(0, 4).map((r) => r[1] / page),
    [1, 2, 4, 1]
  )
  assert.ok(log[before][0] > 2 ** 32)
  assert.equal(log[before][1], page)
  assert.ok(log.slice(1).every((r) => r[2] === '"loop"'))
  assert.ok(log.every((r) => r[1] <= 4 * page))
})

test('HTTPS video exposes a full verified page before the burst ends and cancels it on seek', async (t) => {
  const film = await makeReel(await scratch(t), 22)
  const block = 256 * 1024
  const log = []
  let stalled
  t.mock.method(globalThis, 'fetch', async (_url, { headers, signal }) => {
    const [, a, b] = /^bytes=(\d+)-(\d+)$/.exec(headers.get('Range'))
    const start = Number(a),
      end = Number(b)
    log.push([start, end - start + 1, headers.get('If-Range')])
    const response = {
      status: 206,
      headers: {
        'Content-Range': `bytes ${start}-${end}/${film.size}`,
        ETag: '"loop"',
        'Content-Length': String(end - start + 1)
      }
    }
    if (log.length === 2) {
      stalled = signal
      return new Response(
        new ReadableStream({
          start(writer) {
            writer.enqueue(film.read(start, block + 33))
            signal.addEventListener('abort', () => writer.close(), { once: true })
          }
        }),
        response
      )
    }
    return new Response(film.read(start, end - start + 1), response)
  })
  const ui = await open(
    t,
    `<script setup>const v=ref(null)</script>
  <template><main>
    <video id="screen" ref="v" src="https://video.test/film.mp4" width="320" height="180" autoplay/>
    <p>Frame {{v.currentFrame}} / {{v.buffering}} / {{v.error}}</p>
    <p>Bytes {{v.bytesLoaded}} / {{v.bufferedBytes}}</p>
    <button @click="v.value.pause()">Pause</button>
    <button @click="v.value.seekMs(v.value.durationMs - 1)">End</button>
  </main></template>`
  )
  await advance(ui, 30, 50)
  assert.deepEqual(log, [
    [0, block, null],
    [block, 16 * block, '"loop"']
  ])
  assert.ok(ui.find('Bytes 524321 / 524288'), ui.texts())
  const current = ui
    .texts()
    .join(' ')
    .match(/Frame (\d+) \/ true/)
  assert.ok(current && Number(current[1]) >= 7, ui.texts())
  // While data is missing the previous picture remains behind the caption.
  const box = ui.id('screen')
  const row = ui.rgb.subarray((box.y + 55) * 800 + box.x, (box.y + 55) * 800 + box.x + box.w)
  assert.ok(new Set(row).size > 10, 'blank picture during buffering')
  ui.click('Pause')
  ui.click('End')
  await advance(ui, 30)
  assert.ok(stalled.aborted)
  assert.ok(log[2][0] > film.size - 2 * 1024 * 1024)
  assert.equal(log[2][1], block)
  assert.ok(ui.find(`Frame ${film.frames - 1} / false /`), ui.texts())
})

test('HTTPS prefetch falls back on a size cap and checks the validator before exposing new pages', async (t) => {
  const film = await makeReel(await scratch(t), 22)
  const block = 256 * 1024
  const log = []
  t.mock.method(globalThis, 'fetch', async (url, { headers }) => {
    const [, a, b] = /^bytes=(\d+)-(\d+)$/.exec(headers.get('Range'))
    const start = Number(a),
      end = Number(b)
    log.push([start, end - start + 1])
    const cap = url.endsWith('cap.mp4')
    if (cap && end - start + 1 > block) return new Response(null, { status: 416 })
    return new Response(film.read(start, end - start + 1), {
      status: 206,
      headers: {
        'Content-Range': `bytes ${start}-${end}/${film.size}`,
        ETag: start === 0 || cap ? '"source"' : '"changed"'
      }
    })
  })
  const ui = await open(
    t,
    `<script setup>
    const v=ref(null)
    const source=ref('https://video.test/cap.mp4')
  </script>
  <template><main>
    <video ref="v" :src="source" formats="mp4" width="320" height="180" autoplay/>
    <p>{{v.bufferedBytes}} / {{v.playing}} / {{v.error}}</p>
    <button @click="source='https://video.test/changed.mp4'">Replace</button>
  </main></template>`
  )
  await advance(ui, 30, 50)
  assert.deepEqual(log.slice(0, 3), [
    [0, block],
    [block, block * 16],
    [block, block]
  ])
  assert.ok(log.length > 4 && log.slice(2).every((r) => r[1] === block))
  assert.match(ui.texts().join(' '), /true \/ /)
  ui.click('Replace')
  await advance(ui, 16, 30)
  assert.match(ui.texts().join(' '), /262144 \/ false \/ Remote file changed/)
})
