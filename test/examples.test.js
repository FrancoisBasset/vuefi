import test from 'node:test'
import assert from 'node:assert/strict'
import { example, preview, simulate } from './support.js'
import { build } from '../src/build.js'
import { templates } from '../src/scaffold.js'
import { gallery, showcase } from '../tools/gallery.js'

test('all starter screens and galleries fit at 800×600 and 1280×800', async (t) => {
  for (const name of [...templates.keys(), 'gallery', 'showcase'])
    await t.test(name, async () => {
      const { data } = await build(
        name === 'gallery' ? gallery : name === 'showcase' ? showcase : example(name),
        { preview: true }
      )
      for (const [w, h] of [
        [800, 600],
        [1280, 800]
      ]) {
        const ui = await simulate(data, w, h)
        assert.ok(ui.texts().length > 1)
        for (const node of ui.nodes()) {
          assert.ok(
            node.x >= 0 && node.y >= 0 && node.x + node.w <= w && node.y + node.h <= h,
            `${name} at ${w}×${h} overflows ${JSON.stringify(node)}`
          )
        }
      }
    })
})

test('setup applies and resets preferences without writing to firmware', async () => {
  const ui = await preview(example('setup'), 800, 600)
  const { id, tap, find } = ui
  tap('contrast')
  assert.ok(id('contrast').checked)
  assert.equal(ui.rgb[318 * 800 + 216], 0)
  tap('gap', 0.95)
  assert.ok(find('Spacing · 18 px'))
  tap('mouse')
  tap('speed', 0.99)
  tap('accel', 0)
  assert.ok(find('Speed · 300%') && find('Acceleration · 0%'))
  ui.click('Reset pointer')
  assert.ok(find('Speed · 100%') && find('Acceleration · 100%'))
  tap('options')
  tap('confirm')
  assert.equal(id('confirm').checked, false)
  ui.app.key(114)
  assert.ok(find('Defaults restored'))
  assert.ok(find('Spacing · 12 px'))
  assert.equal(id('contrast').checked, false)
  ui.click('Exit setup')
  assert.ok(find('Exit setup?'))
  assert.equal(ui.app.exited(), 0)
  ui.click('Stay')
  assert.equal(ui.app.exited(), 0)
})
test('counter handles keyboard, click, branches and a ten-step loop', async () => {
  const ui = await preview(example('counter'))
  const { key } = ui.app
  assert.ok(ui.find('0'))
  key(13)
  assert.ok(ui.find('1'))
  const bounds = ui.find('− Subtract')
  key(9)
  assert.deepEqual(ui.find('− Subtract'), bounds)
  assert.equal(ui.rgb[0], 0x0c101a)
  key(32)
  assert.ok(ui.find('0'))
  for (let i = 0; i < 10; ++i) key(65539)
  assert.ok(ui.find('Another ten in the bank!'))
  ui.click('Reset')
  assert.ok(ui.find('0'))
  ui.click('− Subtract')
  assert.ok(ui.find('0'))
  key(65540)
  assert.equal(ui.app.exited(), 1)
})

test('hello edits Latin-1 text and goes back without losing state', async () => {
  const ui = await preview(example('hello'))
  for (const c of 'Anaïs!') ui.app.key(c.charCodeAt(0))
  ui.app.key(8)
  ui.app.key(13)
  assert.ok(ui.find('Hello, Anaïs!'))
  ui.click('Start over')
  assert.ok(ui.find('Anaïs'))
})

test('dashboard renders isolated prop values and ticks', async () => {
  const ui = await preview(example('dashboard'))
  assert.ok(ui.find('192 MiB'))
  assert.ok(ui.find('0 s'))
  ui.app.tick(2026, 12, 25, 16, 15, 1, 1)
  assert.ok(ui.find('1 s'))
  assert.ok(ui.find('16:15:01'))
  ui.click('View devices →')
  assert.ok(ui.find('1280 px'))
  assert.ok(ui.find('800 px'))
  ui.click('← Overview')
  assert.ok(ui.find('192 MiB'))
})

