import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import test from 'node:test'
import { compile } from '../src/compiler/index.js'
import { peakIndex } from '../src/media/convert.js'
import { signal } from './loops.js'
import { scratch, preview } from './support.js'

test('peak index includes both stereo extremes and the silent tail of longer pictures', () => {
  const data = Buffer.alloc(2400 * 4 + 128, 255)
  data.fill(0, 0, 2400 * 4)
  data.writeInt16LE(-32768, 0)
  data.writeInt16LE(32767, 2399 * 4 + 2)
  const peaks = peakIndex({ data, samples: 2400, offsets: [9600] }, 10)
  assert.equal(peaks.length, 8192)
  assert.equal(peaks[0], 100)
  assert.equal(peaks[4095], 100)
  assert.ok(peaks.slice(1, 4095).every((n) => !n))
  assert.ok(peaks.slice(4096).every((n) => !n))
})

test('paused and muted players expose the original channels, with selective indexes and reactive sources', async (t) => {
  const dir = await scratch(
    t,
    `<script setup>
    const track=ref(null)
    const flip=ref(false)
    const i=ref(0)
    const left=computed(()=>track.value.peakAt(i.value,4,'left'))
  </script>
  <template><main>
    <p>Left {{left}}</p>
    <audio src="./other.wav" />
    <audio ref="track" storage="external" :src="flip?'./b.wav':'./a.wav'" volume="1" muted/>
    <p>Right {{track.peakAt(i,4,'right')}}</p>
    <p>Max {{track.peakAt(i,4)}}</p>
    <p>All {{track.peakAt(0,1,'both')}}</p>
    <button @click="i++">Next</button><button @click="flip=!flip">Swap</button>
    <button @click="track.play()">Play</button>
  </main></template>`
  )
  for (const name of ['other', 'a', 'b']) {
    const b = signal(4800)
    b.fill(0, 44)
    b.writeInt16LE(name === 'b' ? 0 : -8192, 44)
    b.writeInt16LE(16384, 46)
    b.writeInt16LE(name === 'b' ? 24576 : 0, 44 + 4 * 1200)
    b.writeInt16LE(-32768, 44 + 4 * 4799 + 2)
    await fs.writeFile(path.join(dir, name + '.wav'), b)
  }
  const clips = [...compile(dir).clips.values()]
  assert.deepEqual(
    clips.map((c) => !!c.peaks),
    [false, true, true]
  )
  const ui = await preview(dir)
  const check = (...labels) => labels.forEach((label) => assert.ok(ui.find(label), ui.texts()))
  check('Left 25', 'Right 50', 'Max 50', 'All 100')
  ui.click('Next')
  check('Left 0', 'Right 0', 'Max 0')
  ui.click('Swap')
  check('Left 75', 'Right 0', 'Max 75')
  ui.click('Play')
  ui.app.advance(32)
  check('Left 75', 'Right 0', 'Max 75')
  ui.click('Next')
  ui.click('Next')
  check('Left 0', 'Right 100', 'Max 100')
  ui.click('Next')
  assert.match(ui.fault(), /zero-based column/)
})

test('a repeated player returns its own embedded peaks even after reordering', async (t) => {
  const dir = await scratch(
    t,
    `<script setup>
  const deck=ref([])
  const items=reactive(['a','b'])
  </script><template><main>
    <button @click="items.reverse()">Flip</button>
    <div v-for="name in items" :key="name">
      <audio ref="deck" storage="embedded" :src="name==='a'?'./a.wav':'./b.wav'"/>
    </div>
    <p v-if="deck.length === 2">{{deck.value[0].peakAt(0,1)}} / {{deck.value[1].peakAt(0,1)}}</p>
  </main></template>`
  )
  const a = signal(80)
  await fs.writeFile(path.join(dir, 'a.wav'), a)
  a.writeInt16LE(32767, 48)
  await fs.writeFile(path.join(dir, 'b.wav'), a)
  const ui = await preview(dir)
  assert.ok(ui.find('31 / 100'), ui.texts())
  ui.click('Flip')
  assert.ok(ui.find('100 / 31'), ui.texts())
})

test('peakAt checks its ref, arguments, channels and column count', async (t) => {
  const dir = await scratch(t)
  await fs.writeFile(path.join(dir, 'pulse.wav'), signal())
  for (const [args, expected, src] of [
    ['0', /peakAt\(column/],
    ['0,4097', /4096/],
    ['0,0', /4096/],
    ["0,1,'centre'", /peakAt\(column/],
    ["0,'2'", /Expected number/],
    ['0,1', /at runtime/, `:file="'test'"`]
  ]) {
    await fs.writeFile(
      path.join(dir, 'App.vue'),
      `<script setup>const a=ref(null)</script><template><main><audio ref="a" ${src || 'src="./pulse.wav"'}/><p>{{a.peakAt(${args})}}</p></main></template>`
    )
    assert.throws(() => compile(dir), expected)
  }
  await fs.writeFile(path.join(dir, 'App.vue'), '<template><audio src="./pulse.wav" controls /></template>')
  assert.match(compile(dir).body, /#define USE_WAVEFORM 0/)
})
