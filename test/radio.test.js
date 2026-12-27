import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { setImmediate, setTimeout as delay } from 'node:timers/promises'
import { preview, scratch } from './support.js'
import { compile } from '../src/compiler/index.js'
import { pollRequests, closeRequests } from '../src/dev/network.js'
import { ffmpeg } from './film.js'

const source = `<script setup>
 const radio=useRadio()
 function tune(){radio.play('https://test.invalid/station')}
 onMounted(tune)
 </script>
 <template><main>
 <p>{{radio.status}} · {{radio.name}} · {{radio.title}}</p>
 <p>{{radio.error}}</p>
 <p>{{radio.frequency}} Hz · {{radio.bitrate}} kbps · {{radio.seconds}} s</p>
 <p>{{radio.receivedKiB}} KiB · {{radio.bufferedMs}} ms · {{radio.volume}}%</p>
 <button @click="radio.stop()">Stop</button>
 <button @click="tune">Tune</button>
 <button @click="radio.setVolume(0)">Mute</button>
 </main></template>`
async function receiver(t, request) {
  t.mock.method(globalThis, 'fetch', request)
  const ui = await preview(await scratch(t, source), 800, 600)
  t.after(() => {
    closeRequests(ui.app)
    ui.app.unmount()
  })
  async function step(n = 1) {
    for (let i = 0; i < n; ++i) {
      ui.app.advance(20)
      pollRequests(ui.app)
      await setImmediate()
      if (i % 20 === 19) await delay(13)
      assert.equal(ui.fault(), '')
    }
  }
  return { ui, step, display: () => ui.texts().join(' ') }
}
async function signal(t, hz = 44100) {
  const dir = await scratch(t)
  await ffmpeg(dir, [
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=600:sample_rate=' + hz + ':duration=4',
    '-ac',
    '2',
    '-c:a',
    'libmp3lame',
    '-b:a',
    '192k',
    '-write_xing',
    '0',
    '-id3v2_version',
    '0',
    'tone.mp3'
  ])
  return fs.readFile(path.join(dir, 'tone.mp3'))
}
function samples(app) {
  const ptr = app.pcm(4096, 0)
  return ptr ? new Int16Array(app.memory.buffer, ptr, 8192).slice() : new Int16Array(8192)
}
test('live MP3 uses bounded browser reads, resamples 44.1 kHz, drains over 1 MiB and releases the connection', async (t) => {
  const bytes = await signal(t)
  const long = Buffer.concat(Array(14).fill(bytes))
  let signalToken,
    requestCount = 0
  const { ui, step, display } = await receiver(t, async (url, { signal, headers }) => {
    assert.equal(headers.has('Range'), false)
    ++requestCount
    signalToken = signal
    return new Response(long, { headers: { 'Content-Length': String(long.length), 'icy-name': 'Harbour' } })
  })
  await step(31)
  assert.match(display(), /playing · Harbour/)
  assert.match(display(), /44100 Hz · 192 kbps/)
  const wave = samples(ui.app)
  let up = 0
  for (let i = 2; i < wave.length; i += 2) if (wave[i - 2] <= 0 && wave[i] > 0) up++
  assert.ok(up >= 50 && up <= 52, '600 Hz after resampling, zero crossings ' + up)
  assert.equal(signalToken.aborted, false)
  for (let i = 0; i < 45; i++) {
    await step(50)
    const size = Number(/(\d+) ms/.exec(display())[1])
    assert.ok(size > 0 && size <= 3000, display())
  }
  assert.match(display(), /playing/)
  assert.ok(Number(/(\d+) KiB/.exec(display())[1]) > 1024, display())
  assert.equal(requestCount, 1)
  ui.click('Mute')
  assert.equal(Math.max(...samples(ui.app)), 0)
  ui.click('Stop')
  await step()
  assert.ok(signalToken.aborted)
  assert.match(display(), /idle/)
})
test('streamed radio strips ICY metadata across frames, buffers after a stall and ends on a finite body', async (t) => {
  const bytes = await signal(t, 48000)
  const payload = [],
    interval = 1001
  const title = Buffer.alloc(33)
  title[0] = 2
  title.write("StreamTitle='Mistral';", 1)
  for (let i = 0; i < bytes.length; i += interval) {
    payload.push(bytes.subarray(i, i + interval))
    if (i + interval < bytes.length) payload.push(i ? Buffer.of(0) : title)
  }
  const body = Buffer.concat(payload)
  let writer
  const { step, display } = await receiver(
    t,
    async () =>
      new Response(
        new ReadableStream({
          start(controller) {
            writer = controller
          }
        }),
        { headers: { 'icy-metaint': String(interval) } }
      )
  )
  await step(5)
  writer.enqueue(body.subarray(0, 1003))
  await step(2)
  assert.match(display(), /buffering/)
  writer.enqueue(body.subarray(1003, 57000))
  await step(25)
  assert.match(display(), /playing ·  · Mistral/)
  await step(140)
  assert.match(display(), /buffering/)
  writer.enqueue(body.subarray(57000))
  writer.close()
  await step(25)
  assert.match(display(), /playing/)
  await step(150)
  assert.match(display(), /ended/)
})
test('radio rejects invalid framing and HTTP errors without busy retries', async (t) => {
  let requests = 0
  const { ui, step, display } = await receiver(t, async () =>
    ++requests === 1 ? new Response('bad'.repeat(5000)) : new Response('missing', { status: 404 })
  )
  await step(15)
  assert.match(display(), /Expected an MP3 radio stream/)
  ui.click('Tune')
  await step(15)
  assert.match(display(), /HTTP 200/)
  assert.equal(requests, 2)
})
test('radio has explicit compiler errors and keeps offline programs free of the decoder', async (t) => {
  const dir = await scratch(t, '<template><p>Hello</p></template>')
  assert.equal(compile(dir).mp3, false)
  for (const [code, pattern] of [
    ['useRadio(1)', /useRadio/],
    ['useRadio().play()', /useRadio|Unsupported/]
  ]) {
    await fs.writeFile(
      path.join(dir, 'App.vue'),
      '<script setup>const a=' + code + '</script><template><p>Radio</p></template>'
    )
    assert.throws(() => compile(dir), pattern)
  }
})