test('calculator performs four integer operations, chaining and error recovery', async () => {
  const ui = await preview(example('calculator'))
  for (const [sequence, expected] of [
    ['12+5=', '17'],
    ['7−9=', '-2'],
    ['48÷5=', '9'],
    ['6×7=', '42'],
    ['6×7−2=', '40'],
    ['8÷0=', 'Cannot divide by zero'],
    ['999999999×2=', 'Result too large'],
    ['999999999+1=', 'Result too large'],
    ['0−8÷3=', '-2']
  ]) {
    ui.click('AC')
    for (const key of sequence) ui.click(key)
    assert.ok(ui.find(expected), sequence + ' yielded ' + ui.texts().join(', '))
  }
  for (const key of 'c24*3=') ui.app.key(key.charCodeAt(0))
  assert.ok(ui.find('72'))
  ui.app.key(8)
  assert.ok(ui.find('0'))
})

test('explorer navigates an isolated volume and reads file metadata', async () => {
  const ui = await preview(example('explorer'))
  ui.click('→ EFI')
  assert.ok(ui.find('\\EFI'))
  ui.click('• DEMO.EFI')
  assert.ok(ui.find('98304 bytes'))
  ui.click('Up')
  ui.click('• README.TXT')
  assert.ok(ui.find('745 bytes'))
  ui.app.key(65552)
  assert.ok(ui.find('FS1: EXTRAS / 42 MiB free'))
  ui.click('• NOTES.TXT')
  assert.ok(ui.find('120 bytes'))
  ui.click('F6 · Volume')
  assert.ok(ui.find('• README.TXT'))
})

test('diagnostics changes view, rescans the volume and exits', async () => {
  const ui = await preview(example('diagnostics'))
  assert.ok(ui.find('VueFI Preview'))
  ui.click('Inspect volume →')
  assert.ok(ui.find('Application volume'))
  ui.click('← Firmware')
  ui.click('Exit')
  assert.ok(ui.app.exited())
})

test('Night Shift has a reachable win, timer and reset', async () => {
  const ui = await preview(example('game'))
  const { key, tick } = ui.app
  for (let i = 0; i < 3; i++) {
    key(13)
    tick(2026, 12, 25, 16, 15, i + 1, 1)
    if (i !== 2) for (let j = 0; j < 4; ++j) key(9)
  }
  assert.ok(ui.find('Perfect darkness!'))
  assert.ok(ui.find('3 moves / 2 s'))
  for (const solution of [
    [0, 2, 6, 8],
    [1, 2, 3, 5, 7],
    [0, 1, 2, 4, 6, 7, 8]
  ]) {
    ui.click('Next level')
    const buttons = ui.nodes().filter((n) => n.w === 76 && n.h === 76)
    assert.equal(buttons.length, 9)
    for (const i of solution) ui.app.pointer(buttons[i].x + 10, buttons[i].y + 10, 1)
    assert.ok(ui.find('Perfect darkness!'))
  }
  ui.click('Play again')
  assert.ok(ui.find('0 moves / 0 s'))
})

test('launcher routes component emits and never executes an image in preview', async () => {
  const ui = await preview(example('boot'))
  ui.click('System monitor →')
  assert.ok(ui.find('Test image launch in QEMU'))
  ui.click('Return to firmware')
  assert.ok(ui.app.exited())
})

