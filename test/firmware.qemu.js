// Real firmware integration tests. QMP supplies ordinary USB input and reads
// display pixels. The shipped EFI binaries have no test hooks or debug ports.
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { once } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'
import fs from 'node:fs/promises'
import path from 'node:path'
import { PNG } from 'pngjs'
import { machine, executable } from '../src/qemu.js'
import { build, inspectEFI } from '../src/build.js'
import { example, scratch, preview, simpleCounter } from './support.js'
import { gallery, buildGallery } from '../tools/gallery.js'

async function boot(t, name, background, media = 'folder') {
  const project = await scratch(t)
  if (name === 'simple-counter') await fs.copyFile(simpleCounter, path.join(project, 'App.vue'))
  else
    await fs.cp(name === 'gallery' ? gallery : example(name), project, {
      recursive: true,
      filter: (file) => path.basename(file) !== 'dist'
    })
  const { data, outputs, iso } = await (name === 'gallery'
    ? buildGallery(project)
    : build(project, { iso: media !== 'folder' }))
  if (name === 'gallery') assert.equal(outputs.length, 10)
  inspectEFI(data)
  for (const file of outputs) inspectEFI(await fs.readFile(file))
  let source = media === 'folder' ? path.join(project, 'dist') : iso
  if (media === 'usb') {
    // Like a raw write to a larger stick, with unused sectors after the ESP.
    source = path.join(project, 'usb.img')
    await fs.copyFile(iso, source)
    await fs.truncate(source, 256 * 1024 * 1024)
  }
  const vm = machine(source, ['-display', 'none', '-qmp', 'stdio', '-monitor', 'none'], media)
  const qemu = spawn(executable, vm.args, { stdio: ['pipe', 'pipe', 'pipe'] })
  const done = once(qemu, 'exit')
  let id = 0,
    log = '',
    ended = false
  const responses = new Map()
  qemu.stderr.on('data', (data) => {
    log += data
  })
  const lines = createInterface({ input: qemu.stdout })
  const greeting = once(lines, 'line')
  lines.on('line', (line) => {
    const msg = JSON.parse(line)
    if (responses.has(msg.id)) responses.get(msg.id)(msg)
  })
  qemu.on('exit', () => {
    ended = true
  })
  t.after(async () => {
    if (!ended) qemu.kill('SIGTERM')
    await done
    vm.cleanup()
  })
  await Promise.race([
    greeting,
    done.then(() => {
      throw new Error('QEMU startup failed. ' + log)
    })
  ])
  function command(execute, args = {}) {
    if (ended) throw new Error('QEMU exited early. ' + log)
    const cid = ++id
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        responses.delete(cid)
        reject(new Error('QMP timeout. ' + log))
      }, 10000)
      responses.set(cid, (msg) => {
        responses.delete(cid)
        clearTimeout(timeout)
        if (msg.error) reject(new Error(msg.error.desc))
        else resolve(msg.return)
      })
      qemu.stdin.write(JSON.stringify({ execute, arguments: args, id: cid }) + '\n')
    })
  }
  await command('qmp_capabilities')
  async function input(line) {
    await command('human-monitor-command', { 'command-line': line })
    await delay(165)
  }
  async function keys(...names) {
    for (const key of names) await input('sendkey ' + key + ' 70')
  }
  async function shot() {
    const filename = path.join(vm.temp, 'frame.ppm')
    await command('screendump', { filename })
    const buffer = await fs.readFile(filename)
    const header = /^P6\s+(\d+)\s+(\d+)\s+255\s/.exec(buffer.toString('ascii', 0, 64))
    assert.ok(header)
    const w = Number(header[1]),
      h = Number(header[2])
    const rgb = new Uint32Array(w * h)
    let offset = header[0].length
    assert.equal(buffer.length, offset + rgb.length * 3)
    for (let i = 0; i < rgb.length; i++) {
      rgb[i] = (buffer[offset] << 16) | (buffer[offset + 1] << 8) | buffer[offset + 2]
      offset += 3
    }
    return { rgb, w, h }
  }
  async function until(predicate, description) {
    const deadline = Date.now() + 30000
    do {
      const frame = await shot()
      if (predicate(frame)) return frame
      await delay(250)
    } while (Date.now() < deadline)
    assert.fail('Timed out waiting for ' + description + '. ' + log)
  }
  async function capture(file, screen) {
    if (!process.env.VUEFI_CAPTURE_DIR) return
    const { rgb, w, h } = screen ?? (await shot())
    const png = new PNG({ width: w, height: h })
    for (let i = 0; i < rgb.length; i++) png.data.writeUInt32BE(rgb[i] * 256 + 255, i * 4)
    await fs.mkdir(process.env.VUEFI_CAPTURE_DIR, { recursive: true })
    await fs.writeFile(path.join(process.env.VUEFI_CAPTURE_DIR, file + '.png'), PNG.sync.write(png))
  }
  const screen = await until(
    (frame) =>
      frame.rgb[0] === background && [0xf1f6ff, 0x102b2b, 0xffffff].some((c) => frame.rgb.includes(c)),
    name + ' startup'
  )
  await capture(media === 'folder' ? name : name + '-' + media, screen)
  const ui = await preview(project, screen.w, screen.h)
  return { ui, screen, shot, keys, input, until, capture }
}

