import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import { preview, scratch } from './support.js'

async function panel(t) {
  const source = await fs.readFile(new URL('./fixtures/ports.vue', import.meta.url), 'utf8')
  return preview(await scratch(t, source), 512, 360)
}
test('scrollTo, scrollBy and axis assignments use live extents, preserve identity and clamp after shrinking', async (t) => {
  const ui = await panel(t)
  assert.ok(ui.find('0 / 0 of 720 · Disk 0'))
  ui.click('More')
  assert.ok(ui.find('40 / 20 of 720 · Disk 0'))
  ui.click('End')
  assert.ok(ui.find('360 / 180 of 720 · Disk 0'))
  assert.equal(ui.find('Disk').x, 16)
  assert.equal(ui.find('Disk').y, 64)
  assert.equal(ui.find('Inspect').x, 196)
  assert.equal(ui.find('Inspect').y, 64)
  assert.equal(ui.find('FS8').x, 16)
  assert.equal(ui.find('Open 8').y, 204)
  ui.click('Open 8')
  ui.click('Banner')
  assert.ok(ui.find('360 / 180 of 720 · Disk 8'))
  assert.equal(ui.find('Open 8').y, 240)
  ui.click('Home')
  assert.ok(ui.find('0 / 0 of 720 · Disk 8'))
  ui.click('End')
  ui.click('Fit')
  assert.ok(ui.find('0 / 0 of 360 · Disk 8'))
})

test('drag each scrollbar beyond the viewport and wheel horizontally with a trackpad or Shift', async (t) => {
  const ui = await panel(t)
  const drag = (x, y, u, v) => {
    ui.app.pointer(x, y, 1)
    ui.app.pointer(u, v, 2)
    ui.app.pointer(u, v, 0)
  }
  drag(60, 241, 468, 242)
  assert.ok(ui.find('360 / 0 of 720 · Disk 0'))
  drag(373, 90, 374, 330)
  assert.ok(ui.find('360 / 180 of 720 · Disk 0'))
  ui.app.pointer_input(220, 162, 0, 1, 0, 16)
  ui.app.pointer_input(220, 162, 0, 1, 0, 1)
  assert.ok(ui.find('264 / 180 of 720 · Disk 0'))
  ui.app.pointer(220, 162, 0, 1)
  assert.ok(ui.find('264 / 132 of 720 · Disk 0'))
  drag(373, 167, 373, 10)
  assert.ok(ui.find('264 / 0 of 720 · Disk 0'))
})

test('Tab reveals controls on both axes, then keyboard navigation accounts for the sticky header', async (t) => {
  const ui = await panel(t)
  for (let i = 0; i < 5; i++) ui.app.key(9)
  assert.equal(ui.find('Open 1').x, 196)
  assert.ok(ui.find('360 / 0 of 720 · Disk 0'))
  ui.app.key(65544)
  assert.ok(ui.find('360 / 180 of 720 · Disk 0'))
  ui.app.key(9)
  assert.equal(ui.find('Open 2').y, 104)
  assert.ok(ui.find('360 / 40 of 720 · Disk 0'))
  ui.app.key_event(65543, 1, 1)
  ui.app.key_event(65543, 1, 0)
  assert.ok(ui.find('0 / 40 of 720 · Disk 0'))
  ui.app.key(65543)
  assert.ok(ui.find('0 / 0 of 720 · Disk 0'))
})

test('one-axis clipping, nested visible overflow, inline text and wheel prevention', async (t) => {
  const dir = await scratch(
    t,
    `
  <script setup>
  const frame=ref(null)
  const clip=ref(null)
  const text=ref(null)
  const value=ref(0)
  const dx=ref(0)
  const length=ref(0)
  function read() {
    length.value=frame.value.clientWidth+frame.value.clientHeight
    frame.value.scrollLeft+=72
    clip.value.scroll(100,50)
    text.value.scrollTo(200,0)
  }
  </script>
  <template><main>
    <div ref="frame" @scroll="value = $event.scrollLeft">
      <aside><section id="edge"/></aside>
    </div>
    <div ref="clip" class="clip"><section id="blocked"/></div>
    <pre ref="text" @wheel.prevent="dx = $event.deltaX">ABCDEFGHIJKLMNO</pre>
    <button @click="read">Read</button>
    <p>{{ value }} / {{ length }} / {{ dx }}</p>
  </main></template><style>
    main{padding:0;gap:0}
    div,pre{width:80px;height:40px;overflow-x:auto}
    section{width:260px;height:60px;background:green}
    .clip{overflow:clip hidden}
  </style>`
  )
  const ui = await preview(dir, 320, 240)
  const before = ui.rgb.slice(80 * 320, 120 * 320)
  ui.app.pointer(40, 4, 0, -1)
  assert.ok(ui.find('48 / 0 / 0'))
  ui.click('Read')
  assert.ok(ui.find('120 / 120 / 0'))
  assert.equal(ui.id('edge').x, -120)
  assert.equal(ui.id('blocked').x, 0)
  assert.equal(ui.id('blocked').y, 20)
  const after = ui.rgb.slice(80 * 320, 120 * 320)
  assert.ok(after.some((c, i) => c !== before[i]))
  ui.app.pointer_input(20, 88, 0, 1, 0, 16)
  assert.ok(ui.find('120 / 120 / -1'))
  assert.ok(after.every((c, i) => c === ui.rgb[80 * 320 + i]))
})

test('a viewport measures the longest preserved line and reveals the end of code in a child', async (t) => {
  const dir = await scratch(
    t,
    `
  <script setup>
  const frame=ref(null)
  const width=ref(0)
  onMounted(()=>{width.value=frame.value.scrollWidth})
  </script>
  <template><main><div ref="frame"><pre>abc
0123456789ABCDEFGHIJ</pre></div>
  <button @click="frame.scrollLeft=width">Show {{width}}</button>
  </main></template>
  <style>main{padding:0}div{width:80px;height:60px;overflow:auto}</style>`
  )
  const ui = await preview(dir, 320, 200)
  ui.click('Show 260')
  assert.ok(ui.rgb.slice(20 * 320, 40 * 320).some((c) => c === 0))
  assert.ok(ui.rgb.slice(0, 20 * 320).every((c) => c === 0xffffff))
})

test('pointer activation of a fragment reveals controls and plain anchors in nested viewports', async (t) => {
  const table = await panel(t)
  table.click('Last disk')
  assert.ok(table.id('disk8').focused)
  assert.ok(table.find('360 / 180 of 720 · Disk 0'))
  table.app.key(13)
  assert.ok(table.find('360 / 180 of 720 · Disk 8'))

  const ui = await preview(
    await scratch(
      t,
      `
    <template><main>
      <a href="#legend">Legend</a>
      <div id="outer"><section><aside><p id="legend">Destination</p></aside></section></div>
    </main></template>
    <style>
      div { width: 150px; height: 80px; overflow: auto; }
      section { margin-top: 120px; width: 180px; height: 100px; overflow: auto; }
      aside { width: 380px; height: 160px; }
      p { margin-left: 240px; margin-top: 130px; width: 100px; }
    </style>
  `
    ),
    400,
    300
  )
  ui.click('Legend')
  const box = ui.id('outer'),
    destination = ui.id('legend')
  assert.ok(destination.x >= box.x && destination.x + destination.w <= box.x + box.w)
  assert.ok(destination.y >= box.y && destination.y + destination.h <= box.y + box.h)
})