test('the eight widget panels are navigable and interactive at either screen size', async () => {
  const { data } = await build(example('widgets'), { preview: true })
  for (const [w, h] of [
    [800, 600],
    [1280, 800]
  ]) {
    const ui = await simulate(data, w, h)
    for (const name of [
      'Inputs',
      'Choices',
      'Pickers',
      'Actions',
      'Feedback',
      'Records',
      'Graphics',
      'Media'
    ]) {
      ui.tap(name)
      for (const node of ui.nodes())
        assert.ok(
          node.x >= 0 && node.y >= 0 && node.x + node.w <= w && node.y + node.h <= h,
          JSON.stringify(node)
        )
      switch (name) {
        case 'Inputs':
          ui.tap('name', 0.9)
          ui.type('!')
          assert.equal(ui.id('name').text, 'Ada!')
          break
        case 'Choices':
          ui.tap('gift')
          assert.ok(ui.find('Pear · 2 kg Gift'))
          break
        case 'Pickers':
          ui.tap('level', 0.99)
          assert.ok(ui.find('Level · 100%'))
          break
        case 'Actions':
          ui.click('Fill example')
          ui.click('Save')
          assert.ok(ui.find('Welcome, Ada!'))
          break
        case 'Feedback':
          ui.click('Set to full')
          ui.click('Fill')
          assert.ok(ui.find('Charge · 100%'))
          break
        case 'Records':
          ui.tap('add')
          ui.tap('done4')
          assert.ok(ui.find('2 / 4 complete'))
          break
        case 'Graphics':
          ui.tap('size', 0.99)
          assert.ok(ui.find('Radius · 75 px'))
          break
        case 'Media':
          assert.ok(ui.find('Audio sample'))
          break
      }
    }
    ui.tap('next')
    assert.equal(ui.id('name').text, 'Ada')
    assert.ok(ui.find('9 views opened'))
  }
})

test('Field radio plays a stereo playlist, meters real samples and advances after the last track', async () => {
  const ui = await preview(example('audio'), 800, 600)
  const { app } = ui
  function meter() {
    return ui
      .nodes()
      .filter((n) => n.h === 7)
      .map((n) => n.w)
  }
  assert.deepEqual(meter(), [300, 0, 300, 0])
  app.key(32)
  app.advance(920)
  assert.ok(ui.find('PLAYING / STEREO'), ui.texts())
  const buf = app.pcm(480, 0)
  assert.ok(buf)
  const samples = new Int16Array(app.memory.buffer, buf, 960)
  const peak = (ch) =>
    Math.round((Math.max(...samples.filter((s, i) => i % 2 === ch).map(Math.abs)) * 100) / 32768) * 3
  assert.deepEqual(meter(), [300, peak(0), 300, peak(1)])
  ui.tap('pan', 0.99)
  assert.ok(meter()[1] === 0 && meter()[3] > 0)
  ui.tap('pan', 0.01)
  assert.ok(meter()[1] > 0 && meter()[3] === 0)
  const reset = ui.find('-100')
  assert.ok(reset.x + reset.w <= ui.id('sound').x + ui.id('sound').w)
  ui.click('-100')
  assert.ok(meter()[1] > 0 && meter()[3] > 0)
  ui.click('High tide')
  assert.ok(ui.find('02 / SHORELINE'))
  app.key(109)
  assert.deepEqual(meter(), [300, 0, 300, 0])
  assert.equal(app.pcm(480, 0), 0)
  app.key(109)
  app.key(110)
  assert.ok(ui.find('03 / NIGHT TRAIN'))
  ui.click('Repeat one')
  app.advance(4500)
  app.advance(4000)
  assert.ok(ui.find('01 / GREENHOUSE'))
  assert.ok(app.pcm(480, 0))
  app.key(32)
  assert.ok(ui.find('STANDBY / STEREO'))
})

test('media library browses packaged images, WAV and VFM, switches drives and selects the audio track', async () => {
  const ui = await preview(example('library'), 800, 600)
  const { key, advance, pcm } = ui.app
  assert.ok(ui.find('ISLE.BMP') && ui.find('TIDE.WAV'))
  assert.equal(pcm(1024, 0), 0)
  ui.click('ISLE.BMP')
  assert.ok(ui.find('240 × 136'))
  assert.ok(ui.rgb.includes(0xf6f1bc))
  ui.click('TIDE.WAV')
  assert.ok(pcm(1024, 0))
  advance(1300)
  assert.ok(ui.find('1 / 8 seconds'))
  const video = ui.texts().find((t) => t.endsWith('.VFM'))
  ui.click(video)
  assert.ok(ui.find('Audio only'))
  assert.ok(pcm(1024, 0))
  ui.click('Audio only')
  assert.ok(ui.find('0 / 4 seconds'))
  ui.click('Video')
  key(65553)
  assert.ok(ui.find('Cove') && ui.find('Audio only'), ui.texts().join(' '))
  assert.ok(pcm(1024, 0))
  const frame = ui.rgb.slice()
  advance(500)
  assert.notDeepEqual(frame, ui.rgb)
  ui.click('Audio only')
  assert.ok(ui.find('0 / 12 seconds'))
  assert.ok(pcm(1024, 0))
  ui.click('Video')
  assert.ok(ui.id('direct').w > 0)
  ui.click('DEMO.EFI')
  assert.ok(ui.find('Unsupported file. Choose an image, a movie or an audio track.'))
  key(65552)
  assert.ok(ui.find('FS1: EXTRAS'))
  key(65549)
  assert.ok(ui.find('240 × 136'))
  key(65550)
  advance(2200)
  assert.ok(ui.find('2 / 8 seconds'))
  key(65548)
  assert.ok(ui.find('First light'))
  assert.equal(pcm(1024, 0), 0)
})

