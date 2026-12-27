import test from 'node:test'
import http from 'node:http'
import fs from 'node:fs/promises'
import path from 'node:path'
import { machine } from '../src/qemu.js'
import { build } from '../src/build.js'
import { partSize } from '../src/media/parts.js'
import { openVM } from './ovmf.js'
import assert from 'node:assert/strict'
import { scratch } from './support.js'
import { makeReel } from './reel.js'
import { listen, boot } from './net-fixture.js'

function checkMarker(frame, screen, red) {
  const { x, y } = screen
  const sample = frame.rgb[(y + 22) * frame.w + x + 22]
  const r = sample >> 16,
    g = (sample >> 8) & 255
  assert.ok(red ? r > 170 && g < 100 : g > 170 && r < 100, 'marker pixel ' + sample.toString(16))
}

// No free box or missing data. Compare pixels rather than relying only
// on a counter changing after a seek on the application timeline.
test(
  'OVMF · decode the last 720p picture in a 5 GiB H.264 stream, then rewind',
  { timeout: 260000 },
  async (t) => {
    const movie = await makeReel(await scratch(t))
    let sent = 0
    const offsets = []
    const base = await listen(
      t,
      http.createServer((req, res) => {
        const range = /^bytes=(\d+)-(\d+)$/.exec(req.headers.range)
        if (!range) return res.writeHead(416).end()
        const offset = Number(range[1]),
          end = Math.min(movie.size - 1, Number(range[2]))
        if (offset > end || end - offset >= 1024 * 1024) return res.writeHead(416).end()
        const data = movie.read(offset, end - offset + 1)
        sent += data.length
        offsets.push(offset)
        res.writeHead(206, {
          'Content-Range': `bytes ${offset}-${end}/${movie.size}`,
          ETag: '"loop"',
          'Content-Length': data.length
        })
        res.end(data)
      })
    )
    const source = `<script setup>
    const movie=ref(null)
  </script>
  <template><main @keydown.e="movie.value.seekMs(movie.value.durationMs-1)" @keydown.r="movie.value.seekMs(0)">
    <h1>H.264 / 720p · {{ movie.sizeMiB }} MiB</h1>
    <video id="screen" ref="movie" controls width="640" height="360" src="${base}/reel.mp4"/>
    <p>Frame {{ movie.currentFrame }} / {{ movie.frameCount }} · {{ movie.durationMs }} ms</p>
    <p>{{ movie.bytesLoaded }} bytes · {{ movie.buffering ? 'Buffering' : 'Ready' }}</p>
    <p v-if="movie.error" class="bad">{{ movie.error }}</p>
    <div v-if="movie.ready && !movie.buffering && movie.currentFrame===0 && movie.frameCount===${movie.frames} && movie.durationMs===${movie.seconds * 1000}" class="first"/>
    <div v-if="movie.ready && !movie.buffering && movie.currentFrame===${movie.frames - 1}" class="last"/>
  </main></template>
  <style>
    main{background:#102336;color:white;align-items:center;justify-content:center;gap:12px}
    div{width:80px;height:12px}.first{background:#eeb965}.last{background:#76d3b9}.bad{background:#fa3121}
  </style>`
    const vm = await boot(t, source, 'reel', {}, 0x102336)
    const screen = vm.ui.id('screen')
    const expect = async (tag, color, red) => {
      const frame = await vm.until((f) => f.rgb.includes(color) || f.rgb.includes(0xfa3121), tag)
      await vm.capture('reel-' + tag, frame)
      assert.ok(frame.rgb.includes(color), JSON.stringify(offsets))
      checkMarker(frame, screen, red)
    }
    await expect('start', 0xeeb965, true)
    const time = performance.now()
    await vm.keys('e')
    await expect('end', 0x76d3b9, false)
    const seek = Math.round(performance.now() - time)
    assert.ok(offsets.some((offset) => offset >= 2 ** 32))
    await vm.keys('r')
    await expect('rewind', 0xeeb965, true)
    assert.ok(sent < 16 * 1024 ** 2)
    t.diagnostic(
      JSON.stringify({
        size: movie.size,
        seconds: movie.seconds,
        frames: movie.frames,
        seek,
        sent,
        requests: offsets.length
      })
    )
  }
)

// In contrast to the HTTP fixture, this local file is deliberately sparse.
// Keep full groups of pictures at every actual split imposed by the writer.
// The decoder must cross the split in order to reproduce the last picture.
test('OVMF · decode 720p H.264 across each 1 GiB part of a FAT32 movie', { timeout: 300000 }, async (t) => {
  const project = await scratch(t)
  const { read, prefix, group, size, seconds } = await makeReel(project)
  const file = await fs.open(path.join(project, 'wide.mp4'), 'wx')
  const stops = []
  try {
    await file.truncate(size)
    await file.write(read(0, prefix + group), 0, prefix + group, 0)
    for (let edge = partSize; edge < size; edge += partSize) {
      const second = Math.floor((edge - prefix) / group)
      const start = prefix + group * second
      await file.write(read(start, group), 0, group, start)
      stops.push(second)
    }
    await file.write(read(size - group, group), 0, group, size - group)
    stops.push(seconds - 1)
  } finally {
    await file.close()
  }
  assert.ok(stops.length >= 6)
  const targets = stops.map((sec, index) => ({
    key: 'abcdefgh'[index],
    at: (sec + 1) * 1000 - 1,
    frame: (sec + 1) * 24 - 1,
    color: 0xca7132 + index * 0x70259
  }))
  const app = `<script setup>const movie=ref(null)</script>
  <template><main ${targets.map((t) => `@keydown.${t.key}="movie.value.seekMs(${t.at})"`).join(' ')}>
    <h1>H.264 / 720p · FAT32 · {{movie.sizeMiB}} MiB</h1>
    <video id="screen" ref="movie" controls width="640" height="360" direct src="./wide.mp4"/>
    <p>Frame {{movie.currentFrame}} / {{movie.frameCount}}</p>
    <p v-if="movie.error" class="bad">{{movie.error}}</p>
    ${targets.map((t) => `<div v-if="movie.currentFrame===${t.frame}" style="background:#${t.color.toString(16)}"/>`).join('\n')}
  </main></template>
  <style>main{background:#102336;color:white;align-items:center;justify-content:center;gap:12px}
  div{width:80px;height:12px}.bad{background:#fa3121}</style>`
  await fs.writeFile(path.join(project, 'App.vue'), app)
  const { iso, assets } = await build(project)
  assert.equal(assets.length, Math.ceil(size / partSize) + 1)
  assert.ok(assets.at(-1).endsWith('.VFS'))
  const device = machine(iso, ['-display', 'none', '-qmp', 'stdio', '-monitor', 'none'], 'usb')
  const vm = await openVM(t, device, { project, background: 0x102336, name: 'split-h264', media: 'usb' })
  const screen = vm.ui.id('screen')
  checkMarker(vm.screen, screen, true)
  for (const { key, frame, color } of targets) {
    await vm.keys(key)
    const result = await vm.until((f) => f.rgb.includes(color) || f.rgb.includes(0xfa3121), 'frame ' + frame)
    assert.ok(result.rgb.includes(color))
    checkMarker(result, screen, false)
    if (key === 'd' || frame === seconds * 24 - 1) await vm.capture('split-h264-' + key, result)
  }
  t.diagnostic(JSON.stringify({ size, stops }))
})
