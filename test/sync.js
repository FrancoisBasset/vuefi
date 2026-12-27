// Separate from CI because QMP polling and wall-clock measurements depend
// on host load. Only guest pixels and the virtual sound card are observed.
import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import fs from 'node:fs/promises'
import { setTimeout as delay } from 'node:timers/promises'
import { build } from '../src/build.js'
import { machine } from '../src/qemu.js'
import { example, scratch } from './support.js'
import { openVM } from './ovmf.js'

function audible(wav) {
  const offset = wav.indexOf('data') + 8
  assert.ok(wav.toString('ascii', 0, 4) === 'RIFF' && offset >= 44)
  assert.equal(wav.readUInt16LE(22), 2)
  assert.equal(wav.readUInt16LE(34), 16)
  const rate = wav.readUInt32LE(24)
  assert.equal(rate, 48000)
  const clicks = []
  let previous = -Infinity
  for (let i = offset; i + 3 < wav.length; i += 4) {
    const l = Math.abs(wav.readInt16LE(i)),
      r = Math.abs(wav.readInt16LE(i + 2))
    if (Math.max(l, r) < 1000) continue
    const ms = ((i - offset) / 4 / rate) * 1000
    if (ms - previous > 300) clicks.push({ ms, right: r > l })
    previous = ms
  }
  return clicks
}

// The first image is already illuminated before playback. Start from the
// next flash and bracket each leading edge with two consecutive screenshots.
async function visible({ ui, keys, shot }) {
  const { x, y, w, h } = ui.id('card')
  assert.deepEqual([w, h], [384, 216])
  const flashes = []
  let lastDark
  await keys('v')
  const deadline = performance.now() + 22000
  while (flashes.length < 12 && performance.now() < deadline) {
    const start = performance.now()
    const frame = await shot()
    const end = performance.now()
    // Look for both signals on the same scanline. A capture can land
    // between two transfers of different rows to the display.
    const at = (col) => frame.rgb[(y + 108) * frame.w + x + col]
    const lit = at(156) >> 16 > 180
    if (!lit) lastDark = start
    else if (lastDark !== undefined) {
      // The active bar is red. Its five neighbors are black during a flash.
      const index = (flashes.length + 1) % 6
      const bar = [0, 1, 2, 3, 4, 5].find((i) => {
        const color = at(172 + i * 8)
        return color >> 16 > 180 && (color & 255) < 120
      })
      assert.equal(
        bar,
        index,
        `expected bar ${index}, saw ${bar} at flash ${flashes.length + 1}. Retry with other VMs stopped.`
      )
      flashes.push({ ms: (lastDark + end) / 2, bracket: end - lastDark })
      lastDark = undefined
    }
    await delay(Math.max(1, 25 - (performance.now() - start)))
  }
  assert.equal(flashes.length, 12, 'expected twelve flashes over two loops')
  await delay(400)
  return flashes
}

function compare(t, flashes, clicks) {
  assert.ok(clicks.length >= flashes.length + 1, 'missing audio pulses')
  for (let i = 0; i <= flashes.length; i++)
    assert.equal(clicks[i].right, i % 2 === 1, 'wrong channel at second ' + i)
  const video = flashes.map((f) => f.ms - flashes[0].ms)
  const sound = flashes.map((_, i) => clicks[i + 1].ms - clicks[1].ms)
  const drift = video.map((ms, i) => Math.abs(ms - sound[i]))
  const bracket = Math.max(...flashes.map((f) => f.bracket))
  t.diagnostic('12 flashes and 12 alternating pulses · first to last in ms')
  t.diagnostic(
    `QMP ${video.at(-1).toFixed(1)} · WAV ${sound.at(-1).toFixed(1)}` +
      ` · max relative drift ${Math.max(...drift).toFixed(1)} · widest sampling bracket ${bracket.toFixed(1)}`
  )
}

test('Signal check · two complete loops in UEFI', { timeout: 180000 }, async (t) => {
  const project = await scratch(t)
  await fs.cp(example('testcard'), project, { recursive: true, filter: (f) => path.basename(f) !== 'dist' })
  const iso = process.argv[2] ? path.resolve(process.argv[2]) : (await build(project)).iso
  for (const [name, pointing] of [
    ['HD Audio', 'hda'],
    ['AC97', 'audio']
  ]) {
    await t.test(name, async (t) => {
      const vm = machine(iso, ['-display', 'none', '-qmp', 'stdio', '-monitor', 'none'], 'cdrom')
      const app = await openVM(t, vm, {
        name: 'clock-' + pointing,
        background: 0xe6e5dc,
        media: 'cdrom',
        project,
        pointing
      })
      const flashes = await visible(app)
      compare(t, flashes, audible(await app.sound()))
    })
  }
})