test('viewer zoom, drag, rotation, fit and timer have independent state', async () => {
  const ui = await preview(example('viewer'), 800, 600)
  const { key, pointer, advance } = ui.app
  const p = ui.id('photo')
  key(65539)
  assert.ok(ui.find('Saltwater'))
  ui.click('Zoom')
  assert.equal(ui.id('photo').w, p.w * 2)
  const { x, y } = ui.id('photo')
  pointer(355, 300, 1)
  pointer(400, 332, 2)
  pointer(400, 332, 0)
  assert.equal(ui.id('photo').x, x + 45)
  assert.equal(ui.id('photo').y, y + 32)
  ui.click('Fit')
  assert.equal(ui.id('photo').w, p.w)
  assert.ok(ui.rgb.includes(0xf6f1bc))
  ui.click('Rotate')
  assert.equal(ui.rgb[(p.y + 10) * 800 + p.x + 10], 0x0c0a12)
  ui.click('Slide show')
  advance(3600)
  assert.ok(ui.find('Lunar valley'))
  ui.click('Pause')
  advance(3600)
  assert.ok(ui.find('Lunar valley'))
  ui.tap('gif')
  assert.ok(ui.find('Animated GIF') && ui.find('Pause GIF'))
  const rect = ui.id('photo')
  const slice = () => ui.rgb.slice(rect.y * 800, (rect.y + rect.h) * 800)
  const first = slice()
  advance(320)
  key(103)
  const pause = slice()
  assert.ok(pause.some((c, i) => c !== first[i]))
  advance(1000)
  assert.deepEqual(slice(), pause)
  key(65543)
  assert.deepEqual(slice(), first)
  ui.click('Next →')
  assert.ok(ui.find('Try GIF'))
})

test('sketch freehand strokes, previewed shapes, erasing and one-step bitmap history', async () => {
  const ui = await preview(example('sketch'), 800, 600)
  const { x, y } = ui.id('paper')
  const pixel = (i, j) => ui.rgb[(y + j) * 800 + x + i]
  const stroke = (x0, y0, x1, y1) => {
    ui.app.pointer(x + x0, y + y0, 1)
    ui.app.pointer(x + x1, y + y1, 2)
    ui.app.pointer(x + x1, y + y1, 0)
  }
  assert.equal(pixel(325, 110), 0xec7355)
  assert.equal(pixel(15, 15), 0xffffff)
  assert.equal(ui.id('undo').disabled, true)
  ui.tap('ink5')
  stroke(50, 50, 100, 100)
  assert.equal(pixel(75, 75), 0xc34b78)
  ui.type('e')
  stroke(325, 50, 325, 260)
  assert.equal(pixel(325, 110), 0xffffff)
  ui.click('Undo')
  assert.equal(pixel(325, 110), 0xec7355)
  ui.click('Redo')
  assert.equal(pixel(325, 110), 0xffffff)
  ui.click('Clear')
  assert.equal(pixel(75, 75), 0xffffff)
  for (const [tool, i, j] of [
    ['Line', 100, 100],
    ['Rectangle', 50, 100],
    ['Ellipse', 100, 50]
  ]) {
    ui.click(tool)
    stroke(50, 50, 150, 150)
    assert.equal(pixel(i, j), 0xc34b78, tool)
    ui.tap('undo')
    assert.equal(pixel(i, j), 0xffffff)
  }
})

