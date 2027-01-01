import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import test from 'node:test'
import { setImmediate } from 'node:timers/promises'
import { PNG } from 'pngjs'
import { pollRequests, closeRequests } from '../src/dev/network.js'
import { hues, sequence } from './gif.js'
import { preview, scratch } from './support.js'

function solid(width, color) {
  const image = new PNG({ width, height: 1024 })
  image.data.fill(Buffer.from([color >> 16, (color >> 8) & 255, color & 255, 255]))
  return PNG.sync.write(image)
}

test('preview reuses the remote pixel arena and keeps local GIF restore buffers independent', async (t) => {
  // Eight 4 MiB surfaces and four 8 MiB surfaces each fill the 32 MiB
  // budget. Switching pages requires eviction and merging adjacent spans.
  const gif = sequence(0, 20)
  const files = { motion: gif, small: solid(1024, hues[1]), large: solid(2048, hues[3]) }
  const sent = []
  t.mock.method(globalThis, 'fetch', async (url) => {
    const key = new URL(url).pathname.split('/')[1]
    sent.push(key)
    return new Response(files[key])
  })
  const dir = await scratch(
    t,
    `<script setup>
      const disk=ref(null)
      const page=ref(0)
      const loads=ref(0)
      const error=ref('')
      const probe=ref(false)
    </script><template><main>
      <link rel="attachment" href="./loop.gif"/>
      <button id="pause" @click="disk.pause()">Pause local</button>
      <button id="small" @click="page=1">Small</button>
      <button id="probe" @click="probe=true">One more</button>
      <button id="large" @click="probe=false;error='';page=2">Large</button>
      <button id="animate" @click="page=0">Animate</button>
      <p>Loaded {{loads}} / {{error}}</p>
      <img id="local" ref="disk" :file="'\\\\EFI\\\\LOOP.GIF'"/>
      <img v-if="page===0" id="motion" src="https://images.test/motion" width="80" height="40"
        @load="loads++" @error="error=$event.error"/>
      <div v-else-if="page===1">
        <img v-for="i in 8" :key="i" :src="'https://images.test/small/'+i" width="32" height="32"
          @load="loads++" @error="error=$event.error"/>
        <img v-if="probe" src="https://images.test/large/1" width="48" height="48"
          @load="loads++" @error="error=$event.error"/>
      </div>
      <div v-else>
        <img v-for="i in 4" :key="i" :src="'https://images.test/large/'+i" width="32" height="32"
          @load="loads++" @error="error=$event.error"/>
      </div>
    </main></template>`
  )
  await fs.writeFile(path.join(dir, 'loop.gif'), gif)
  const ui = await preview(dir, 800, 600)
  t.after(() => {
    closeRequests(ui.app)
    ui.app.unmount()
  })
  // Reserving two 8 MiB surfaces per remote binding would exceed this
  // limit before even accounting for the screen, codecs or HTTP cache.
  assert.ok(ui.app.memory.buffer.byteLength < 160 * 1024 ** 2)
  const sample = ({ x, y }) => ui.rgb[(y + 11) * 800 + x + 30]
  async function waitFor(count, message = '') {
    for (let i = 0; i < 80; i++) {
      ui.app.advance(1)
      pollRequests(ui.app)
      await setImmediate()
      assert.equal(ui.fault(), '')
      assert.ok(ui.app.memory.buffer === ui.rgb.buffer, 'the original framebuffer view must remain valid')
      if (ui.find('Loaded ' + count + ' /' + message)) return
    }
    assert.fail(ui.texts().join(' '))
  }
  await waitFor(1)
  ui.app.advance(100)
  ui.tap('pause')
  assert.equal(sample(ui.id('motion')), hues[2])
  ui.app.advance(70)
  assert.equal(sample(ui.id('motion')), hues[1])
  for (const [page, total, count, color] of [
    ['small', 9, 8, hues[1]],
    ['large', 13, 4, hues[3]],
    ['small', 21, 8, hues[1]]
  ]) {
    ui.tap(page)
    await waitFor(total)
    if (total === 9) {
      // Every surface is visible. Reject only the ninth allocation, keep
      // the first eight intact, then load the rejected URL on the next page.
      ui.tap('probe')
      await waitFor(total, ' Image buffer unavailable')
    }
    const images = ui.nodes().filter((n) => n.w === 32 && n.h === 32)
    assert.equal(images.length, count)
    for (const image of images) assert.equal(sample(image), color)
    assert.equal(sample(ui.id('local')), hues[2])
  }
  assert.equal(sent.filter((key) => key === 'small').length, 16)
  ui.tap('animate')
  await waitFor(22)
  ui.app.advance(100)
  assert.equal(sample(ui.id('motion')), hues[2])
})
