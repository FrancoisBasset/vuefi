import test from 'node:test'
import assert from 'node:assert/strict'
import { compile } from '../src/compiler/index.js'
import { preview, scratch } from './support.js'

test('transition starts on hover, interpolates, reverses in flight and goes idle', async (t) => {
  const ui = await preview(
    await scratch(
      t,
      `<template>
    <main><button id="hot">Launch</button></main>
    </template><style>
    button{width:120px;height:60px;background:#102040;border:0;outline-width:0;
      transition:background-color 200ms linear, width 100ms linear 50ms}
    button:hover{background:#9040c0;width:180px}
    </style>`
    ),
    400,
    240
  )
  const pixel = () => ui.rgb[13 * 400 + 13]
  assert.equal(pixel(), 0x102040)
  assert.equal(ui.app.advance(20), 0)
  ui.app.pointer(16, 35, 0)
  assert.equal(pixel(), 0x102040)
  assert.equal(ui.app.advance(100), 1)
  assert.equal(pixel(), 0x503080)
  assert.equal(ui.id('hot').w, 150)
  ui.app.pointer(350, 55, 0)
  ui.app.advance(100)
  assert.equal(pixel(), 0x302860)
  assert.equal(ui.id('hot').w, 135)
  ui.app.advance(100)
  assert.equal(ui.id('hot').w, 120)
  assert.equal(pixel(), 0x102040)
  assert.equal(ui.app.advance(20), 0)
})
test('keyframes use elapsed time, support pauses, alternate repeats and hold the final pose', async (t) => {
  const ui = await preview(
    await scratch(
      t,
      `<script setup>const pause=ref(false)</script>
    <template><main>
      <div id="dot" :class="{freeze:pause}" />
      <button id="toggle" @click="pause=!pause">Pause</button>
    </main></template>
    <style>
    @keyframes glide{
      from{transform:translateX(0px);opacity:0}
      50%{background:#0000ff}
      to{transform:translateX(100px);opacity:1}
    }
    #dot{width:32px;height:32px;background:#ff0000;animation:glide 1s linear 100ms 2 alternate both}
    #dot.freeze{animation-play-state:paused}
    </style>`
    ),
    400,
    240
  )
  assert.equal(ui.rgb[12 * 400 + 12], 0xffffff)
  ui.app.advance(600)
  assert.equal(ui.id('dot').x, 58)
  assert.equal(ui.rgb[12 * 400 + 62], 0x8080ff)
  ui.tap('toggle')
  ui.app.advance(1200)
  assert.equal(ui.id('dot').x, 58)
  ui.tap('toggle')
  ui.app.advance(500)
  assert.equal(ui.id('dot').x, 108)
  assert.equal(ui.rgb[12 * 400 + 112], 0xff0000)
  ui.app.advance(400)
  assert.equal(ui.id('dot').x, 68)
  ui.app.advance(600)
  assert.equal(ui.id('dot').x, 8)
  assert.equal(ui.rgb[12 * 400 + 12], 0xffffff)
  assert.equal(ui.app.advance(50), 0)
})
test('unknown animation and unsupported transform fail with a source location', async (t) => {
  for (const [css, error] of [
    ['animation:unknown 20s', /Missing @keyframes/],
    ['transform:perspective(10px)', /translate/],
    ['transition:all 2min', /duration/]
  ]) {
    const dir = await scratch(t, `<template><p>Hello</p></template><style>p{${css}}</style>`)
    assert.throws(
      () => compile(dir),
      (e) => error.test(e.message) && e.message.includes('App.vue')
    )
  }
})