test('firefly ferry pauses and loses, retains its best score and is winnable via a pointer', async () => {
  const ui = await preview(example('lantern'), 800, 600)
  const { x, y, w } = ui.id('lake')
  const { key, advance, pointer } = ui.app
  assert.ok(ui.find('Start'))
  key(32)
  for (let i = 0; i < 6; i++) advance(100)
  assert.ok(ui.find('1 / 12'))
  key(32)
  const still = ui.rgb.slice()
  advance(1200)
  assert.deepEqual(still, ui.rgb)
  key(32)
  for (let i = 0; i < 50 && !ui.find('Again'); i++) advance(220)
  assert.ok(ui.find('Again') && ui.find('Lives 0'))
  ui.type('r')
  assert.ok(ui.find('Best 1') && ui.find('Start'))
  ui.click('Start')
  // Only steer using the colors actually visible to a player.
  for (let i = 0; i < 260 && !ui.find('Again'); i++) {
    let left = -1,
      rain = -1
    for (let j = 266; j >= 212 && left === -1; j--) {
      const row = (y + j) * 800 + x
      const part = ui.rgb.subarray(row, row + w)
      left = part.indexOf(0xffd454)
      if (rain < 0) rain = part.indexOf(0xfd779c)
    }
    if (left >= 0) pointer(x + left + 3, y + 276, 0)
    else if (rain >= 0) pointer(x + (rain < 320 ? 560 : 80), y + 276, 0)
    advance(100)
  }
  assert.ok(ui.find('12 / 12') && ui.find('Best 12'), ui.texts().join(' '))
  key(32)
  assert.ok(ui.find('Pause') && ui.find('0 / 12') && ui.find('Best 12'))
})

test('frame monitor measures real callback intervals, keeps the last 38 windows and freezes', async () => {
  const ui = await preview(example('pulse'), 800, 600)
  const { advance, key } = ui.app
  for (let i = 0; i < 13; i++) advance(20)
  assert.ok(ui.find('50 Hz') && ui.find('20 ms') && ui.find('13 updates'))
  for (let i = 0; i < 42; i++) advance(250)
  assert.ok(ui.find('4 Hz') && ui.find('42 over 40 ms') && ui.find('250 ms'))
  assert.ok(ui.find('Window 38 / 250 ms average / 250 ms peak'))
  key(32)
  assert.ok(ui.find('FROZEN'))
  const paused = ui.rgb.slice()
  advance(500)
  assert.deepEqual(ui.rgb, paused)
  ui.tap('chart', 0.085)
  assert.ok(ui.find('Window 1 / 250 ms average / 250 ms peak'))
  ui.tap('scale', 0.99)
  assert.ok(ui.find('Scale / 200 ms'))
  ui.type('r')
  assert.ok(ui.find('0 updates') && ui.find('0 Hz') && ui.find('0 over 40 ms'))
  key(32)
  advance(250)
  assert.ok(ui.find('1 update'))
})

test('departures lets the intro finish, silences, skips, replays and requests only explicit launches', async () => {
  const ui = await preview(example('departure'), 800, 600)
  const { pcm, key, advance } = ui.app
  assert.ok(ui.find('Skip intro'))
  assert.equal(pcm(1024, 0), 0)
  ui.type('m')
  assert.ok(pcm(1024, 0))
  const first = ui.rgb.slice()
  advance(1200)
  assert.ok(first.some((c, i) => c !== ui.rgb[i]))
  assert.ok(ui.find('Skip intro'))
  advance(3000)
  assert.ok(ui.id('cabin').focused)
  assert.equal(pcm(1024, 0), 0)
  assert.ok(ui.find('Ready'))
  key(13)
  assert.ok(ui.find('Test image launch in QEMU'))
  key(65550)
  assert.ok(ui.find('Skip intro'))
  advance(500)
  ui.click('Skip intro')
  ui.tap('display')
  assert.ok(ui.find('Test image launch in QEMU'))
  ui.click('Return to firmware')
  assert.equal(ui.app.exited(), 1)
  const bars = await preview(example('departure/apps/Display'), 800, 600)
  assert.equal(bars.rgb[400], 0x00ff00)
  for (const color of [0xffffff, 0xff0000, 0x00ff00, 0x0000ff, 0]) {
    bars.app.key(65539)
    assert.equal(bars.rgb[400], color)
  }
  const cabin = await preview(example('departure/apps/Cabin'), 800, 600)
  assert.ok(cabin.find('800 × 600') && cabin.find('192 MiB'))
  cabin.app.key(13)
  assert.equal(cabin.app.exited(), 1)
})

