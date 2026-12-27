// Run separately from the functional tests to avoid measuring the compiler
// and several other VMs contending with the timed guest on a CI host.
import test from 'node:test'
import fs from 'node:fs/promises'
import path from 'node:path'
import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'
import { machine } from '../src/qemu.js'
import { build, inspectEFI } from '../src/build.js'
import { scratch, example } from './support.js'
import { openVM } from './ovmf.js'
import { makeHD, ffmpeg } from './film.js'

function measurements({ rgb, w }) {
  const values = [0xe7fa79, 0xa7ef89, 0xffad95, 0x83d6fe, 0xcf83fe].map((color) => {
    const i = rgb.indexOf(color)
    assert.ok(i >= 0, 'missing result bar #' + color.toString(16))
    let width = 0
    while (width < w && rgb[i + width] === color) width++
    return width
  })
  const [frames, centiseconds, peak, free, pictures] = values
  assert.ok(frames > 0 && centiseconds >= 400 && peak > 0 && free > 0)
  return `${((100 * frames) / centiseconds).toFixed(1)} callbacks/s   ${peak} ms peak   ${free} MiB free   ${((100 * (pictures - 1)) / centiseconds).toFixed(1)} video frame changes/s`
}

test(
  'Frame delivery in QEMU TCG and render cost in the standalone WebAssembly preview',
  { timeout: 120000 },
  async (t) => {
    const project = await scratch(t)
    let source = await fs.readFile(new URL('./fixtures/performance.vue', import.meta.url), 'utf8')
    if (['avc', 'cove-vfm'].includes(process.env.VUEFI_BENCH_VIDEO)) {
      const mode = process.env.VUEFI_BENCH_VIDEO
      await fs.copyFile(path.join(example('library'), 'cove.mp4'), path.join(project, 'cove.mp4'))
      if (mode === 'avc') {
        source = source
          .replace('<h1>Refresh rate', '<link rel="attachment" href="./cove.mp4"/><h1>Refresh rate')
          .replace('src="./flight.mp4"', `:file="'\\\\EFI\\\\COVE.MP4'" formats="mp4"`)
      } else
        source = source.replace(
          'src="./flight.mp4"',
          'src="./cove.mp4" storage="external" compression="jpeg"'
        )
      t.diagnostic('384 × 216, 24 fps external, Cove · ' + mode)
    } else if (['adaptive', 'jpeg'].includes(process.env.VUEFI_BENCH_VIDEO)) {
      const mode = process.env.VUEFI_BENCH_VIDEO
      await ffmpeg(project, [
        '-f',
        'lavfi',
        '-i',
        'mandelbrot=s=480x270:r=24',
        '-t',
        '4',
        '-threads',
        '1',
        '-c:v',
        'png',
        'detail.mov'
      ])
      source = source.replace(
        'src="./flight.mp4"',
        'src="./detail.mov" storage="external" compression="' + mode + '"'
      )
      t.diagnostic('480 × 270, 24 fps external, Mandelbrot · ' + mode)
    } else if (process.env.VUEFI_BENCH_HD === '1') {
      await makeHD(project)
      source = source.replace('src="./flight.mp4"', 'src="./hd.mov" quality="hd" fps="30" storage="external"')
      t.diagnostic('1280 × 720, 30 fps external, moving square')
    } else await fs.copyFile(path.join(example('cinema'), 'flight.mp4'), path.join(project, 'flight.mp4'))
    const fade = process.env.VUEFI_BENCH_FADE === '1'
    if (fade) {
      source = source.replace('<section>', '<section style="opacity: 0.5">')
      t.diagnostic('Group opacity 50% on film and drawings')
    }
    await fs.writeFile(path.join(project, 'App.vue'), source)
    const counter = await build(example('counter'), { write: false, iso: false })
    const benchmark = await build(project)
    for (const [label, { data }] of [
      ['counter', counter],
      ['benchmark', benchmark]
    ]) {
      inspectEFI(data)
      const memory = data.readUInt32LE(data.readUInt32LE(60) + 24 + 56)
      t.diagnostic(`${label}: ${data.length} bytes on disk / ${memory} bytes PE SizeOfImage`)
    }
    const { iso } = benchmark
    const vm = machine(iso, ['-display', 'none', '-qmp', 'stdio', '-monitor', 'none'], 'cdrom')
    const { ui, keys, until, capture, screen, command } = await openVM(t, vm, {
      name: 'performance',
      background: 0x101520,
      media: 'cdrom',
      project
    })
    t.diagnostic(`${screen.w} × ${screen.h}, 256 MiB, OVMF, no audio device`)
    for (const [key, name] of [
      ['f1', 'counter'],
      ['f2', 'film'],
      ['f3', 'paths'],
      ['f4', 'film+paths']
    ]) {
      await keys(key)
      await until((f) => !f.rgb.includes(0xe7fa79), 'warm-up for ' + name)
      await delay(4300)
      const frame = await until((f) => f.rgb.includes(0x83d6fe), name + ' results')
      if (name.includes('paths'))
        assert.ok(frame.rgb.includes(fade ? 0x497666 : 0x82d8ac), 'bound SVG missing')
      if (name.includes('film'))
        assert.ok(frame.rgb.filter((c) => c === 0xcf83fe).length > 4, 'film did not advance')
      await capture('bench-' + name, frame)
      t.diagnostic(`EFI ${name}: ${measurements(frame)}`)
    }
    await command('stop')
    for (const [key, name] of [
      [65547, 'counter'],
      [65548, 'film'],
      [65549, 'paths'],
      [65550, 'film+paths']
    ]) {
      ui.app.key(key)
      for (let i = 0; i < 30; i++) ui.app.advance(20)
      const timings = []
      for (let i = 0; i < 180; i++) {
        const before = performance.now()
        ui.app.advance(20)
        timings.push(performance.now() - before)
      }
      assert.equal(ui.fault(), '')
      timings.sort((a, b) => a - b)
      t.diagnostic(
        `WASM ${name}: median ${timings[90].toFixed(2)} ms / p95 ${timings[170].toFixed(2)} ms per advance(20)`
      )
    }
  }
)
