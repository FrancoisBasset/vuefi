import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import test from 'node:test'
import { build } from '../src/build.js'
import { makeGif, hues, sequence } from './gif.js'
import { scratch, example, preview, makeRecipe } from './support.js'
import { ffmpeg } from './film.js'

test('GIF from FAT restores previous pixels and transparency, uses frame delays and honors finite loops', async (t) => {
  const dir = await scratch(t)
  const original = await makeGif(dir)
  assert.ok(original.length > 65536)
  const { data, iso } = await build(dir)
  const image = await fs.readFile(iso)
  assert.ok(image.includes(original) && image.includes('TEST.GIF;1'))
  assert.ok(!data.includes(original))
  const ui = await preview(dir, 800, 600)
  const { app, click } = ui
  function see(text) {
    assert.ok(ui.find(text), ui.texts())
  }
  const colors = ['11001111', '12201111', '31001111', '00021112']
  function check(frame, playing = 'Playing') {
    see(playing + ' ' + frame)
    const { x, y } = ui.id('pic')
    for (let j = 0; j < 216; j++)
      for (let i = 0; i < 432; i++) {
        const expected = hues[colors[frame][Math.floor(j / 108) * 4 + Math.floor(i / 108)]]
        assert.equal(ui.rgb[(y + j) * 800 + x + i], expected)
      }
  }
  see('1 / 0 / 432 x 216')
  check(0)
  app.advance(99)
  check(0)
  app.advance(1)
  check(1)
  click('Pause')
  app.advance(400)
  check(1, 'Paused')
  click('Play')
  app.advance(70)
  check(2)
  app.advance(120)
  check(3)
  app.advance(110)
  check(0)
  app.advance(399)
  check(3)
  app.advance(1)
  check(3, 'Ended')
  click('Play')
  check(0)
  app.advance(175)
  check(2)
  click('Stop')
  check(0, 'Paused')
  click('once.gif')
  app.advance(400)
  check(3, 'Ended')
  click('loop.gif')
  app.advance(820)
  check(0)
  app.advance(85)
  check(1)
  click('Show or hide')
  app.advance(70)
  click('Show or hide')
  check(0)
  click('still.gif')
  app.advance(850)
  check(0, 'Still')
  see('5 / 0 / 4 x 2')
  click('bad.gif')
  see('Invalid or unsupported GIF')
  see('5 / 1 / 0 x 0')
  click('short.gif')
  check(0)
  app.advance(105)
  see('Invalid or unsupported GIF')
  see('6 / 2 / 0 x 0')
  app.advance(800)
  see('6 / 2 / 0 x 0')
  click('test.gif')
  check(0)
  see('7 / 2 / 432 x 216')
})

test('native GIF reproduces all 48 frames of the viewer attachment and Canvas sees the current pixels', async (t) => {
  const dir = await scratch(
    t,
    `<script setup>
    const pic=ref(null)
    function paint(c){ c.drawImage(pic.value,0,0) }
  </script>
  <template><main>
    <link rel="attachment" href="./aurora.gif"/>
    <img id="image" ref="pic" :file="'\\\\EFI\\\\AURORA.GIF'"/>
    <canvas id="copy" width="320" height="180" @draw="paint"/>
    <p>Frame {{pic.currentFrame}}</p>
  </main></template>`
  )
  await fs.copyFile(path.join(example('viewer'), 'aurora.gif'), path.join(dir, 'aurora.gif'))
  await ffmpeg(dir, [
    '-ignore_loop',
    '1',
    '-i',
    'aurora.gif',
    '-fps_mode',
    'passthrough',
    '-pix_fmt',
    'rgb24',
    '-f',
    'rawvideo',
    'decoded.rgb'
  ])
  const reference = await fs.readFile(path.join(dir, 'decoded.rgb'))
  const ui = await preview(dir, 400, 480)
  assert.equal(reference.length, 320 * 180 * 3 * 48)
  const panels = [ui.id('image'), ui.id('copy')]
  for (let f = 0; f <= 48; f++) {
    assert.ok(ui.find('Frame ' + (f % 48)), ui.texts())
    for (const { x, y } of panels) {
      for (let j = 0; j < 180; j++) {
        for (let i = 0; i < 320; i++) {
          const expected = reference.readUIntBE(3 * ((f % 48) * 320 * 180 + j * 320 + i), 3)
          const actual = ui.rgb[(y + j) * 400 + x + i]
          if (actual !== expected)
            assert.fail(
              'frame ' +
                f +
                ', pixel ' +
                i +
                ',' +
                j +
                ' at ' +
                y +
                ' expected ' +
                expected.toString(16) +
                ' got ' +
                actual.toString(16)
            )
        }
      }
    }
    ui.app.advance(80)
  }
})
test('the image guide can open the original GIF from its EFI directory and pause it', async (t) => {
  const dir = await scratch(t)
  await makeRecipe(dir, 'images')
  const pathVue = path.join(dir, 'App.vue')
  const source = await fs.readFile(pathVue, 'utf8')
  await fs.writeFile(pathVue, source.replace('<main>', '<main><link rel="attachment" href="./aurora.gif"/>'))
  await fs.copyFile(path.join(example('viewer'), 'aurora.gif'), path.join(dir, 'aurora.gif'))
  const ui = await preview(dir, 800, 600)
  ui.tap('picker')
  for (const key of [13, 97, 13]) ui.app.key(key)
  assert.ok(ui.find('320 × 180') && ui.find('Pause'), ui.texts())
  ui.click('Pause')
  ui.app.advance(320)
  assert.ok(ui.find('Lecture'))
})
test('concurrent GIFs use independent restore buffers and playback state', async (t) => {
  const dir = await scratch(
    t,
    `<script setup>
    const a=ref(null)
    const b=ref(null)
  </script>
  <template><main>
    <link rel="attachment" href="./loop.gif"/>
    <img id="a" ref="a" :file="'\\\\EFI\\\\LOOP.GIF'"/>
    <img id="b" ref="b" :file="'\\\\EFI\\\\LOOP.GIF'"/>
    <p>{{a.currentFrame}} / {{b.currentFrame}} / {{a.paused}} / {{b.paused}}</p>
    <button @click="a.toggle()">A</button>
    <button @click="b.toggle()">B</button>
  </main></template>`
  )
  await fs.writeFile(path.join(dir, 'loop.gif'), sequence(0, 20))
  const ui = await preview(dir, 400, 360)
  const sample = (name) => ui.rgb[(ui.id(name).y + 11) * 400 + ui.id(name).x + 30]
  function check(text, l, r) {
    assert.ok(ui.find(text), ui.texts())
    assert.equal(sample('a'), l)
    assert.equal(sample('b'), r)
  }
  ui.click('A')
  ui.app.advance(110)
  check('0 / 1 / true / false', hues[1], hues[2])
  ui.click('A')
  ui.app.advance(100)
  check('1 / 2 / false / false', hues[2], hues[1])
  ui.click('B')
  ui.app.advance(100)
  check('2 / 2 / false / true', hues[1], hues[1])
})
