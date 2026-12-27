import test from 'node:test'
import fs from 'node:fs/promises'
import path from 'node:path'
import { PNG } from 'pngjs'
import { compile } from '../src/compiler/index.js'
import assert from 'node:assert/strict'
import { scratch, preview, example } from './support.js'

const left = 65538,
  right = 65539,
  home = 65543,
  end = 65544
function stroke(ui, k, mods = 0) {
  const n = typeof k === 'string' ? k.charCodeAt(0) : k
  ui.app.key_event(n, mods, 1)
  ui.app.key_event(n, mods, 0)
}
async function page(t, script, content, css = '') {
  return preview(
    await scratch(
      t,
      `<script setup>${script}</script>
  <template><main>${content}</main></template><style>${css}</style>`
    ),
    800,
    600
  )
}

test('shift selection, word movement, internal clipboard, read-only and password protection', async (t) => {
  const ui = await page(
    t,
    `const text=ref('cold wind')
  const result=ref('')
  const status=ref('')`,
    `<input id="a" v-model="text" @copy="status='copy'" @cut="status='cut'" />
  <textarea id="b" v-model="result" @paste="status='paste'"/>
  <input id="locked" value="frozen" readonly/>
  <input id="secret" type="password" value="secret"/>
  <p>Clipboard {{uefi.clipboard}} {{status}}</p>`
  )
  stroke(ui, left, 3)
  assert.ok(ui.rgb.includes(0xa7c8f8))
  stroke(ui, 'c', 2)
  assert.ok(ui.find('Clipboard wind copy'))
  stroke(ui, 'x', 2)
  assert.equal(ui.id('a').text, 'cold ')
  assert.ok(ui.find('Clipboard wind cut'))
  stroke(ui, 9)
  stroke(ui, 'v', 2)
  assert.equal(ui.id('b').text, 'wind')
  assert.ok(ui.find('Clipboard wind paste'))
  stroke(ui, 9)
  stroke(ui, 'a', 2)
  stroke(ui, 'x', 2)
  assert.equal(ui.id('locked').text, 'frozen')
  stroke(ui, 9)
  stroke(ui, 'a', 2)
  stroke(ui, 'c', 2)
  stroke(ui, 'x', 2)
  assert.equal(ui.id('secret').text, '••••••')
  stroke(ui, 9, 1)
  stroke(ui, 9, 1)
  assert.ok(ui.id('b').focused)
  stroke(ui, 'v', 2)
  assert.equal(ui.id('b').text, 'windfrozen')
})
test('pointer drag, double-click, explicit ranges, and hit testing in a horizontally scrolled field', async (t) => {
  const ui = await page(
    t,
    `const box=ref(null)
 const value=ref('abcdef ghij')
 const status=ref(0)
 function pick(){box.value.setSelectionRange(2,5);box.value.copy()}`,
    `
 <input ref="box" id="box" v-model="value" @select="status=$event.target.selectionEnd-$event.target.selectionStart" />
 <button @click="pick">Pick</button>
 <p>{{status}} {{uefi.clipboard}}</p>`,
    'input{font-family:monospace;width:88px;font-size:16px;padding:4px}'
  )
  ui.click('Pick')
  assert.ok(ui.find('3 cde'))
  stroke(ui, end)
  const { x, y } = ui.id('box')
  ui.app.pointer(x + 5, y + 9, 1)
  ui.app.pointer(x + 5 + 3 * 13, y + 9, 2)
  ui.app.pointer(x + 5 + 3 * 13, y + 9, 0)
  stroke(ui, 'c', 2)
  assert.ok(ui.find('3 f g'), JSON.stringify(ui.texts()))
  stroke(ui, home)
  ui.app.event_time(500)
  ui.tap('box', 0.2)
  ui.tap('box', 0.2)
  stroke(ui, 'c', 2)
  assert.ok(ui.find('6 abcdef'))
  ui.type('ON')
  assert.equal(ui.id('box').text, 'ON ghij')
})
test('textarea navigates newlines, scrolls vertically, and replaces one line', async (t) => {
  const ui = await page(
    t,
    `const memo=ref('one\\ntwo\\nthree\\nfour')`,
    `<textarea id="memo" rows="2" v-model="memo"/>`
  )
  stroke(ui, 65536)
  stroke(ui, home)
  stroke(ui, end, 1)
  assert.ok(ui.rgb.includes(0xa7c8f8))
  ui.type('3')
  assert.equal(ui.id('memo').text, 'one\ntwo\n3\nfour')
  stroke(ui, home, 2)
  stroke(ui, 65537)
  stroke(ui, end)
  stroke(ui, 13)
  ui.type('two bis')
  assert.equal(ui.id('memo').text, 'one\ntwo\ntwo bis\n3\nfour')
  stroke(ui, end, 2)
  stroke(ui, 13)
  ui.type('5')
  assert.ok(ui.id('memo').text.endsWith('\n5'))
})
test('modifier guards, explicit release, key repeat and firmware timeout', async (t) => {
  const ui = await page(
    t,
    `const count=ref(0)
    const repeats=ref(0)
    const up=ref(0)
    function seen(e){ if(e.ctrlKey) count.value++; if(e.repeat)repeats.value++ }`,
    `
    <button @keydown.ctrl.s.exact="seen" @keyup.s="up++" @keydown.left.prevent="count+=2">Keys</button>
    <p>{{count}} {{repeats}} {{up}} {{uefi.isKeyDown('s')}} {{uefi.isKeyDown('ArrowLeft')}}</p>`
  )
  ui.app.key_event(115, 2, 1)
  assert.ok(ui.find('1 0 0 true false'))
  ui.app.key_event(115, 2, 2)
  assert.ok(ui.find('2 1 0 true false'))
  ui.app.key_event(115, 2, 0)
  assert.ok(ui.find('2 1 1 false false'))
  stroke(ui, 'S', 3)
  assert.ok(ui.find('2 1 2 false false'))
  ui.app.key_event(left, 0, 3)
  assert.ok(ui.find('4 1 2 false true'))
  ui.app.event_time(200)
  assert.ok(ui.find('4 1 2 false false'))
  ui.app.key_event(115, 2, 1)
  ui.app.release_keys()
  assert.ok(ui.find('5 1 3 false false'))
})

