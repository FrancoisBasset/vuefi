import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { compile } from '../src/compiler/index.js'
import { scratch, preview } from './support.js'

test('named and scoped slots, model payloads, fallback and caller-local events', async (t) => {
  const dir = await scratch(
    t,
    `<script setup>
import Counter from './Counter.vue'
const x=ref(4)
const seen=ref(0)
function onCount(value) {seen.value=value}
</script>
<template><main>
  <Counter v-model="x" @count="onCount">
    <template #header><h4>My counter</h4></template>
    <template #default="{ total }"><button @click="x++">Parent {{ total }}</button></template>
  </Counter>
  <p>{{ x }} / {{ seen }}</p>
</main></template>`
  )
  await fs.writeFile(
    path.join(dir, 'Counter.vue'),
    `<script setup>
const props=defineProps({modelValue:Number})
const emit=defineEmits(['update:modelValue','count'])
function up(){emit('update:modelValue',props.modelValue+1)
              emit('count',props.modelValue)}
</script>
<template><section><slot name="header"/><slot :total="props.modelValue"/>
<button @click="up">Child</button><slot name="footer">OK</slot></section></template>`
  )
  const ui = await preview(dir)
  assert.deepEqual(ui.texts(), ['My counter', 'Parent 4', 'Child', 'OK', '4 / 0'])
  ui.click('Parent 4')
  ui.click('Child')
  assert.ok(ui.find('Parent 6'))
  assert.ok(ui.find('6 / 6'))
})
test('fragments expand inside loops, mixed inline runs keep spaces and line breaks', async (t) => {
  const dir = await scratch(
    t,
    `<template><article>
   <hgroup><h3>Guide</h3><h4>Tools</h4><h5>Learn</h5><h6>Here</h6></hgroup>
   <p>Hello <strong>there</strong> <em>pilot</em><br />Hit <kbd>F1</kbd> or <q>Help</q>.</p>
   <pre>one
   two</pre>
   <dl><template v-for="i in 2" :key="i"><dt>Page {{i}}</dt><dd>Part {{i}}</dd></template></dl>
   <ol type="I" reversed><li id="a">Input</li><li id="b">Output</li></ol>
   <ul><li>About</li></ul>
   <ruby>UEFI<rp>(</rp><rt>boot</rt><rp>)</rp></ruby>
   <hr/>
</article></template>`
  )
  const ui = await preview(dir, 640, 520)
  const hello = ui.find('Hello'),
    strong = ui.find('there'),
    pilot = ui.find('pilot')
  assert.equal(hello.y, strong.y)
  assert.equal(hello.text, 'Hello ')
  assert.ok(pilot.x > strong.x + strong.w)
  assert.ok(ui.find('Hit').y >= strong.y + strong.h)
  assert.ok(ui.find('“Help”'))
  assert.equal(
    ui.texts().find((s) => s.startsWith('one')),
    'one\n   two'
  )
  assert.equal(ui.find('one\n two').h, 40)
  const leftInk = (n) => {
    let x = n.x + n.w
    for (let y = n.y; y < n.y + n.h; y++)
      for (let j = n.x; j < x; j++) if (ui.rgb[y * 640 + j] !== 0xffffff) x = j
    return x
  }
  assert.ok(leftInk(ui.find('Part 2')) - leftInk(ui.find('Page 2')) >= 20)
  assert.ok(ui.find('UEFI').y > ui.find('boot').y)
  assert.ok(ui.find('Guide').h > ui.find('Tools').h)
  const a = ui.id('a')
  let ink = 0
  for (let y = a.y; y < a.y + a.h; y++)
    for (let x = 0; x < a.x; x++) if (ui.rgb[y * 640 + x] !== 0xffffff) ink++
  assert.ok(ink > 8)
})
test('table column groups, row groups, spans, nested cells and reactive rows share tracks', async (t) => {
  const dir = await scratch(
    t,
    `<script setup>const n=ref(2)</script>
  <template><main>
   <table border="1">
    <caption>Schedule</caption>
    <colgroup><col width="112" /><col span="2" /></colgroup>
    <thead><tr><th scope="col">ID</th><th colspan="2">Measurements</th></tr></thead>
    <tbody>
     <tr><td rowspan="2" id="both">First</td><td>Port</td><td>Disk</td></tr>
     <tr><td colspan="2" id="right"><button @click="n++">Add row</button></td></tr>
     <tr v-for="i in n"><td>{{ i }}</td><td>OK</td><td>Ready</td></tr>
    </tbody>
    <tfoot><tr><td colspan="3">Total {{ n }}</td></tr></tfoot>
   </table>
  </main></template>`
  )
  for (const w of [400, 960]) {
    const ui = await preview(dir, w, 500)
    const both = ui.id('both'),
      right = ui.id('right')
    assert.equal(both.w, 112)
    assert.equal(both.x, ui.find('ID').x)
    assert.equal(ui.find('Measurements').x, ui.find('Port').x)
    assert.equal(right.w, ui.find('Port').w + ui.find('Disk').w)
    assert.equal(right.y + right.h, both.y + both.h)
    assert.equal(ui.find('1').y, both.y + both.h)
    assert.equal(ui.find('Total 2').w, w - 16)
    ui.click('Add row')
    assert.equal(ui.find('Total 3').y, ui.find('3').y + ui.find('3').h)
  }
})
test('local anchors scroll and focus their target, EFI links use the existing launch service', async (t) => {
  const dir = await scratch(
    t,
    `<template><main><a href="#end">Jump</a>
    <p v-for="i in 14">{{ i }}</p>
    <a id="end" href="/EFI/Tools/Demo.efi">Launch</a><p>{{ uefi.status }}</p></main></template>`
  )
  const ui = await preview(dir, 400, 200)
  ui.app.key(13)
  assert.ok(ui.id('end').y < 200 && ui.id('end').focused)
  ui.app.key(13)
  assert.ok(ui.find('Test image launch in QEMU'))
})
test('invalid span, link and direction fail with located errors', async (t) => {
  const dir = await scratch(t)
  for (const [html, re] of [
    ['<td colspan="80"/>', /colspan/],
    ['<a href="https://example.com"/>', /local/],
    ['<bdo/>', /dir=/]
  ]) {
    await fs.writeFile(path.join(dir, 'App.vue'), '<template>' + html + '</template>')
    assert.throws(() => compile(dir), re)
  }
})
