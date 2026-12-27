import test from 'node:test'
import fs from 'node:fs/promises'
import path from 'node:path'
import assert from 'node:assert/strict'
import { makeLoop, signal } from './loops.js'
import { preview, scratch } from './support.js'

function samples(app, frames, offset = 0) {
  const ptr = app.pcm(frames, offset)
  assert.ok(ptr)
  return new Int16Array(app.memory.buffer, ptr, frames * 2)
}
for (const mode of ['file', 'embedded', 'external'])
  test('sample-exact stereo loops stay in phase across timer and block boundaries · ' + mode, async (t) => {
    const dir = await scratch(t)
    await makeLoop(dir, mode)
    const ui = await preview(dir, 400, 300)
    const data = signal()
    const { app } = ui
    let pos = 0
    function compare(offset = 0) {
      const pcm = samples(app, 1024, offset)
      for (let i = 0; i < pcm.length; i++) {
        const sample = (pos + offset + (i >> 1)) % 80
        assert.equal(
          pcm[i],
          data.readInt16LE(44 + 4 * sample + 2 * (i & 1)),
          'source frame ' + sample + ', output sample ' + i
        )
      }
    }
    compare()
    for (const delta of [1, 2, 17, 20, 131, 229, 83]) {
      app.advance(delta)
      pos += delta * 48
      compare()
      compare(41)
    }
    ui.click('Toggle')
    app.advance(43)
    assert.equal(app.pcm(10, 0), 0)
    ui.click('Toggle')
    compare()
    ui.click('Seek')
    pos = 48
    compare()
    ui.click('Once')
    const tail = samples(app, 128)
    assert.ok(tail.slice(0, 64).some((v) => v !== 0))
    assert.ok(tail.slice(64).every((v) => v === 0))
    app.advance(1)
    assert.ok(ui.find('Paused at 100'))
  })

test('changing playback speed preserves the fractional sample on both sides of a loop', async (t) => {
  const dir = await scratch(t)
  const count = 139,
    data = signal(count)
  await makeLoop(dir, 'embedded', count)
  const ui = await preview(dir, 400, 300)
  let phase = 0
  for (const [button, rate] of [
    ['Fast', 133],
    ['Slow', 25],
    ['Fast', 133]
  ]) {
    ui.click(button)
    for (const delta of [37, 7, 253, 148, 5]) {
      ui.app.advance(delta)
      phase = (phase + delta * 48 * rate) % (count * 100)
      const pcm = samples(ui.app, 4096, 29)
      for (let i = 0; i < pcm.length; i++) {
        const at = (phase + (29 + (i >> 1)) * rate) % (count * 100)
        const first = Math.floor(at / 100)
        const channel = 44 + 2 * (i & 1)
        const a = data.readInt16LE(channel + first * 4)
        const b = data.readInt16LE(channel + ((first + 1) % count) * 4)
        const fraction = at % 100
        assert.equal(pcm[i], Math.trunc((a * (100 - fraction) + b * fraction) / 100) || 0)
      }
    }
  }
})

test('raw 44.1 kHz PCM keeps the source phase instead of inserting a silent frame at the seam', async (t) => {
  const dir = await scratch(t)
  // 147 samples at 44.1 kHz last 160 samples in the mixer. The last
  // interpolation includes the first frame from the following cycle.
  await makeLoop(dir, 'file', 147, 44100)
  const ui = await preview(dir, 400, 300)
  ui.click('Fast')
  ui.app.advance(317)
  const out = samples(ui.app, 4096, 109)
  for (let i = 0; i < 4096; i++) {
    const phase = ((317 * 48 + 109 + i) * 133) % 16000
    const a = (phase / 16000) * 2 * Math.PI
    assert.ok(Math.abs(out[2 * i] - 10000 * Math.sin(a)) <= 4)
    assert.ok(Math.abs(out[2 * i + 1] - 8000 * Math.cos(a)) <= 4)
  }
})

test('stereo balance scales each voice before mixing and reports changes through refs and events', async (t) => {
  const dir = await scratch(t)
  await makeLoop(dir)
  const ui = await preview(dir, 560, 500)
  const all = samples(ui.app, 480).slice()
  for (const [name, channel, position] of [
    ['Left', 0, -100],
    ['Right', 1, 100]
  ]) {
    ui.click(name)
    assert.ok(ui.find('Balance ' + position + ' / ' + position))
    const out = samples(ui.app, 480)
    for (let i = 0; i < out.length; i++) assert.equal(out[i], (i & 1) === channel ? all[i] : 0)
  }
  await fs.writeFile(
    path.join(dir, 'App.vue'),
    `<script setup>
    const pan=ref(-50)
  </script>
  <template><main>
    <audio src="./loop.wav" :balance="pan" autoplay loop volume="40"/>
    <audio src="./loop.wav" balance="100" autoplay loop volume="10"/>
    <button @click="pan=200">Right</button>
  </main></template>`
  )
  const mix = await preview(dir)
  for (const gains of [
    [40, 30],
    [0, 50]
  ]) {
    const out = samples(mix.app, 480)
    for (let i = 0; i < out.length; i++) assert.equal(out[i], Math.trunc((all[i] * gains[i & 1]) / 100) || 0)
    mix.click('Right')
  }
})

test('fractional source periods interpolate into the next cycle for direct PCM', async (t) => {
  const dir = await scratch(t)
  const count = 139,
    rate = 22050
  const data = signal(count, rate)
  await makeLoop(dir, 'file', count, rate)
  const ui = await preview(dir, 400, 300)
  const period = Math.ceil((count * 4800000) / rate)
  const pcm = samples(ui.app, 4096)
  let seams = 0
  for (let i = 0; i < 4096; i++) {
    const at = (((i * 100) % period) * rate) / 4800000
    const index = Math.floor(at),
      f = at - index
    if (index === count - 1) seams++
    for (let j = 0; j < 2; j++) {
      const channel = 44 + 2 * j
      const a = data.readInt16LE(channel + index * 4)
      const b = data.readInt16LE(channel + ((index + 1) % count) * 4)
      assert.ok(Math.abs((1 - f) * a + f * b - pcm[2 * i + j]) < 2, 'sample ' + i + ' at ' + at)
    }
  }
  assert.ok(seams > 12)
})