test('native drag has threshold, enter, move, drop, exit, cancellation and stable local data', async (t) => {
  const ui = await page(
    t,
    `const log=ref('')
   const landed=ref('')
   function receive(e){log.value+='D';landed.value=e.dragId+' '+e.dataTransfer.data}`,
    `
   <button id="a" draggable="true" data-drag="sky" @dragstart="log+='S'" @drag="log+='M'"
      @dragend="log+='E'" @pointercancel="log+='X'" @click="log+='C'">Source</button>
   <div id="b" @dragenter="log+='I'" @dragover.prevent="log+='O'" @dragleave="log+='L'" @drop="receive">Destination</div>
   <p>{{log}} / {{landed}}</p>`,
    'button,div{width:140px;height:40px;}'
  )
  const { pointer } = ui.app,
    a = ui.id('a'),
    b = ui.id('b')
  pointer(a.x + 2, a.y + 3, 1)
  pointer(a.x + 4, a.y + 3, 2)
  pointer(a.x + 4, a.y + 3, 0)
  assert.ok(ui.find('C /'))
  pointer(a.x + 2, a.y + 3, 1)
  pointer(b.x + 5, b.y + 12, 2)
  pointer(b.x + 5, b.y + 12, 0)
  assert.ok(ui.find('CSMIODE / a sky'), JSON.stringify(ui.texts()))
  pointer(a.x + 2, a.y + 3, 1)
  pointer(b.x + 5, b.y + 12, 2)
  pointer(b.x + 6, b.y + 12, 5)
  assert.ok(ui.find('CSMIODESMIOXLE / a sky'), JSON.stringify(ui.texts()))
})
test('absolute single-contact events, context button and session-only pointer settings', async (t) => {
  const ui = await page(
    t,
    `const events=ref('')
 onMounted(()=>uefi.setPointerSpeed(175,50))
 function start(e){if(e.pointerType==='touch'&&e.buttons===1)events.value+='D'}`,
    `
 <button id="t" @touchstart="start" @touchmove="events+='M'" @touchend="events+='U'"
 @mousedown.right="events+='R'" @mouseup.right="events+='r'" @contextmenu.prevent="events+='X'">Tap</button>
 <p>{{events}} {{uefi.pointerSensitivity}} {{uefi.pointerAcceleration}}</p>`
  )
  const { pointer_input: touch, pointer } = ui.app,
    { x, y } = ui.id('t')
  touch(x + 2, y + 2, 1, 0, 1, 0)
  touch(x + 5, y + 5, 2, 0, 1, 0)
  touch(x + 5, y + 5, 0, 0, 1, 0)
  pointer(x + 5, y + 5, 3)
  pointer(x + 5, y + 5, 0)
  assert.ok(ui.find('DMURXr 175 50'), JSON.stringify(ui.texts()))
})

