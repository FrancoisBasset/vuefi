import test from 'node:test'
import fs from 'node:fs/promises'
import path from 'node:path'
import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'
import { example } from './support.js'
import { boot, press } from './net-fixture.js'
import { demoServer } from '../src/dev/demo.js'

test(
  'OVMF · live MP3 over an open chunked response plays through Intel HDA and stops on click',
  { timeout: 125000 },
  async (t) => {
    const log = []
    const demo = await demoServer(0, (line) => log.push(line))
    t.after(() => demo.close())
    const source = (await fs.readFile(path.join(example('radio'), 'App.vue'), 'utf8')).replaceAll(
      ':8181',
      ':' + demo.port
    )
    const vm = await boot(t, source, 'radio', {}, 0x171f23, undefined, 'ich9')
    const live = (frame) => frame.rgb.includes(0x82ebbd)
    assert.equal(live(vm.screen), false)
    assert.equal(log.length, 0)
    await press(vm, 'listen')
    await vm.until(live, 'first two seconds buffered')
    // Run beyond the compressed window and several PCM ring wraps.
    await delay(6820)
    const frame = await vm.shot()
    await vm.capture('radio-live', frame)
    assert.ok(live(frame))
    await press(vm, 'listen')
    await vm.until((f) => !live(f), 'radio stop')
    assert.deepEqual(log, ['GET /radio'])
    const wav = await vm.sound()
    const at = wav.indexOf('data') + 8
    assert.ok(at >= 8 && wav.length > at + 48000 * 4 * 5)
    let valid = 0
    for (let i = at; i + 48000 * 4 < wav.length; i += 48000 * 4) {
      let filled = 0
      for (let j = i; j < i + 48000 * 4; j += 4)
        if (Math.abs(wav.readInt16LE(j)) > 3 && Math.abs(wav.readInt16LE(j + 2)) > 3) filled++
      if (filled > 24000) valid++
    }
    t.diagnostic(valid + ' full seconds with audio on both channels and one GET')
    assert.ok(valid >= 5)
  }
)
