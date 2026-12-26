import fs from 'node:fs/promises'
import path from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import { convert, identify, packMedia } from '../src/media/convert.js'
import { frameEncoder, frameTypes, maxChain } from '../src/media/frames.js'
import { scratch, preview } from './support.js'
import { makePhrases, pixels } from './phrases.js'

test('VFM2 directory bounds temporal chains and collapses duplicates even at a key frame boundary', async (t) => {
  const dir = await scratch(t)
  await makePhrases(dir)
  const media = identify(path.join(dir, 'motion.mov'), true, { fps: 25 })
  const clip = await convert(media)
  const data = packMedia(media, clip)
  assert.equal(data.toString('ascii', 0, 4), 'VFM2')
  assert.equal(clip.offsets.length, 50)
  let depth = 0,
    max = 0,
    repeated = 0
  for (let i = 0; i < 50; i++) {
    const entry = data.readUInt32LE(32 + 4 * i)
    assert.equal(entry, clip.offsets[i])
    if (i > 0 && entry === clip.offsets[i - 1]) {
      repeated++
      continue
    }
    depth = entry & 1 ? depth + 1 : 0
    max = Math.max(max, depth)
  }
  assert.equal(max, maxChain)
  assert.equal(repeated, 4)
  assert.ok(data.length < (192 * 108 * 2 * 50) / 8, data.length)
  const solid = Buffer.alloc(64 * 3)
  const encode = frameEncoder(64)
  assert.equal(encode(solid).type, frameTypes.plain)
  assert.equal(encode(solid), null)
  assert.throws(() => encode(solid.subarray(2)), /Incomplete/)
})

test('interleaved VFM2 players seek to every RGB565 pixel in both directions and across a loop', async (t) => {
  const dir = await scratch(t)
  await makePhrases(dir)
  const ui = await preview(dir, 800, 600)
  const check = (a, b) => {
    assert.ok(ui.find(a + ' and ' + b), ui.texts())
    pixels(ui, 'left', a, 800)
    pixels(ui, 'right', b, 800)
  }
  check(0, 0)
  for (const [key, n] of [
    ['k', 43],
    ['b', 11],
    ['r', 1],
    ['Last', 49],
    ['Middle', 19],
    ['First', 0]
  ]) {
    if (key.length === 1) ui.type(key)
    else ui.click(key)
    check(n, 49 - n)
  }
  ui.tap('left', 0.5, 0.3)
  for (let i = 1; i <= 53; i++) {
    ui.app.advance(40)
    check(i % 50, 49)
  }
})

test('invalid VFM indices never reach a frame and a bad instruction cannot poison the next player', async (t) => {
  const dir = await scratch(t)
  const names = []
  async function add(name, offsets, commands, extended = true) {
    const data = Buffer.alloc(2 * commands.length)
    commands.forEach((value, i) => data.writeUInt16LE(value, 2 * i))
    await fs.writeFile(
      path.join(dir, name + '.vfm'),
      packMedia(
        { width: 8, height: 4, fps: 25 },
        { data, offsets, samples: 0, duration: offsets.length * 40, extended }
      )
    )
    names.push(name)
  }
  const solid = [0x8020, 0xf800]
  await add('key', [0], solid, false)
  await add('first', [1], solid)
  await add('legacy', [0, 5], [...solid, 0x8000, 32], false)
  await add('wrong', [0, 1], solid)
  await add('back', [0, 8, 4], [...solid, ...solid, ...solid])
  await add(
    'chain',
    [0, ...Array.from({ length: maxChain + 1 }, (_, i) => (i + 1) * 4 + 1)],
    [...solid, ...Array.from({ length: maxChain + 1 }, () => [0x8000, 32]).flat()]
  )
  await add('invalid', [0], [0x8000, 32])
  await add('phrase', [0], [0, 2, 32])
  const file = (name) => '\\\\EFI\\\\' + name.toUpperCase() + '.VFM'
  await fs.writeFile(
    path.join(dir, 'App.vue'),
    `<script setup>
    const file=ref('${file('key')}')
    const v=ref(null)
    const errors=ref(0)
    </script><template><main>
      ${names.map((n) => `<link rel="attachment" href="./${n}.vfm"/>`).join('')}
      <video ref="v" :file="file" width="128" height="64" @error="errors++"/>
      <p>Errors {{errors}}</p>
      <p>{{ v.error }} · {{ v.durationMs }}</p>
      ${names.map((n) => `<button @click="file='${file(n)}'">${n}</button>`).join('')}
    </main></template>`
  )
  const ui = await preview(dir)
  for (const name of names.slice(1)) {
    ui.click(name)
    // A bad frame is discovered during paint. Its error is delivered at
    // the next clock tick, even though the player has stopped.
    ui.app.advance(20)
    assert.ok(ui.find('Errors ' + names.indexOf(name)), ui.texts())
    const instruction = ['invalid', 'phrase'].includes(name)
    assert.ok(ui.find(instruction ? 'Media read failed · 40' : 'Invalid VFM media · 0'), [name, ui.texts()])
    ui.click('key')
    assert.ok(ui.find('· 40') && ui.rgb.includes(0xff0000), name)
  }
})