test('CSS cursors expose shape, local RGBA, hotspot and fallback, with checked bounds', async (t) => {
  const dir = await scratch(t)
  const png = new PNG({ width: 8, height: 8 })
  png.data.writeUInt32BE(0x78844aff, 0)
  await fs.writeFile(path.join(dir, 'cursor.png'), PNG.sync.write(png))
  const doc = `<template><main><div id="a">Draw</div><div id="b">Grab</div><div id="c">Hide</div></main></template>
 <style>#a{cursor:url("./cursor.png") 1 5,crosshair} #b{cursor:grab} #c{cursor:none}</style>`
  await fs.writeFile(path.join(dir, 'App.vue'), doc)
  const ui = await preview(dir)
  const { pointer, cursor_asset: asset, memory } = ui.app
  function point(id) {
    const { x, y } = ui.id(id)
    return pointer(x + 5, y + 5, 0)
  }
  assert.equal(point('a'), 3)
  assert.deepEqual([asset(1), asset(2), asset(3), asset(4)], [8, 8, 1, 5])
  assert.deepEqual([...new Uint8Array(memory.buffer, asset(0), 4)], [120, 132, 74, 255])
  assert.equal(point('b'), 5)
  assert.equal(asset(0), 0)
  assert.equal(point('c'), 9)
  await fs.writeFile(path.join(dir, 'App.vue'), doc.replace('1 5', '1 8'))
  assert.throws(() => compile(dir), /hotspot/)
})

