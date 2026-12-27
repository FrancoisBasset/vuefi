import fs from 'node:fs/promises'
import path from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import { build, inspectEFI } from '../src/build.js'
import { compile } from '../src/compiler/index.js'
import { scratch, simulate, preview } from './support.js'
import { film, makeFilm } from './film.js'

test('external media is identical to embedded media after seeks, loops and interleaved audio reads', async (t) => {
  const dir = await scratch(t)
  await makeFilm(dir)
  const local = await build(dir, { preview: true })
  const ext = await build(dir, { preview: true, mediaStorage: 'external' })
  const a = await simulate(local.data, 800, 600),
    b = await simulate(ext.data, 800, 600)
  const bytes = (ui) => new Int16Array(ui.app.memory.buffer, ui.app.pcm(4096, 0), 8192)
  for (const name of ['Play', 'Skip', 'Mute', 'Mute', 'Quiet', 'Stop', 'Play']) {
    a.click(name)
    b.click(name)
    for (const delta of [0, 80, 360]) {
      if (delta) {
        a.app.advance(delta)
        b.app.advance(delta)
      }
      assert.deepEqual(b.texts(), a.texts())
      assert.ok(
        b.rgb.every((c, i) => a.rgb[i] === c),
        name + ' frame'
      )
      const left = a.app.pcm(4096, 0)
      assert.equal(!!left, !!b.app.pcm(4096, 0))
      if (left) assert.deepEqual(bytes(b), bytes(a))
    }
  }
  assert.equal(b.fault(), '')
  b.app.unmount()
})
test('one VFM for two projects on FAT, ISO and disk, embedded override and stale file exclusion', async (t) => {
  const dir = await scratch(t)
  await makeFilm(dir)
  const child = path.join(dir, 'apps', 'Viewer')
  await fs.mkdir(child, { recursive: true })
  const source = film.replace('<video ', '<video storage="external" ')
  await fs.writeFile(path.join(dir, 'App.vue'), source)
  await fs.writeFile(path.join(child, 'App.vue'), source)
  await fs.copyFile(path.join(dir, 'clip.mp4'), path.join(child, 'clip.mp4'))
  const external = await build(dir)
  assert.equal(external.assets.length, 1)
  assert.equal(external.outputs.length, 1)
  const sidecar = await fs.readFile(external.assets[0])
  assert.equal(sidecar.toString('ascii', 0, 4), 'VFM1')
  assert.equal(sidecar.readUInt32LE(20), 48)
  assert.equal(sidecar.readUInt32LE(24), 96000)
  const iso = await fs.readFile(external.iso)
  assert.ok(iso.includes(sidecar))
  assert.ok(iso.includes(path.basename(external.assets[0]) + ';1'))
  assert.ok(iso.includes(Buffer.from(path.basename(external.assets[0]), 'utf16le').swap16()))
  assert.ok(!external.data.includes(sidecar))
  assert.ok(inspectEFI(external.data))
  const inline = await build(dir, { mediaStorage: 'embedded' })
  assert.equal(inline.assets.length, 0)
  assert.ok(inline.data.length > external.data.length + 300000)
  assert.ok(!(await fs.readFile(inline.iso)).includes(sidecar))
})
test('a local .vfm path can be selected, released and reopened with media errors scoped to the player', async (t) => {
  const dir = await scratch(t)
  await makeFilm(dir)
  await fs.writeFile(
    path.join(dir, 'App.vue'),
    `<script setup>
  const path=ref('')
  const player=ref(null)
  const status=ref('Idle')
  </script>
  <template><main>
  <video v-if="false" storage="external" src="./clip.mp4"/>
  <video ref="player" :file="path" formats="vfm" controls width="480" @error="status=$event.error" @loadedmetadata="status='Ready'"/>
  <button @click="uefi.open(0)">Browse</button>
  <button @click="path=uefi.path+'\\\\'+uefi.files[1].name">Open</button>
  <button @click="path='\\\\EFI\\\\gone.vfm'">Missing</button>
  <button @click="path='\\\\EFI\\\\..\\\\abc.vfm'">Invalid</button>
  <button @click="player.value.load()">Reload</button>
  <button @click="player.value.seekMs(1560)">Blue</button>
  <p>{{status}} {{player.durationMs}}</p>
  </main></template>`
  )
  const ui = await preview(dir, 800, 600)
  assert.ok(ui.find('Idle 0'))
  ui.click('Browse')
  ui.click('Open')
  assert.ok(ui.find('Ready 2000'), ui.texts())
  ui.click('Blue')
  assert.ok(ui.rgb.includes(0xff))
  ui.click('Missing')
  assert.ok(ui.find('Media file missing 0'))
  ui.click('Reload')
  assert.ok(ui.find('Media file missing 0'))
  ui.click('Invalid')
  assert.ok(ui.find('Use an absolute .vfm path 0'))
  ui.click('Open')
  assert.ok(ui.find('Ready 2000'))
  assert.ok(ui.rgb.includes(0xff0000))
})
test('corrupt header, frame directory and packets stay inside the player', async (t) => {
  const dir = await scratch(t)
  await makeFilm(dir)
  const out = await build(dir, { mediaStorage: 'external' })
  const wasm = await build(dir, { preview: true, mediaStorage: 'external' })
  const file = await fs.readFile(out.assets[0])
  const base = wasm.data.indexOf(file)
  assert.ok(base > 0)
  for (const bad of [0, 4, 8, 12, 16, 20, 24, 28, 32, 36, 32 + 48 * 4 + 96000 * 4]) {
    const data = Buffer.from(wasm.data)
    data.writeUInt32LE(0xffffffff, base + bad)
    const ui = await simulate(data, 800, 600)
    ui.app.advance(20)
    assert.ok(ui.find('Silent'), 'offset ' + bad + ' ' + ui.texts().join(' / '))
    assert.equal(ui.fault(), '')
  }
})
test('storage policy and file types have located diagnostics', async (t) => {
  const dir = await scratch(t)
  await makeFilm(dir)
  for (const source of [
    '<video storage="missing" src="./clip.mp4"/>',
    '<video :file="false"/>',
    '<video :file="1" storage="auto"/>'
  ]) {
    await fs.writeFile(path.join(dir, 'App.vue'), '<template>' + source + '</template>')
    assert.throws(
      () => compile(dir, { check: true }),
      (e) => e.line === 1
    )
  }
  await assert.rejects(build(dir, { mediaStorage: 'magic' }), /media-storage/)
})

test('seek and volume drags capture the pointer outside the control bar', async (t) => {
  const dir = await scratch(t)
  await makeFilm(dir)
  await fs.writeFile(
    path.join(dir, 'App.vue'),
    `<script setup>const p=ref(null)</script>
  <template><main><video ref="p" id="v" storage="external" src="./clip.mp4" controls width="480" height="270"/>
  <p>{{p.currentTimeMs}} ms {{p.volume}}</p></main></template>`
  )
  const ui = await preview(dir, 800, 600)
  const { x, y, h } = ui.id('v')
  const drag = (start, end) => {
    ui.app.pointer(x + start, y + h - 18, 1)
    ui.app.pointer(x + end, y - 25, 2)
    ui.app.pointer(x + end, y - 25, 0)
  }
  drag(194, 315)
  assert.ok(ui.rgb.includes(0xff))
  assert.ok(
    ui.texts().some((s) => s.startsWith('1602 ms')),
    ui.texts()
  )
  drag(405, 442)
  assert.ok(ui.find('1602 ms 100'))
  drag(410, 392)
  assert.ok(ui.find('1602 ms 0'))
  drag(228, 0)
  assert.ok(ui.find('0 ms 0'))
})