test('transformed groups use inverse hit coordinates and composite opacity without covering siblings', async (t) => {
  const ui = await preview(
    await scratch(
      t,
      `
    <script setup>const count=ref(0)</script>
    <template><main>
      <section><button id="hot" @click="count++">G</button></section>
      <p>Hits {{count}}</p>
    </main></template>
    <style>
    main{padding:0;gap:0}
    section{width:100px;height:40px;margin:50px 0 50px 60px;transform:rotate(90deg)}
    button{width:100px;height:40px;background:#ff0000;border:0;outline-width:0}
    </style>`
    ),
    300,
    200
  )
  const pixel = (x, y) => ui.rgb[y * 300 + x]
  assert.equal(pixel(100, 24), 0xff0000)
  assert.equal(pixel(147, 66), 0xffffff)
  ui.app.pointer(148, 68, 1)
  assert.ok(ui.find('Hits 0'))
  ui.app.pointer(100, 24, 1)
  assert.ok(ui.find('Hits 1'))
})
test('scale and filters affect only the cropped native surface, including descendants', async (t) => {
  const ui = await preview(
    await scratch(
      t,
      `
    <template><main>
      <section><div/></section>
      <aside/>
      <article/>
      <footer/>
    </main></template>
    <style>
      main{padding:30px;gap:30px}
      section,aside,article,footer{width:80px;height:24px;background:red}
      div{width:40px;height:24px;background:blue}
      section{transform:scale(1.5);filter:invert(100%)}
      aside{filter:grayscale(1)}
      article{filter:blur(4px)}
    </style>`
    ),
    300,
    240
  )
  const pixel = (x, y) => ui.rgb[y * 300 + x]
  assert.equal(pixel(12, 30), 0xffff00)
  assert.equal(pixel(7, 30), 0xffffff)
  assert.equal(pixel(120, 39), 0x00ffff)
  assert.equal(pixel(40, 90), 0x363636)
  assert.ok(pixel(30, 145) > 0xff0000 && pixel(30, 145) < 0xffffff)
  assert.equal(pixel(37, 148), 0xff0000)
  assert.equal(pixel(39, 201), 0xff0000)
})
test('opacity, transform and keyframes coexist with native SVG, Canvas and frame updates', async (t) => {
  const ui = await preview(
    await scratch(
      t,
      `<script setup>
    const frames=ref(0)
    function draw(c){ c.fillStyle="#aabbcc"; c.fillRect(0,0,50,20) }
    onFrame(()=>{frames.value++})
    </script><template><main>
      <div id="moving"><svg width="20" height="20"><rect width="20" height="20" fill="#112233"/></svg></div>
      <canvas width="50" height="20" @draw="draw"/>
      <p>{{frames}}</p>
    </main></template>
    <style>@keyframes slide{from{transform:translateX(0px)}to{transform:translateX(50px)}}
    #moving{animation:slide 1s linear both}</style>`
    ),
    320,
    200
  )
  ui.app.advance(400)
  assert.equal(ui.id('moving').x, 28)
  assert.ok(ui.rgb.includes(0x112233) && ui.rgb.includes(0xaabbcc))
  assert.ok(ui.find('1'))
})

test('Transition keeps its child through leave, drops it at duration, and applies named enter classes', async (t) => {
  const ui = await preview(
    await scratch(
      t,
      `
    <script setup>const shown=ref(false)</script>
    <template><main>
      <button id="toggle" @click="shown=!shown">Toggle</button>
      <Transition name="fade" :duration="300">
        <p v-if="shown">Alert</p>
      </Transition>
      <p>After</p>
    </main></template>
    <style>
    p{background:black}
    .fade-enter-active,.fade-leave-active{transition:opacity 200ms linear}
    .fade-enter-from,.fade-leave-to{opacity:0}
    </style>`
    ),
    400,
    240
  )
  assert.ok(!ui.find('Alert'))
  ui.tap('toggle')
  const ink = () => ui.rgb[(ui.find('Alert').y + 2) * 400 + 12]
  assert.equal(ink(), 0xffffff)
  ui.app.advance(20)
  ui.app.advance(100)
  assert.ok(ink() > 0 && ink() < 0xffffff)
  ui.app.advance(200)
  assert.equal(ink(), 0)
  const y = ui.find('After').y
  ui.tap('toggle')
  ui.app.advance(20)
  ui.app.advance(100)
  assert.ok(ink() > 0 && ink() < 0xffffff)
  assert.equal(ui.find('After').y, y)
  ui.app.advance(180)
  assert.ok(!ui.find('Alert'))
  assert.ok(ui.find('After').y < y)
})

test('native CSS events are coalesced per element, respect delay, complete once and stay idle', async (t) => {
  const ui = await preview(
    await scratch(
      t,
      `
    <script setup>const steps=ref(0)
    const moving=ref(false)
    const active=ref(false)</script>
    <template><main>
      <div @animationstart="steps++" @animationiteration="steps++" @animationend="steps++"/>
      <button id="hot" @click="active=!active" :class="{active}"
          @transitionstart="moving=true" @transitionend="moving=false">Move</button>
      <p>{{steps}} {{moving}}</p>
    </main></template>
    <style>
    @keyframes foo{from{width:0}to{width:80px}}
    div{animation:foo 100ms linear 50ms 2 forwards}
    button{width:80px;transition:width 80ms, color 120ms}
    .active{width:130px;color:red}
    </style>`
    ),
    400,
    240
  )
  assert.ok(ui.find('0 false'))
  ui.app.advance(50)
  assert.ok(ui.find('1 false'))
  ui.app.advance(100)
  assert.ok(ui.find('2 false'))
  ui.tap('hot')
  assert.ok(ui.find('2 true'))
  ui.app.advance(100)
  assert.ok(ui.find('3 true'))
  ui.app.advance(20)
  assert.ok(ui.find('3 false'))
  assert.equal(ui.app.advance(1000), 0)
})