function sameFrame(screen, ui, tolerance = 0) {
  assert.equal(screen.rgb.length, ui.rgb.length)
  let different = 0
  for (let i = 0; i < screen.rgb.length; i++) if (screen.rgb[i] !== ui.rgb[i]) different++
  assert.ok(different <= tolerance, `${different} pixels differ from the expected rendering`)
}
function testBoot(name, background, check) {
  test('OVMF · ' + name, { timeout: 90000 }, async (t) => check(await boot(t, name, background)))
}

testBoot('simple-counter', 0x121212, async ({ keys, shot, screen, ui, capture }) => {
  sameFrame(screen, ui)
  assert.ok(ui.find('You clicked 0 times.'))
  assert.ok(screen.rgb.includes(0x42b883))
  await keys('ret', 'spc')
  ui.app.key(13)
  ui.app.key(32)
  assert.ok(ui.find('You clicked 2 times.'))
  const changed = await shot()
  sameFrame(changed, ui)
  await capture('simple-counter-click', changed)
})

testBoot('counter', 0x0c101a, async ({ keys, shot, screen, ui, input, capture }) => {
  sameFrame(screen, ui)
  await keys('ret')
  ui.app.key(13)
  assert.ok(ui.find('1'))
  sameFrame(await shot(), ui)
  await keys('tab')
  ui.app.key(9)
  const focused = await shot()
  assert.equal(focused.rgb[0], 0x0c101a)
  sameFrame(focused, ui)
  const button = ui.find('+ Add one')
  const mx = Math.floor(button.x + button.w / 2),
    my = Math.floor(button.y + button.h / 2)
  let dx = mx - Math.floor(screen.w / 2),
    dy = my - Math.floor(screen.h / 2)
  while (dx || dy) {
    const x = Math.max(-100, Math.min(100, dx)),
      y = Math.max(-100, Math.min(100, dy))
    await input('mouse_move ' + x + ' ' + y)
    dx -= x
    dy -= y
  }
  await input('mouse_button 1')
  await input('mouse_button 0')
  ui.click('+ Add one')
  assert.ok(ui.find('2'))
  const result = await shot()
  sameFrame(result, ui, 160) // Firmware draws its own cursor.
  await capture('counter-click', result)
})

testBoot('hello', 0xeef4f1, async ({ keys, shot, screen, ui }) => {
  sameFrame(screen, ui)
  await keys('a', 'd', 'a', 'ret')
  for (const c of 'ada') ui.app.key(c.charCodeAt(0))
  ui.app.key(13)
  assert.ok(ui.find('Hello, ada!'))
  sameFrame(await shot(), ui)
})

testBoot('calculator', 0x171922, async ({ keys, shot, screen, ui }) => {
  sameFrame(screen, ui)
  // 7 + 7 = 14. Cycle backwards through the operator column and equals.
  const sequence = [
    'ret',
    'up',
    'up',
    'up',
    'up',
    'ret',
    'down',
    'down',
    'down',
    'down',
    'ret',
    'up',
    'up',
    'up',
    'up',
    'up',
    'ret'
  ]
  await keys(...sequence)
  for (const k of sequence) ui.app.key({ ret: 13, up: 65536, down: 65537 }[k])
  assert.ok(ui.find('14'))
  sameFrame(await shot(), ui)
  await keys('c', '8', 'minus', '3', 'equal')
  for (const c of 'c8-3=') ui.app.key(c.charCodeAt(0))
  assert.ok(ui.find('5'))
  sameFrame(await shot(), ui)
})

testBoot('game', 0x19172a, async ({ keys, screen, ui, until }) => {
  sameFrame(screen, ui)
  await keys('ret', 'tab', 'tab', 'tab', 'tab', 'ret', 'tab', 'tab', 'tab', 'tab', 'ret')
  await until(({ rgb }) => !rgb.includes(0xffce7e) && rgb.includes(0x544774), 'solved puzzle')
})

