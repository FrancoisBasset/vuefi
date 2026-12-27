// Run the same visual, pointer and captured sound checks against both a
// fresh build and the exact bytes exported for download.
import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'
import { waitForFrame } from './ovmf.js'
import { checkSpeakers } from './speakers.js'

function samePanel(ui, id) {
  const { x, y, w, h } = ui.id(id)
  return (f) => {
    for (let j = y; j < y + h; j++)
      for (let i = x; i < x + w; i++) if (f.rgb[j * f.w + i] !== ui.rgb[j * f.w + i]) return false
    return true
  }
}

export async function testStudio({ ui, shot, keys, input, move, capture, until, sound }) {
  const first = await waitForFrame(shot, ui)
  await capture('studio-start', first)
  const film = ui.id('film')
  function changed(frame) {
    let different = 0
    for (let y = film.y; y < film.y + film.h; y += 2)
      for (let x = film.x; x < film.x + film.w; x += 2) {
        const offset = y * frame.w + x
        if (first.rgb[offset] !== frame.rgb[offset]) different++
      }
    return different > (film.w * film.h) / 100
  }
  await keys('f1')
  await until(changed, 'moving boat')
  await delay(1100)
  await keys('f1', 'f6', 'f4')
  ui.app.key(65552)
  ui.app.key(65550)
  assert.ok(ui.find('00:01'))
  await waitForFrame(shot, ui)
  await keys('f2', 'r', 'e', 'd', 'ret')
  ui.app.key(65548)
  ui.type('red')
  ui.app.key(13)
  assert.ok(ui.find('4 / 6') && ui.find('red'))
  await capture('studio-mark', await waitForFrame(shot, ui))
  const ruler = ui.id('ruler')
  const y = ruler.y + 38
  // Target the middle of a frame, not the exact boundary. Older tablet
  // firmwares round the absolute coordinate down by one display pixel.
  const atFrame = (n) => ruler.x + Math.floor(((n + 0.5) * ruler.w) / 288)
  let x = atFrame(144)
  await move(x, y)
  ui.app.pointer(x, y, 0)
  await waitForFrame(shot, ui, { x, y })
  await input('mouse_button 1')
  ui.app.pointer(x, y, 1)
  assert.equal(ui.id('time').text, '06:00')
  await waitForFrame(shot, ui, { x, y })
  x = atFrame(72)
  await move(x, y)
  ui.app.pointer(x, y, 1)
  await input('mouse_button 0')
  ui.app.pointer(x, y, 0)
  assert.equal(ui.id('time').text, '03:00')
  await capture('studio-scrub', await waitForFrame(shot, ui, { x, y }))
  const wav = await sound()
  const at = wav.indexOf('data') + 8
  let loud = 0,
    stereo = 0
  for (let i = at; i + 3 < wav.length; i += 4) {
    const l = wav.readInt16LE(i),
      r = wav.readInt16LE(i + 2)
    if (Math.abs(l) > 100) loud++
    if (Math.abs(l - r) > 100) stereo++
  }
  assert.ok(loud > 12000 && stereo > 12000, 'stereo surf on the HDA device')
}

export async function testSignal(t, { screen, ui, keys, until, capture, sound }) {
  const still = samePanel(ui, 'card')
  assert.ok(still(screen))
  for (const [k, id] of [
    ['l', 'left'],
    ['r', 'right'],
    ['b', 'both']
  ]) {
    ui.app.key(k.charCodeAt(0))
    await keys(k)
    const active = samePanel(ui, id)
    const label = samePanel(ui, 'keys')
    await until((f) => active(f) && label(f), 'selected output and shortcut ' + id)
    await delay(1550)
    ui.app.advance(1600)
  }
  await keys('v')
  await until((f) => !still(f), 'moving hand')
  await delay(1200)
  await capture('testcard-hda')
  checkSpeakers(t, await sound())
}

export async function testSilent({ screen, ui, keys, move, input, until, capture }) {
  const still = samePanel(ui, 'card')
  assert.ok(still(screen))
  assert.ok(screen.rgb.includes(0xa33324), 'missing output warning')
  assert.ok(screen.rgb.includes(0xf3f2ef), 'disabled channels')
  await keys('l')
  await move(125, 215)
  ui.app.pointer(125, 215, 0)
  await input('mouse_button 1')
  await input('mouse_button 0')
  ui.app.pointer(125, 215, 1)
  ui.app.pointer(125, 215, 0)
  const coords = samePanel(ui, 'coordinates'),
    buttons = samePanel(ui, 'buttons')
  await until((f) => coords(f) && buttons(f), 'tablet coordinates and click')
  await keys('v')
  const motion = await until((f) => !still(f) && f.rgb.includes(0xa33324), 'movie without sound')
  await capture('testcard-silent', motion)
}