test('Cue Studio steps by frames, edits cues, mixes sound and scrubs at both layout widths', async () => {
  const { data } = await build(example('studio'), { preview: true })
  for (const [w, h] of [
    [800, 600],
    [1280, 800]
  ]) {
    const ui = await simulate(data, w, h)
    const { app, id, tap, find, type } = ui
    const time = () => id('time').text
    const levels = () => {
      const { x, y, w: width, h: height } = id('meters')
      let lit = 0
      for (let j = 0; j < height; j++)
        for (let i = 0; i < width; i++) if (ui.rgb[(y + j) * w + x + i] === 0x82ecc6) lit++
      return lit
    }
    const film = () => {
      const { x, y, w: width, h: height } = id('film')
      return ui.rgb.filter((_, i) => i >= y * w && i < (y + height) * w && i % w >= x && i % w < x + width)
    }
    assert.equal(time(), '00:00')
    assert.ok(id('add').disabled)
    assert.equal(levels(), 0)
    const first = film()
    tap('play')
    app.advance(1620)
    assert.equal(time(), '01:14')
    assert.ok(levels() > 0)
    assert.ok(app.pcm(64, 0))
    tap('sound')
    assert.equal(levels(), 0)
    assert.equal(app.pcm(64, 0), 0)
    tap('sound')
    app.key(65548)
    assert.ok(id('note').focused)
    assert.equal(app.pcm(64, 0), 0)
    type('  ')
    assert.ok(id('add').disabled)
    type('Light ')
    app.key(13)
    assert.ok(find('Light') && find('4 / 6'))
    const snap = app.pcm(256, 0)
    assert.ok(snap && new Int16Array(app.memory.buffer, snap, 512).some((v) => v > 300))
    app.advance(200)
    assert.equal(app.pcm(64, 0), 0)
    const mark = film()
    assert.ok(first.some((color, i) => color !== mark[i]))
    tap('cue2')
    assert.equal(time(), '03:13')
    tap('back')
    assert.equal(time(), '03:12')
    tap('forward')
    assert.equal(time(), '03:13')
    tap('cue4')
    assert.deepEqual(film(), mark)
    tap('ruler', 0.5)
    assert.equal(time(), '06:00')
    app.key(65549)
    assert.equal(time(), '05:23')
    tap('sound')
    for (const text of ['Test', 'WWWWWWWWWWWWWW']) {
      app.key(65548)
      type(text)
      app.key(13)
    }
    assert.equal(app.pcm(64, 0), 0)
    tap('sound')
    assert.ok(find('6 / 6') && id('add').disabled && id('note').disabled)
    for (const n of ui.nodes())
      assert.ok(n.x >= 0 && n.y >= 0 && n.x + n.w <= w && n.y + n.h <= h, JSON.stringify(n))
    tap('del4')
    assert.ok(!find('Light') && find('5 / 6') && !id('note').disabled)
    tap('ruler', 0.999)
    assert.equal(time(), '11:23')
    app.key(65550)
    assert.equal(time(), '11:23')
    app.key(65547)
    app.advance(100)
    assert.equal(time(), '00:01')
    app.key(65552)
    tap('back')
    assert.deepEqual(film(), first)
    const header = ui.find('Cue Studio')
    const sample = header.y * w + header.x
    const top = ui.rgb.slice(sample, sample + 40 * w)
    tap('full')
    assert.ok(top.some((color, i) => color !== ui.rgb[sample + i]))
    app.key(65540)
    assert.equal(app.exited(), 0)
    assert.deepEqual(ui.rgb.slice(sample, sample + 40 * w), top)
  }
})
