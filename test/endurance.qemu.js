// Opt-in long run. No time jumps or seeks. A full preceding interval
// is required on the server as well as an end-of-playback event in EFI.
import test from 'node:test'
import https from 'node:https'
import { setTimeout as delay } from 'node:timers/promises'
import assert from 'node:assert/strict'
import { scratch } from './support.js'
import { makeReel } from './reel.js'
import { listen, boot } from './net-fixture.js'

export function runEndurance(issue) {
  const small = process.argv.includes('--sample')
  test(
    'OVMF · play a 720p movie from start to finish over authenticated HTTPS',
    { timeout: (small ? 600 : 43200) * 1000 },
    async (t) => {
      const certs = await issue(t)
      const movie = await makeReel(await scratch(t), small ? 40 : undefined)
      const page = 256 * 1024
      const coverage = new Uint8Array(Math.ceil(movie.size / page))
      let requests = 0,
        sent = 0,
        unique = 0,
        through = 0
      let firstRequest = 0,
        lastActivity = performance.now()
      const start = lastActivity
      const elapsed = () => Math.round((performance.now() - start) / 1000)
      const report = () =>
        JSON.stringify({
          seconds: elapsed(),
          fromFirstRequest: firstRequest ? elapsed() - firstRequest : 0,
          duration: movie.seconds,
          size: movie.size,
          sent,
          unique,
          through: Math.min(through * page, movie.size),
          requests
        })
      const base = await listen(
        t,
        https.createServer(certs.main, (req, res) => {
          const range = /^bytes=(\d+)-(\d+)$/.exec(req.headers.range)
          if (
            !range ||
            req.url !== '/loop.mp4' ||
            req.method !== 'GET' ||
            (requests && req.headers['if-range'] !== '"movie"')
          )
            return res.writeHead(416).end()
          const first = Number(range[1]),
            last = Math.min(movie.size - 1, Number(range[2]))
          if (
            first % page ||
            last < first ||
            last - first >= 4 * 1024 * 1024 ||
            ((last + 1) % page && last + 1 !== movie.size)
          )
            return res.writeHead(416).end()
          const bytes = movie.read(first, last - first + 1)
          if (!requests) firstRequest = elapsed()
          ++requests
          sent += bytes.length
          for (let i = first; i <= last; i += page) {
            if (!coverage[i / page]) unique += Math.min(movie.size - i, page)
            coverage[i / page] = 1
          }
          while (coverage[through]) ++through
          lastActivity = performance.now()
          res.writeHead(206, {
            'Content-Range': `bytes ${first}-${last}/${movie.size}`,
            ETag: '"movie"',
            'Content-Length': bytes.length
          })
          res.end(bytes)
        })
      )
      const app = `<script setup>
   const movie=ref(null)
   const link=useNetwork()
   </script>
   <template><main>
     <h1>VueFI · HTTPS · 720p</h1>
     <video id="screen" ref="movie" autoplay width="640" height="360" src="${base.replace('http:', 'https:')}/loop.mp4"/>
     <p>Frame {{ movie.currentFrame }} / {{ movie.frameCount }} · {{ movie.currentTime }} / {{ movie.duration }} s</p>
     <p>{{ movie.loadedMiB }} / {{ movie.sizeMiB }} MiB · {{ movie.bufferedBytes / 1024 }} KiB cached · {{ link.requests }} requests</p>
     <p v-if="movie.error" class="bad">{{ movie.error }}</p>
     <div v-if="movie.ended && movie.currentFrame===${movie.frames - 1} && movie.progress===100 && movie.bufferedBytes<=33554432" class="end"/>
     <div v-if="movie.ended && (movie.currentFrame!==${movie.frames - 1} || movie.progress!==100 || movie.bufferedBytes>33554432)" class="bad"/>
   </main></template>
   <style>
   main{background:#102336;color:white;align-items:center;justify-content:center;gap:12px}
   div{width:80px;height:12px}.end{background:#76d3b9}.bad{background:#fa3121}
   </style>`
      const vm = await boot(t, app, 'endurance', { timeout: 30000, ca: 'trust.pem' }, 0x102336, certs.ca)
      const screen = vm.ui.id('screen')
      let section = -1
      for (;;) {
        await delay(small ? 1000 : 5000)
        const frame = await vm.shot()
        if (frame.rgb.includes(0xfa3121) || performance.now() - lastActivity > 240000) {
          await vm.capture('endurance-failure', frame)
          assert.fail(report())
        }
        if (frame.rgb.includes(0x76d3b9)) {
          await vm.capture('endurance-end', frame)
          const sample = frame.rgb[(screen.y + 22) * frame.w + screen.x + 22]
          assert.ok(sample >> 16 < 100 && ((sample >> 8) & 255) > 170, 'last frame marker')
          break
        }
        const next = Math.floor(unique / (small ? 8 * 1024 * 1024 : 32 * 1024 * 1024))
        if (next !== section) {
          section = next
          console.log(report())
          if (small || section % 16 === 0) await vm.capture('endurance-' + section, frame)
        }
      }
      t.diagnostic(report())
      assert.equal(unique, movie.size)
      assert.ok(coverage.every((x) => x === 1))
      assert.ok(sent <= movie.size * 1.1)
      assert.ok(requests < movie.size / (1024 * 1024), 'TLS requests not coalesced')
    }
  )
}
