import test from 'node:test'
import assert from 'node:assert/strict'
import { example, preview, simulate } from './support.js'
import { build } from '../src/build.js'
import { templates } from '../src/scaffold.js'
import { gallery } from '../tools/gallery.js'

test('all starter screens and the gallery fit at 800×600 and 1280×800', async (t) => {
  for (const name of [...templates.keys(), 'gallery'])
    await t.test(name, async () => {
      const { data } = await build(name === 'gallery' ? gallery : example(name), { preview: true })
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
