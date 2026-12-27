import test from 'node:test'
import fs from 'node:fs/promises'
import path from 'node:path'
import http from 'node:http'
import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'
import { scratch, example } from './support.js'
import { listen, boot, press } from './net-fixture.js'
import { makeLargeFilm, makeDenseMovie } from './large-film.js'
import { demoServer } from '../src/dev/demo.js'
import { pollRequests, closeRequests } from '../src/dev/network.js'

test(
  'OVMF · seek and play both tracks across 4 GiB over HTTP, with a delayed range',
  { timeout: 140000 },
  async (t) => {
    const dir = await scratch(t)
    const size = 2 ** 32 + 425000
    const file = await makeLargeFilm(dir, size)
    const reader = await fs.open(file, 'r')
    t.after(() => reader.close())
    const requests = []
    let transferred = 0
    let resume
    const base = await listen(
      t,
      http.createServer(async (req, res) => {
        const [, a, b] = /^bytes=(\d+)-(\d+)$/.exec(req.headers.range)
        const start = Number(a),
          end = Math.min(size - 1, Number(b))
        requests.push([start, end, req.headers['if-range']])
        const data = Buffer.alloc(end - start + 1)
        await reader.read(data, 0, data.length, start)
        if (start >= 2 ** 32 && !resume)
          await new Promise((resolve) => {
            resume = resolve
          })
        transferred += data.length
        res.writeHead(206, {
          'Content-Range': `bytes ${start}-${end}/${size}`,
          ETag: '"original"',
          'Content-Length': data.length
        })
        res.end(data)
      })
    )
    const source = `<script setup>
 const v=ref(null)
 const taps=ref(0)
 </script>
 <template><main @keydown.s="v.value.seekMs(9000)" @keydown.a="v.value.seekMs(1000)" @keydown.b="v.value.play()" @keydown.t="taps++">
 <h1>Online · {{ v.sizeMiB }} MiB</h1>
 <video controls ref="v" src="${base}/wide.mp4" width="640" height="360"/>
 <p>Frame {{ v.currentFrame }} / {{ v.frameCount }} · {{ v.currentTimeMs }} ms</p>
 <p>{{ v.bytesLoaded }} bytes · {{ v.buffering ? 'Buffering' : 'Ready' }}</p>
 <p v-if="v.error" class="error">{{ v.error }}</p>
 <div v-if="v.ready && v.currentFrame===0 && v.sizeMiB===4096 && v.totalBytes===-1" class="first"/>
 <div v-if="v.buffering && v.currentTimeMs===9000 && taps===1" class="wait"/>
 <div v-if="v.ready && v.currentFrame===216" class="later"/>
 <div v-if="v.ready && v.currentFrame===24" class="early"/>
 <div v-if="v.playing && v.currentTimeMs>1200 && !v.buffering" class="active"/>
 </main></template>
 <style>
 main{background:#102336;color:white;align-items:center;justify-content:center;gap:12px}
 .error{background:#fa3121} div{width:88px;height:12px}
 .first{background:#ffbb99}.wait{background:#c484f3}
 .later{background:#eecc45} .early{background:#61d9af} .active{background:#4087f9}
 </style>`
    const vm = await boot(t, source, 'http-large', {}, 0x102336, undefined, 'hda')
    async function expect(color, name) {
      const f = await vm.until((f) => f.rgb.includes(color) || f.rgb.includes(0xfa3121), name)
      await vm.capture(name, f)
      assert.ok(f.rgb.includes(color), JSON.stringify(requests))
      return f
    }
    await expect(0xffbb99, 'http-start')
    await vm.keys('s')
    await vm.keys('t')
    await expect(0xc484f3, 'http-buffering')
    for (let i = 0; i < 60 && !resume; i++) await delay(100)
    assert.ok(resume, JSON.stringify(requests))
    resume()
    await expect(0xeecc45, 'http-later')
    await vm.keys('a')
    await expect(0x61d9af, 'http-earlier')
    await vm.keys('b')
    await expect(0x4087f9, 'http-playing')
    await delay(800)
    const wav = await vm.sound()
    let nonzero = 0
    for (let i = 44; i < wav.length - 1; i += 2) if (Math.abs(wav.readInt16LE(i)) > 50) nonzero++
    t.diagnostic(JSON.stringify({ requests, transferred, nonzero }))
    assert.ok(nonzero > 5000)
    assert.ok(requests.some(([start]) => start >= 2 ** 32))
    assert.ok(requests.slice(1).every((r) => r[2] === '"original"'))
    assert.ok(transferred < 2 ** 21)
  }
)