testBoot('dashboard', 0x101520, async ({ keys, shot, screen, capture }) => {
  assert.ok(screen.rgb.includes(0xc1b6ff) && screen.rgb.includes(0x47d5ac))
  await keys('ret')
  const other = await shot()
  assert.ok(other.rgb.filter((p, i) => p !== screen.rgb[i]).length > 1500)
  await capture('dashboard-devices', other)
})

testBoot('diagnostics', 0x101520, async ({ keys, shot, screen, capture }) => {
  assert.ok(screen.rgb.includes(0x74efbd))
  await keys('ret')
  const smaller = await shot()
  assert.ok(
    smaller.rgb.filter((c) => c === 0x1c2435).length < screen.rgb.filter((c) => c === 0x1c2435).length
  )
  await capture('diagnostics-storage', smaller)
})

async function exerciseExplorer({ keys, shot, screen, capture }) {
  assert.ok(screen.rgb.includes(0x86f2ca), 'EFI directory')
  await keys('ret', 'ret')
  const listing = await shot()
  assert.ok(listing.rgb.includes(0xe2ebf4) && !listing.rgb.includes(0x86f2ca), 'EFI/BOOT contains a file')
  await keys('ret')
  const selected = await shot()
  assert.ok(selected.rgb.filter((p, i) => p !== listing.rgb[i]).length > 100)
  await capture('explorer-file', selected)
  await keys('left', 'left')
  assert.ok((await shot()).rgb.includes(0x86f2ca))
}
testBoot('explorer', 0x0b1518, exerciseExplorer)
test('OVMF · explorer on USB shows the EFI tree without the ISO container', { timeout: 90000 }, async (t) => {
  const app = await boot(t, 'explorer', 0x0b1518, 'usb')
  assert.ok(!app.screen.rgb.includes(0xe2ebf4), 'no loose files in the USB root')
  await exerciseExplorer(app)
})

testBoot('boot', 0x101725, async ({ keys, until, capture }) => {
  await keys('ret')
  const monitor = await until((f) => f.rgb[0] === 0x102927, 'child monitor')
  await capture('monitor', monitor)
  await keys('ret')
  await until((f) => f.rgb[0] === 0x101725, 'return to launcher')
  await keys('tab', 'ret')
  const signal = await until((f) => f.rgb.includes(0x00ff00) && f.rgb.includes(0xff00ff), 'RGB test image')
  await capture('signal', signal)
  await keys('ret')
  await until((f) => f.rgb[0] === 0x101725, 'second return to launcher')
})

for (const media of ['usb', 'cdrom']) {
  test('OVMF · hybrid ISO · ' + media, { timeout: 90000 }, async (t) => {
    // The VM only sees the ISO. No fallback disk or host directory is attached.
    const { screen, ui, keys, until } = await boot(t, 'boot', 0x101725, media)
    // The header shows the live firmware clock. Compare the whole menu below it.
    const first = ui.find('Choose an application').y * screen.w
    assert.ok(screen.rgb.subarray(first).every((pixel, i) => pixel === ui.rgb[first + i]))
    await keys('ret')
    await until((f) => f.rgb[0] === 0x102927, 'monitor from ' + media)
    await keys('esc')
    await until((f) => f.rgb[0] === 0x101725, 'return to launcher on ' + media)
  })
}

async function exerciseGallery({ keys, until, screen, ui }) {
  sameFrame(screen, ui)
  const backgrounds = [0xeef4f1, 0x0c101a, 0x101520, 0x171922, 0x0b1518, 0x101520, 0x19172a, 0x101725]
  for (const [index, color] of backgrounds.entries()) {
    await keys(String(index + 1))
    await until((f) => f.rgb[0] === color, 'gallery shortcut ' + (index + 1))
    if (index === 7) {
      await keys('ret')
      await until((f) => f.rgb[0] === 0x102927, 'nested system monitor')
      await keys('esc')
      await until((f) => f.rgb[0] === color, 'return to nested menu')
    }
    await keys('esc')
    await until((f) => f.rgb[0] === 0x101623, 'return to gallery')
  }
}
testBoot('gallery', 0x101623, exerciseGallery)
test('OVMF · gallery ISO on USB with long EFI filenames', { timeout: 90000 }, async (t) => {
  await exerciseGallery(await boot(t, 'gallery', 0x101623, 'usb'))
})