test('Daybook edits, replays, checkpoints, and drops local text clips', async () => {
  const ui = await preview(example('editor'), 800, 600)
  const { id, tap, app, find } = ui
  const original = id('note').text
  assert.ok(id('note').focused)
  stroke(ui, 'a', 2)
  stroke(ui, 'c', 2)
  ui.type('a')
  assert.equal(id('note').text, 'a')
  stroke(ui, 'z', 2)
  assert.equal(id('note').text, original)
  stroke(ui, 'y', 2)
  assert.equal(id('note').text, 'a')
  stroke(ui, 's', 2)
  assert.ok(find('Snapshot in RAM'))
  stroke(ui, 'v', 2)
  assert.equal(id('note').text, 'a' + original)
  ui.click('Restore snapshot')
  assert.equal(id('note').text, 'a')
  const clip = id('clip1'),
    paper = id('note')
  app.pointer(clip.x + 10, clip.y + 10, 1)
  app.pointer(paper.x + 10, paper.y + 10, 2)
  app.pointer(paper.x + 10, paper.y + 10, 0)
  assert.equal(id('note').text, 'aObservation · ')
  tap('undo')
  assert.equal(id('note').text, 'a')
  tap('redo')
  assert.equal(id('note').text, 'aObservation · ')
  stroke(ui, 'a', 2)
  tap('clip0')
  assert.equal(id('note').text, '[ ] ')
})
test('a long textarea allocates larger storage only in projects using it', async (t) => {
  const long = 'Tape '.repeat(410).slice(0, 2047)
  const dir = await scratch(
    t,
    `<script setup>const text=ref('${long}')</script>
  <template><main><textarea id="t" v-model="text" maxlength="2047" rows="3"/><p>{{text.length}}</p></main></template>`
  )
  assert.match(compile(dir).body, /#define TEXT_CAP 2048/)
  const ui = await preview(dir)
  ui.type('X')
  assert.ok(ui.find('2047'))
  stroke(ui, 'a', 2)
  stroke(ui, 'x', 2)
  assert.ok(ui.find('0'))
  stroke(ui, 'v', 2)
  assert.equal(ui.id('t').text, long)
  assert.match(compile(example('counter')).body, /#define TEXT_CAP 256/)
})

test('graphical time, week, date-time and RGB editor commit or discard a private draft', async (t) => {
  const ui = await page(
    t,
    `const ink=ref('#122334')
  const clock=ref('23:47')
  const week=ref('2026-W11')
  const local=ref('2024-01-30T10:00')`,
    `
  <input id="time" type="time" v-model="clock"/>
  <input id="week" type="week" v-model="week"/>
  <input id="local" type="datetime-local" v-model="local"/>
  <input id="color" type="color" v-model="ink"/>
  <p>{{ ink }}</p><progress/>`
  )
  const { key, pointer } = ui.app
  const pixels = ui.rgb.slice()
  ui.app.advance(540)
  assert.notDeepEqual(ui.rgb, pixels)
  const { x, y, h } = ui.id('time')
  ui.tap('time', 0.96)
  pointer(x + 36, y + h + 24, 1)
  pointer(x + 36, y + h + 24, 0)
  key(65537)
  key(right)
  assert.equal(ui.id('time').text, '23:47')
  key(13)
  assert.equal(ui.id('time').text, '00:48')
  ui.tap('week', 0.96)
  key(65542)
  key(end)
  key(13)
  assert.equal(ui.id('week').text, '2027-W52')
  ui.tap('local', 0.96)
  key(65542)
  key(13)
  key(right)
  key(65540)
  assert.equal(ui.id('local').text, '2024-01-30T10:00')
  key(13)
  key(65542)
  key(13)
  key(right)
  key(13)
  assert.equal(ui.id('local').text, '2024-02-29T11:00')
  ui.tap('color')
  key(65542)
  key(home)
  key(65537)
  key(end)
  key(65537)
  key(left)
  key(13)
  assert.ok(ui.find('#00ff33'))
})

test('observers and matching shortcuts run in template order and .stop only blocks ancestors', async (t) => {
  const ui = await page(
    t,
    `const log=ref('')
     const text=ref('')`,
    `<section @keydown="log+='p'">
       <input id="entry" v-model="text" @keydown="log+='a'" @keydown.s.ctrl.stop="log+='b'"
         @keydown.ctrl.s.exact="log+='c'" @keydown.exact.s="log+='d'" @keydown.s="log+='e'"/>
       <p id="log">{{log}}</p>
     </section>`
  )
  stroke(ui, 's', 2)
  assert.equal(ui.id('log').text, 'abce')
  stroke(ui, 's', 3)
  assert.equal(ui.id('log').text, 'abceabe')
  stroke(ui, 's')
  assert.equal(ui.id('log').text, 'abceabeadep')
  stroke(ui, 'j')
  assert.equal(ui.id('log').text, 'abceabeadepap')
  assert.equal(ui.id('entry').text, 'j')
})

test('.once is private to each listener and resets only on a fresh mount', async (t) => {
  const ui = await page(
    t,
    `const log=ref('')
     const open=ref(true)
     const visible=ref(true)`,
    `<button id="listener" v-if="open" v-show="visible"
        @keydown.x.once="log+='x'" @keydown.y.once="log+='y'"
        @click.once="log+='c'" @click.self.once="log+='s'">Test</button>
     <button id="display" @click="visible=!visible">Show</button>
     <button id="mount" @click="open=!open">Mount</button>
     <p id="log">{{log}}</p>`
  )
  const check = () => {
    ui.tap('listener')
    stroke(ui, 'x')
    stroke(ui, 'y')
    stroke(ui, 'x')
    ui.tap('listener')
  }
  check()
  assert.equal(ui.id('log').text, 'csxy')
  ui.tap('display')
  ui.tap('display')
  check()
  assert.equal(ui.id('log').text, 'csxy')
  ui.tap('mount')
  ui.tap('mount')
  check()
  assert.equal(ui.id('log').text, 'csxycsxy')
  assert.equal(ui.fault(), '')
})