test(
  'OVMF + preview · select a film from JSON with two remote thumbnails and play indexed MP4',
  { timeout: 140000 },
  async (t) => {
    const log = []
    const demo = await demoServer(0, (line) => log.push(line))
    t.after(() => demo.close())
    const source = (await fs.readFile(path.join(example('streaming'), 'App.vue'), 'utf8'))
      .replaceAll(':8181', ':' + demo.port)
      .replace(
        '</article>',
        `
  <div v-if="!url && videos.length===2" style="width:28px;height:7px;background:#a4f5c2"/>
  <div v-if="url!=='' && film.playing && !film.buffering && film.currentTimeMs>800 && film.frameCount===288" style="width:28px;height:7px;background:#a2e8ff"/>
  <div v-if="error!=='' || (url!=='' && film.error!=='')" style="width:28px;height:7px;background:#decade"/>
 </article>`
      )
    const vm = await boot(t, source, 'streaming', {}, 0x161623, undefined, 'ich9')
    const { ui } = vm
    ui.app.advance(20)
    const load = ui.id('load')
    ui.tap('load')
    for (let i = 0; i < 75; i++) {
      ui.app.advance(20)
      pollRequests(ui.app)
      await delay(10)
      if (i >= 15 && log.length === 3) break
    }
    assert.ok(ui.find('Cove'), ui.texts())
    assert.deepEqual(log.splice(0).sort(), ['GET /videos', 'GET /lagoon.png', 'GET /lunar.png'].sort())
    const item = ui.id('item0')
    ui.tap('item0')
    for (let i = 0; i < 120; i++) {
      ui.app.advance(20)
      pollRequests(ui.app)
      await delay(10)
      if (ui.texts().join('').includes('1 / 12 s')) break
    }
    assert.ok(ui.find('Playing · 1 / 12 s'), ui.texts())
    closeRequests(ui.app)
    assert.ok(log.splice(0).includes('GET /cove.mp4'))
    await press(vm, load)
    await vm.until((f) => f.rgb.includes(0xa4f5c2) && log.length >= 3, 'two thumbnails')
    await delay(500)
    await vm.capture('film-list')
    await press(vm, item)
    const frame = await vm.until(
      (f) => f.rgb.includes(0xa2e8ff) || f.rgb.includes(0xdecade),
      'playing a selected film'
    )
    await vm.capture('film-playing', frame)
    assert.ok(frame.rgb.includes(0xa2e8ff), JSON.stringify(log))
    const wav = await vm.sound()
    let nonzero = 0
    for (let i = 44; i < wav.length - 1; i += 2) if (Math.abs(wav.readInt16LE(i)) > 50) nonzero++
    assert.ok(nonzero > 5000)
    assert.ok(log.includes('GET /cove.mp4'))
    assert.ok(!log.includes('GET /signal.mp4'))
  }
)

if (process.argv.includes('--volume'))
  test(
    'OVMF · start playback and reach the last JPEG in a 1 GiB MOV over HTTP',
    { timeout: 180000 },
    async (t) => {
      const dir = await scratch(t)
      const stat = await fs.statfs(dir)
      assert.ok(stat.bavail * stat.bsize > 1600 * 1024 ** 2, 'Allow 1.6 GiB free in the temporary directory')
      const {
        filename,
        info: { size },
        loops
      } = await makeDenseMovie(dir)
      const file = await fs.open(filename, 'r')
      t.after(() => file.close())
      const requests = []
      let transferred = 0
      const base = await listen(
        t,
        http.createServer(async (req, res) => {
          const [, a, b] = /^bytes=(\d+)-(\d+)$/.exec(req.headers.range)
          const start = Number(a),
            end = Math.min(size - 1, Number(b))
          const data = Buffer.alloc(end - start + 1)
          await file.read(data, 0, data.length, start)
          requests.push(start)
          transferred += data.length
          res.writeHead(206, {
            'Content-Range': `bytes ${start}-${end}/${size}`,
            ETag: '"original"',
            'Content-Length': data.length
          })
          res.end(data)
        })
      )
      const source = `<script setup>
 const v=ref(null)
 const waits=ref(0)
 </script>
 <template><main @keydown.e="v.value.pause();v.value.seekMs(v.value.durationMs-20)">
 <h1>One GiB / Network</h1>
 <video ref="v" src="${base}/film.mov" controls autoplay @buffering="waits++"/>
 <p>Frame {{ v.currentFrame }} / {{ v.frameCount }} · {{ v.durationMs }} ms</p>
 <p>{{ v.bytesLoaded }} bytes · {{ waits }} waits</p>
 <p v-if="v.error" class="error">{{ v.error }}</p>
 <div v-if="v.ready && v.currentFrame>40 && v.frameCount===${loops * 25}" class="first"/>
 <div v-if="v.ready && v.currentFrame===v.frameCount-1" class="end"/>
 </main></template>
 <style>
 main{background:#102336;color:white;align-items:center;justify-content:center;gap:12px}
 video{width:640px;height:360px}.error{background:#fa3121} div{width:88px;height:12px}
 .first{background:#ffbb99}.end{background:#61d9af}
 </style>`
      const vm = await boot(t, source, 'http-dense', {}, 0x102336)
      const start = performance.now()
      const playing = await vm.until(
        (f) => f.rgb.includes(0xffbb99) || f.rgb.includes(0xfa3121),
        'continuous JPEG playback'
      )
      await vm.capture('http-dense-playing', playing)
      assert.ok(!playing.rgb.includes(0xfa3121))
      const elapsed = Math.round(performance.now() - start)
      const now = performance.now()
      await vm.keys('e')
      const final = await vm.until(
        (f) => f.rgb.includes(0x61d9af) || f.rgb.includes(0xfa3121),
        'remote MOV last frame'
      )
      const seek = Math.round(performance.now() - now)
      await vm.capture('http-dense-end', final)
      assert.ok(!final.rgb.includes(0xfa3121))
      assert.ok(transferred < 24 * 1024 * 1024)
      t.diagnostic(JSON.stringify({ size, loops, transferred, requests: requests.length, elapsed, seek }))
    }
  )
