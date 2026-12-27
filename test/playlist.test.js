import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import test from 'node:test'
import { compile } from '../src/compiler/index.js'
import { signal } from './loops.js'
import { makePlaylist } from './playlist.js'
import { scratch, preview } from './support.js'

test('keyed videos preserve playback, state and focus when rows move and one source is replaced', async (t) => {
  const dir = await scratch(t)
  await makePlaylist(dir)
  const ui = await preview(dir, 800, 600)
  const status = (label) => assert.ok(ui.find(label), ui.texts())
  const pixel = (id) => ui.rgb[(ui.id(id).y + 50) * 800 + 50]
  status('Mix · 2 loaded · 2 decks')
  assert.equal(pixel('North'), 0xff0000)
  ui.app.key(32)
  ui.app.advance(300)
  ui.app.key(65548)
  status('South · Ready 0 ms · 25')
  status('North · Playing 300 ms · 80')
  assert.ok(ui.id('North').focused)
  assert.ok(ui.id('North').y > ui.id('South').y)
  ui.app.key(65536)
  ui.app.key(65549)
  status('Mix · 3 loaded · 2 decks')
  status('First · 50 · 0')
  ui.app.advance(900)
  ui.app.key(32)
  status('East · Ready 0 ms · 50')
  status('North · Paused 1200 ms · 85')
  assert.equal(pixel('North'), 0xff)
  assert.equal(pixel('East'), 0xff0000)
  ui.app.key(65547)
  status('East · Ready 1300 ms · 50')
  assert.equal(pixel('East'), 0xff)
  ui.app.key(65550)
  status('Mix · 3 loaded · 1 decks')
  ui.app.key(65550)
  status('Mix · 3 loaded · 0 decks')
  ui.app.key(65549)
  status('Mix · 4 loaded · 1 decks')
  assert.equal(pixel('East'), 0xff0000)
})

test('indexed refs share the mixer with fixed refs and retire voices immediately after removal', async (t) => {
  const dir = await scratch(
    t,
    `<script setup>
  const fixed=ref(null)
  const pads=ref([])
  const levels=reactive([20,40])
  const ready=ref(0)
  const active=ref(0)
  function both(){
    for(let i=0;i<pads.value.length;i++)pads.value[i].play()
  }
  onMounted(()=>fixed.value.play())
  </script>
  <template><main>
    <link rel="attachment" href="./loop.wav"/>
    <audio ref="fixed" src="./loop.wav" volume="10" loop/>
    <audio v-for="level in levels" :key="level" ref="pads" loop :volume="level"
      :file="'\\\\EFI\\\\LOOP.WAV'" @loadedmetadata="ready++" @play="active++" @pause="active--" />
    <p>Ready {{ready}} · {{pads.length}} voices · {{active}} starts</p>
    <button @click="both">Both</button>
    <button @click="levels.reverse()">Reverse</button>
    <button @click="pads.value[0].pause()">Pause first</button>
    <button @click="pads.value[0].volume=60">Louder</button>
    <button @click="levels.shift()">Drop</button>
    <button @click="levels.push(40)">Restore</button>
  </main></template>`
  )
  await fs.writeFile(path.join(dir, 'loop.wav'), signal())
  const ui = await preview(dir)
  const level = (n) => {
    const ptr = ui.app.pcm(80, 0)
    assert.ok(ptr)
    const samples = new Int16Array(ui.app.memory.buffer, ptr, 160)
    assert.equal(samples[40], n * 100, ui.texts())
    assert.equal(samples[1], n * 80, ui.texts())
  }
  level(10)
  ui.click('Both')
  assert.ok(ui.find('Ready 2 · 2 voices · 2 starts'))
  level(70)
  ui.click('Reverse')
  ui.click('Pause first')
  level(30)
  ui.click('Louder')
  ui.click('Both')
  level(90)
  ui.click('Drop')
  level(30)
  ui.click('Restore')
  level(30)
  assert.ok(ui.find('Ready 3 · 2 voices · 2 starts'), ui.texts())
  ui.click('Both')
  level(70)
})

test('a full decoder pool can replace every key even when the file is unchanged', async (t) => {
  const dir = await scratch(
    t,
    `<script setup>
  const first=ref(0)
  const loads=ref(0)
  const voices=ref([])
  </script><template><main>
  <link rel="attachment" href="./loop.wav"/>
  <audio v-for="n in 16" ref="voices" :key="first+n" :file="'\\\\EFI\\\\LOOP.WAV'" @loadedmetadata="loads++"/>
  <button @click="first+=16">Replace</button>
  <button @click="voices[15].play()">Last</button>
  <p>{{loads}} loaded · {{voices.length}} ready</p>
  <p v-if="voices.length">Last {{voices[15].playing}}</p>
  </main></template>`
  )
  await fs.writeFile(path.join(dir, 'loop.wav'), signal())
  const ui = await preview(dir)
  for (let n = 1; n < 9; n++) {
    assert.ok(ui.find(n * 16 + ' loaded · 16 ready') && ui.find('Last false'), ui.texts())
    ui.click('Last')
    assert.ok(ui.find('Last true'))
    ui.click('Replace')
  }
})

test('nested loops, independent ref groups and passive repeated players share the declared capacity', async (t) => {
  const dir = await scratch(
    t,
    `<script setup>
    const a=ref([])
    const b=ref([])
    const count=ref(0)
  </script><template><main>
    <div v-for="i in 2" :key="i">
      <audio v-for="j in 2" :key="j" src="./loop.wav" ref="a" :volume="i*10+j"/>
      <audio src="./loop.wav" ref="b" :volume="i*20" />
      <audio src="./loop.wav" @loadedmetadata="count++"/>
    </div>
    <p v-if="a.length">{{a.length}} · {{a[3].volume}} · {{b.length}} · {{b[1].volume}} · {{count}}</p>
  </main></template>`
  )
  await fs.writeFile(path.join(dir, 'loop.wav'), signal())
  assert.match(compile(dir).body, /#define REPEATED_PLAYERS 8\b/)
  const ui = await preview(dir)
  assert.ok(ui.find('4 · 22 · 2 · 40 · 2'), ui.texts())
})

test('list errors identify ambiguous refs, duplicate keys, invalid indices and too many live players', async (t) => {
  const dir = await scratch(t)
  await fs.writeFile(path.join(dir, 'loop.wav'), signal())
  const put = async (ref, loop, extra = '') =>
    fs.writeFile(
      path.join(dir, 'App.vue'),
      `<script setup>const a=ref(${ref})</script>
  <template><main><audio ref="a" src="./loop.wav" ${loop}/>${extra}</main></template>`
    )
  await put('null', 'v-for="n in 3"')
  assert.throws(() => compile(dir), /ref\(\[\]\)/)
  await put('[]', '')
  assert.throws(() => compile(dir), /ref\(null\)/)
  for (const [loop, message] of [
    ['v-for="n in 2" :key="0"', /Duplicate media key/],
    ['v-for="n in 17"', /16 media players/]
  ]) {
    await put('[]', loop)
    const ui = await preview(dir)
    assert.match(ui.fault(), message)
  }
  await put('[]', 'v-for="n in 2"', '<button @click="a[2].play()">Out</button>')
  const ui = await preview(dir)
  ui.click('Out')
  assert.match(ui.fault(), /Unknown player index/)
})
