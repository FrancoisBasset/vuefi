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
import { makeMedia } from '../src/media/convert.js'
import { build, inspectEFI } from '../src/build.js'
import { example, scratch, preview, simpleCounter } from './support.js'
import { gallery, buildGallery } from '../tools/gallery.js'
import { makeFilm, film } from './film.js'
import { makeTypeProject } from './typeface.js'

async function boot(t, name, background, media = 'folder', pointing = 'tablet') {
  const project = await scratch(t)
  if (['stream', 'missing', 'film'].includes(name)) {
    await makeFilm(project)
    if (name !== 'film')
      await fs.writeFile(path.join(project, 'App.vue'), film.replace('<video ', '<video storage="external" '))
  } else if (name === 'typeface') await makeTypeProject(project)
  else if (name === 'simple-counter') await fs.copyFile(simpleCounter, path.join(project, 'App.vue'))
  else if (['scroll', 'focus', 'drawing', 'volumes'].includes(name))
    await fs.copyFile(new URL(`./fixtures/${name}.vue`, import.meta.url), path.join(project, 'App.vue'))
  else
    await fs.cp(name === 'gallery' ? gallery : example(name), project, {
      recursive: true,
      filter: (file) => path.basename(file) !== 'dist'
    })
  const { data, outputs, iso, assets } = await (name === 'gallery'
    ? buildGallery(project)
    : build(project, { iso: media !== 'folder' }))
  if (name === 'gallery') assert.equal(outputs.length, 10)
  if (name === 'missing') await fs.unlink(assets[0])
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
  if (name === 'volumes') {
    const second = await scratch(t),
      resource = await scratch(t)
    await makeFilm(resource)
    const vfm = await makeMedia(path.join(resource, 'clip.mp4'))
    await fs.copyFile(vfm, path.join(second, 'CLIP.VFM'))
    await fs.mkdir(path.join(second, 'BONUS'))
    for (let i = 0; i < 136; i++) await fs.writeFile(path.join(second, 'BONUS', 'file' + i + '.txt'), 'test')
    vm.args.push('-drive', `format=raw,file=fat:ro:${second.replaceAll(',', ',,')},readonly=on,if=virtio`)
  }
  const recording = path.join(vm.temp, 'output.wav')
  if (pointing === 'audio')
    vm.args.push(
      '-device',
      'AC97,audiodev=out',
      '-audiodev',
      'wav,id=out,path=' + recording.replaceAll(',', ',,') + ',out.frequency=48000'
    )
  const index = vm.args.indexOf('usb-tablet')
  assert.notEqual(index, -1)
  if (pointing === 'mouse') vm.args[index] = 'usb-mouse'
  if (pointing === 'unplugged') vm.args.splice(index - 1, 2)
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
  async function until(predicate, description, retry) {
    const deadline = Date.now() + 30000
    do {
      const frame = await shot()
      if (predicate(frame)) return frame
      if (retry) await retry()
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
      frame.rgb[0] === background &&
      (background === 0xffffff
        ? frame.rgb.includes(0x767676) && frame.rgb.includes(0xefefef)
        : [0xf1f6ff, 0x102b2b, 0xffffff].some((c) => frame.rgb.includes(c))),
    name + ' startup'
  )
  await capture(media === 'folder' ? name : name + '-' + media, screen)
  const ui = await preview(project, screen.w, screen.h)
  async function move(x, y) {
    const axis = (name, value, extent) => ({
      type: 'abs',
      data: { axis: name, value: Math.round((value * 32767) / (extent - 1)) }
    })
    await command('input-send-event', { events: [axis('x', x, screen.w), axis('y', y, screen.h)] })
    await delay(165)
  }
  async function sound() {
    await command('quit')
    await done
    return fs.readFile(recording)
  }
  return { ui, screen, shot, keys, input, move, until, capture, command, sound }
}

// Everything outside the native cursor must match the independent preview,
// including pixels occupied by the cursor in previous frames.
function sameFrame(screen, ui, cursor) {
  assert.equal(screen.rgb.length, ui.rgb.length)
  let different = 0
  for (let i = 0; i < screen.rgb.length; i++) {
    if (screen.rgb[i] === ui.rgb[i]) continue
    const x = i % screen.w,
      y = Math.floor(i / screen.w)
    if (cursor && x >= cursor.x - 14 && x < cursor.x + 27 && y >= cursor.y - 14 && y < cursor.y + 27) continue
    different++
  }
  assert.equal(different, 0, 'pixels outside the cursor differ from the expected rendering')
  if (cursor) {
    const index = cursor.y * screen.w + cursor.x + (cursor.offset ?? 0)
    assert.notEqual(screen.rgb[index], ui.rgb[index], 'expected cursor at the hotspot')
    if (cursor.fill !== undefined)
      assert.equal(screen.rgb[index + 5 * screen.w], cursor.fill, 'expected cursor button state')
  }
}
// QMP acknowledges input before the guest polls it. Compare the entire
// expected frame, allowing a bounded time for a scanout to complete.
async function waitForFrame(shot, ui, cursor) {
  const end = Date.now() + 4000
  for (;;) {
    const frame = await shot()
    try {
      sameFrame(frame, ui, cursor)
      return frame
    } catch (error) {
      if (!(error instanceof assert.AssertionError) || Date.now() >= end) throw error
    }
    await delay(65)
  }
}
function testBoot(name, background, check) {
  test('OVMF · ' + name, { timeout: 90000 }, async (t) => check(await boot(t, name, background)))
}

for (const source of ['film', 'stream'])
  test(
    'OVMF · synchronized video + 600 Hz PCM through AC97, replay and fullscreen · ' + source,
    { timeout: 90000 },
    async (t) => {
      const { screen, keys, until, shot, sound } = await boot(t, source, 0xffffff, 'cdrom', 'audio')
      const color = (frame) => frame.rgb[frame.w * 110 + 120]
      assert.ok(!screen.rgb.includes(0xff6611), 'AC97 not available')
      assert.equal(color(screen), 0xff0000)
      await keys('spc')
      await until((f) => color(f) === 0x0000ff, 'second video frame')
      await keys('spc')
      // Wait for the pause event to reach the guest. Host scheduling under
      // load can take longer than the QMP key acknowledgement.
      const paused = await until(
        (f) => f.rgb.includes(0xbbeedd) && color(f) === 0xff,
        'paused player before end'
      )
      await delay(350)
      assert.ok(
        (await shot()).rgb.every((c, i) => c === paused.rgb[i]),
        'paused frame changed'
      )
      await keys('s')
      await until((f) => color(f) === 0xff0000, 'stopped at frame zero')
      await keys('f')
      await until(
        (f) => f.rgb[0] !== 0xffffff && f.rgb[(f.h >> 1) * f.w + (f.w >> 1)] === 0xff0000,
        'fullscreen'
      )
      await keys('esc')
      await until((f) => f.rgb[0] === 0xffffff, 'inline player')
      const wav = await sound()
      assert.equal(wav.toString('ascii', 0, 4), 'RIFF')
      assert.equal(wav.readUInt16LE(22), 2)
      assert.equal(wav.readUInt32LE(24), 48000)
      // Some QEMU versions leave RIFF lengths open. Inspect the captured
      // PCM directly and exclude any silence at VM startup/shutdown.
      const data = wav.indexOf('data') + 8
      const crossings = []
      let prev = 0
      for (let i = data; i + 3 < wav.length; i += 4) {
        const sample = wav.readInt16LE(i)
        if (prev <= 0 && sample > 0) crossings.push((i - data) / 4)
        prev = sample
      }
      assert.ok(crossings.length > 420, 'expected real stereo audio')
      const hz = (48000 * 360) / (crossings[380] - crossings[20])
      assert.ok(Math.abs(hz - 600) < 4, 'frequency was ' + hz)
    }
  )

test(
  'OVMF · missing external media reports an error without blocking the next button',
  { timeout: 90000 },
  async (t) => {
    const { screen, keys, until } = await boot(t, 'missing', 0xffffff, 'folder', 'audio')
    assert.ok(screen.rgb.includes(0xff6611))
    assert.ok(screen.rgb.includes(0x151515))
    await keys('tab')
    await until((f) => !f.rgb.every((c, i) => c === screen.rgb[i]), 'keyboard navigation after a file error')
  }
)

test('OVMF · video continues when no compatible audio device exists', { timeout: 90000 }, async (t) => {
  const { screen, keys, until } = await boot(t, 'film', 0xffffff, 'usb')
  assert.ok(screen.rgb.includes(0xff6611), 'expected @error')
  await keys('spc')
  await until((f) => f.rgb[f.w * 110 + 120] === 0x0000ff, 'silent second frame')
})

testBoot('forms', 0xe9eff3, async ({ keys, shot, screen, ui, capture }) => {
  sameFrame(screen, ui)
  await keys('ret')
  ui.app.key(13)
  assert.ok(ui.id('pilot').invalid)
  await waitForFrame(shot, ui)
  await keys('a', 'd', 'a', 'tab', 'down', 'tab', 'right', 'tab', 'tab', 'spc', 'tab', 'tab', 'ret')
  for (const k of [97, 100, 97, 9, 65537, 9, 65539, 9, 9, 32, 9, 9, 13]) ui.app.key(k)
  assert.ok(ui.find('Ready, ada?').w > 0)
  assert.ok(ui.find('gull / #2465b5 / Night'))
  const modal = await waitForFrame(shot, ui)
  await capture('forms-modal', modal)
  await keys('esc')
  ui.app.key(65540)
  assert.equal(ui.app.exited(), 0)
  await waitForFrame(shot, ui)
})

testBoot('focus', 0xffffff, async ({ keys, shot, screen, ui }) => {
  sameFrame(screen, ui)
  await keys('a', 'n', 'a', 'tab', 'b')
  for (const key of [97, 110, 97, 9, 98]) ui.app.key(key)
  assert.ok(ui.find('First: ana / Last: b'))
  await waitForFrame(shot, ui)
})

testBoot('minimal', 0xffffff, async ({ keys, shot, screen, ui, capture }) => {
  sameFrame(screen, ui)
  assert.ok(screen.rgb.includes(0))
  assert.ok(
    screen.rgb.every((c) => c % 0x010101 === 0),
    'neutral controls and text'
  )
  await keys('a', 'b', 'tab')
  for (const key of [97, 98, 9]) ui.app.key(key)
  assert.ok(ui.find('Hello, ab!'))
  const typed = await waitForFrame(shot, ui)
  await capture('minimal-typed', typed)
  await keys('ret')
  ui.app.key(13)
  assert.ok(ui.find('Hello, UEFI!'))
  await waitForFrame(shot, ui)
})

testBoot('simple-counter', 0x121212, async ({ keys, shot, screen, ui, capture }) => {
  sameFrame(screen, ui)
  assert.ok(ui.find('You clicked 0 times.'))
  assert.ok(screen.rgb.includes(0x42b883))
  await keys('ret', 'spc')
  ui.app.key(13)
  ui.app.key(32)
  assert.ok(ui.find('You clicked 2 times.'))
  const changed = await waitForFrame(shot, ui)
  await capture('simple-counter-click', changed)
})

testBoot('counter', 0x0c101a, async ({ keys, shot, screen, ui, input, move, capture }) => {
  sameFrame(screen, ui)
  await keys('ret')
  ui.app.key(13)
  assert.ok(ui.find('1'))
  await waitForFrame(shot, ui)
  await keys('tab')
  ui.app.key(9)
  const focused = await waitForFrame(shot, ui)
  assert.equal(focused.rgb[0], 0x0c101a)
  const button = ui.find('+ Add one')
  const mx = Math.floor(button.x + button.w / 2),
    my = Math.floor(button.y + button.h / 2)
  await move(mx, my)
  ui.app.pointer(mx, my, 0)
  await waitForFrame(shot, ui, { x: mx, y: my })
  await input('mouse_button 1')
  ui.click('+ Add one')
  const down = await waitForFrame(shot, ui, { x: mx, y: my, fill: 0xc0c0c0 })
  await capture('counter-pressed', down)
  await move(mx + 3, my + 2)
  ui.app.pointer(mx + 3, my + 2, 0)
  await waitForFrame(shot, ui, { x: mx + 3, y: my + 2 })
  await input('mouse_button 0')
  assert.ok(ui.find('2'))
  const result = await waitForFrame(shot, ui, { x: mx + 3, y: my + 2, fill: 0xffffff })
  await capture('counter-click', result)
  // Traverse screen edges and jump far enough to require two separate Blts.
  for (const [x, y] of [
    [0, 0],
    [screen.w - 1, screen.h - 1],
    [315, 230],
    [317, 231]
  ]) {
    await move(x, y)
    ui.app.pointer(x, y, 0)
    await waitForFrame(shot, ui, { x, y })
  }
  await capture('counter-arrow')
})

test('OVMF · relative USB mouse and button release', { timeout: 90000 }, async (t) => {
  const { ui, screen, input, shot } = await boot(t, 'counter', 0x0c101a, 'folder', 'mouse')
  const button = ui.find('+ Add one')
  const cx = Math.floor(screen.w / 2),
    cy = Math.floor(screen.h / 2)
  // One quick movement, followed by a precise one-pixel adjustment.
  const gain = Math.max(1.5, Math.min(4, Math.max(screen.w, screen.h) / 640))
  const dx = Math.round((button.x + button.w / 2 - cx) / gain),
    dy = Math.round((button.y + button.h / 2 - cy) / gain)
  await input('mouse_move ' + dx + ' ' + dy)
  await input('mouse_move 1 -1')
  const mx = cx + Math.trunc(dx * gain) + 1,
    my = cy + Math.trunc(dy * gain) - 1
  for (const count of ['1', '2']) {
    await input('mouse_button 1')
    await input('mouse_button 0')
    ui.click('+ Add one')
    assert.ok(ui.find(count))
    await waitForFrame(shot, ui, { x: mx, y: my })
  }
})

test(
  'OVMF · tablet attached after startup, wheel and keyboard after removal',
  { timeout: 90000 },
  async (t) => {
    const { ui, screen, command, shot, move, until, keys } = await boot(
      t,
      'scroll',
      0x0c101a,
      'folder',
      'unplugged'
    )
    sameFrame(screen, ui)
    await command('device_add', { driver: 'usb-tablet', id: 'late' })
    const x = 172,
      y = 206
    await until(
      ({ rgb }) => rgb[y * screen.w + x] !== screen.rgb[y * screen.w + x],
      'hot-plugged pointer',
      async () => {
        if ((await command('query-mice')).some((m) => m.current && m.absolute)) await move(x, y)
      }
    )
    ui.app.pointer(x, y, 0)
    await waitForFrame(shot, ui, { x, y })
    for (const [button, step] of [
      ['wheel-down', -1],
      ['wheel-up', 1]
    ]) {
      for (const down of [true, false])
        await command('input-send-event', { events: [{ type: 'btn', data: { button, down } }] })
      await delay(165)
      ui.app.pointer(x, y, 0, step)
      await waitForFrame(shot, ui, { x, y })
    }
    await command('device_del', { id: 'late' })
    await delay(450)
    await keys('ret')
    ui.app.key(13)
    assert.ok(ui.find('Click 1'))
    await waitForFrame(shot, ui, { x, y })
  }
)

testBoot('hello', 0xeef4f1, async ({ keys, shot, screen, ui, move, capture, input }) => {
  sameFrame(screen, ui)
  const field = ui.nodes().find((node) => /name/i.test(node.text))
  assert.ok(field)
  const x = field.x + field.w - 24,
    y = Math.floor(field.y + field.h / 2)
  await move(x, y)
  assert.equal(ui.app.pointer(x, y, 0), 2)
  await input('mouse_button 1')
  await input('mouse_button 0')
  ui.app.pointer(x, y, 1)
  const pointed = await waitForFrame(shot, ui, { x, y, offset: -2 })
  assert.equal(pointed.rgb[(y - 8) * screen.w + x], 0xffffff)
  await capture('hello-pointer', pointed)
  await move(44, 40)
  ui.app.pointer(44, 40, 0)
  await keys('a', 'd', 'a', 'ret')
  for (const c of 'ada') ui.app.key(c.charCodeAt(0))
  ui.app.key(13)
  assert.ok(ui.find('Hello, ada!'))
  await waitForFrame(shot, ui, { x: 44, y: 40 })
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
  await waitForFrame(shot, ui)
  await keys('c', '8', 'minus', '3', 'equal')
  for (const c of 'c8-3=') ui.app.key(c.charCodeAt(0))
  assert.ok(ui.find('5'))
  await waitForFrame(shot, ui)
})

testBoot('orbits', 0x091428, async ({ keys, ui, screen, until }) => {
  sameFrame(screen, ui)
  await keys('right')
  ui.app.key(65539)
  assert.ok(ui.find('60°'))
  const moved = await until(
    ({ rgb }) => rgb.reduce((n, p, i) => n + (p !== screen.rgb[i]), 0) > 1200,
    'an orbital step'
  )
  sameFrame(moved, ui)
  await keys('spc')
  await until(
    ({ rgb }) => rgb.reduce((n, p, i) => n + (p !== moved.rgb[i]), 0) > 2400,
    'running orbit animation'
  )
  await keys('r')
  ui.app.key(114)
  sameFrame(await until(({ rgb }) => rgb.every((c, i) => c === screen.rgb[i]), 'reset orbit'), ui)
})

testBoot('drawing', 0x101523, async ({ keys, ui, screen, until }) => {
  sameFrame(screen, ui)
  await keys('ret')
  ui.app.key(13)
  ui.app.advance(320)
  const complete = await until(({ rgb, w }) => rgb[214 * w + 332] === 0xfdc260, 'time-driven Canvas fill')
  sameFrame(complete, ui)
})

testBoot('fieldbook', 0xf5f2e9, async ({ keys, ui, screen, until, capture }) => {
  sameFrame(screen, ui)
  await keys('ret', 'n', 'n', 'n')
  for (const key of [13, 110, 110, 110]) ui.app.key(key)
  assert.ok(ui.find('16 km') && ui.find('250 min') && ui.id('next').disabled)
  const complete = await until(
    ({ rgb }) => !rgb.includes(0xf9d59e) && rgb.includes(0x1d4237),
    'four logged stops'
  )
  sameFrame(complete, ui)
  await capture('fieldbook-finished', complete)
  await keys('r')
  ui.app.key(114)
  sameFrame(await until(({ rgb }) => rgb.includes(0xf9d59e), 'new walk'), ui)
})

testBoot('game', 0x19172a, async ({ keys, screen, ui, until }) => {
  sameFrame(screen, ui)
  await keys('ret', 'tab', 'tab', 'tab', 'tab', 'ret', 'tab', 'tab', 'tab', 'tab', 'ret')
  await until(({ rgb }) => !rgb.includes(0xffce7e) && rgb.includes(0x544774), 'solved puzzle')
})

testBoot('dashboard', 0x101520, async ({ keys, until, screen, capture, ui }) => {
  assert.ok(screen.rgb.includes(0xc1b6ff) && screen.rgb.includes(0x47d5ac))
  await keys('ret')
  ui.app.key(13)
  const button = ui.find('← Overview')
  assert.ok(button)
  // Clock and firmware metadata vary. Wait for the complete, deterministic
  // Return button instead of assuming GOP has flushed after a fixed delay.
  const other = await until(({ rgb, w }) => {
    for (let y = button.y; y < button.y + button.h; y++)
      for (let x = button.x; x < button.x + button.w; x++)
        if (rgb[y * w + x] !== ui.rgb[y * w + x]) return false
    return true
  }, 'devices view and return button')
  assert.ok(other.rgb.filter((p, i) => p !== screen.rgb[i]).length > 1500)
  await capture('dashboard-devices', other)
})

testBoot('diagnostics', 0x101520, async ({ keys, until, screen, capture }) => {
  assert.ok(screen.rgb.includes(0x74efbd))
  await keys('ret')
  const before = screen.rgb.filter((c) => c === 0x1c2435).length
  const smaller = await until(
    ({ rgb }) => rgb.filter((c) => c === 0x1c2435).length < before * 0.75 && rgb.includes(0x74efbd),
    'shorter storage report after the directory scan'
  )
  await capture('diagnostics-storage', smaller)
})

async function exerciseExplorer({ keys, until, screen, capture }) {
  assert.ok(screen.rgb.includes(0x86f2ca), 'EFI directory')
  await keys('ret', 'ret')
  const listing = await until(
    ({ rgb }) => rgb.includes(0xe2ebf4) && !rgb.includes(0x86f2ca),
    'EFI/BOOT contains a file'
  )
  await keys('ret')
  const selected = await until(
    ({ rgb }) => rgb.filter((p, i) => p !== listing.rgb[i]).length > 100,
    'selected EFI file'
  )
  await capture('explorer-file', selected)
  await keys('left', 'left')
  await until(({ rgb }) => rgb.includes(0x86f2ca), 'EFI directory at volume root')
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

test('OVMF · setup ISO matches grid, gradients and session options', { timeout: 90000 }, async (t) => {
  const { ui, screen, keys, until, capture } = await boot(t, 'setup', 0x0c1525, 'cdrom')
  sameFrame(screen, ui)
  await keys('tab', 'ret')
  ui.app.key(9)
  ui.app.key(13)
  assert.ok(ui.find('Restore defaults'))
  const options = await until(
    ({ rgb, w }) => rgb[(ui.id('options').y + 4) * w + ui.id('options').x + 20] === 0x244c50,
    'session section'
  )
  sameFrame(options, ui)
  await capture('setup-session', options)
  await keys('r')
  ui.app.key(114)
  const first = ui.nodes().find((n) => n.text === 'Display')
  assert.ok(ui.find('Defaults restored'))
  const restored = await until(
    ({ rgb, w }) => rgb[(first.y + 4) * w + first.x + 20] === 0x244c50,
    'restored display'
  )
  sameFrame(restored, ui)
})

test('OVMF · local typeface and multilingual runs', { timeout: 90000 }, async (t) => {
  const { screen, ui, keys, shot } = await boot(t, 'typeface', 0x102039, 'cdrom')
  sameFrame(screen, ui)
  await keys('ret')
  ui.app.key(13)
  assert.equal(ui.id('mark').w, 96)
  await waitForFrame(shot, ui)
})

test('OVMF · synchronized CSS transforms, SVG and transition on ISO', { timeout: 90000 }, async (t) => {
  const { screen, ui, keys, shot, capture, until } = await boot(t, 'motion', 0xe6e8ed, 'cdrom')
  sameFrame(screen, ui)
  const { x, y } = ui.id('ball')
  await keys('ret')
  ui.app.key(13)
  const frame = await until(
    ({ rgb, w }) => rgb[(y + 24) * w + x + 24] !== 0xec5829 && rgb[(y + 24) * w + x + 472] !== 0xec5829,
    'motion between start and end'
  )
  await capture('motion-midpoint', frame)
  ui.app.advance(3000)
  ui.app.advance(30)
  ui.app.advance(280)
  assert.ok(ui.find('Together at 3.00 s'))
  const end = await waitForFrame(shot, ui)
  assert.equal(end.rgb[(y + 24) * end.w + x + 472], 0xec5829)
  await capture('motion-finished', end)
})

test(
  'OVMF · widget gallery switches compiled views and edits a keyed record on ISO',
  { timeout: 90000 },
  async (t) => {
    const { screen, ui, keys, shot, capture } = await boot(t, 'widgets', 0xe4e9e9, 'cdrom')
    sameFrame(screen, ui)
    await keys('f6')
    ui.app.key(65552)
    assert.ok(ui.find('1 / 3 complete'))
    await waitForFrame(shot, ui)
    // Focus the first checkbox via the sidebar and the two action buttons.
    for (let i = 0; !ui.id('done1').focused && i < 16; i++) {
      ui.app.key(9)
      await keys('tab')
    }
    assert.ok(ui.id('done1').focused)
    await keys('spc', 'f10')
    ui.app.key(32)
    ui.app.key(65556)
    assert.ok(ui.find('0 / 3 complete'))
    assert.ok(ui.id('done1').focused && ui.id('done1').y > ui.id('done3').y)
    await capture('widgets-swapped', await waitForFrame(shot, ui))
    await keys('f7')
    ui.app.key(65553)
    assert.ok(ui.find('Inline SVG'))
    await waitForFrame(shot, ui)
    await keys('f3')
    ui.app.key(65549)
    for (let i = 0; !ui.id('clock').focused && i < 17; i++) {
      await keys('tab')
      ui.app.key(9)
    }
    assert.ok(ui.id('clock').focused)
    await keys('ret', 'right')
    ui.app.key(13)
    ui.app.key(65539)
    await capture('widgets-time', await waitForFrame(shot, ui))
    await keys('ret')
    ui.app.key(13)
    assert.equal(ui.id('clock').text, '12:25')
    await waitForFrame(shot, ui)
  }
)

test(
  'OVMF · extended keyboard, selection, clipboard, history and USB tablet drag on the editor ISO',
  { timeout: 90000 },
  async (t) => {
    const { ui, screen, keys, shot, capture, move, input } = await boot(t, 'editor', 0xe6e5de, 'cdrom')
    sameFrame(screen, ui)
    function ctrl(key) {
      const c = key.charCodeAt(0)
      ui.app.key_event(c, 2, 1)
      ui.app.key_event(c, 2, 0)
    }
    const original = ui.id('note').text
    await keys('ctrl-a', 'ctrl-c', 'a')
    ctrl('a')
    ctrl('c')
    ui.type('a')
    assert.equal(ui.id('note').text, 'a')
    await waitForFrame(shot, ui)
    await keys('ctrl-z')
    ctrl('z')
    assert.equal(ui.id('note').text, original)
    await waitForFrame(shot, ui)
    await keys('ctrl-y', 'ctrl-v')
    ctrl('y')
    ctrl('v')
    assert.equal(ui.id('note').text, 'a' + original)
    await capture('editor-paste', await waitForFrame(shot, ui))
    const clip = ui.id('clip2'),
      note = ui.id('note')
    const x = note.x + 40,
      y = note.y + note.h - 40
    await move(clip.x + 30, clip.y + 15)
    ui.app.pointer(clip.x + 30, clip.y + 15, 0)
    await input('mouse_button 1')
    ui.app.pointer(clip.x + 30, clip.y + 15, 1)
    await move(x, y)
    ui.app.pointer(x, y, 2)
    await input('mouse_button 0')
    ui.app.pointer(x, y, 0)
    assert.ok(ui.id('note').text.endsWith('Next stop · '))
    await capture('editor-drop', await waitForFrame(shot, ui, { x, y, offset: -2 }))
  }
)

test(
  'OVMF · switch volumes, open a VFM from a second disk and page through 136 entries',
  { timeout: 90000 },
  async (t) => {
    const { screen, keys, until, capture } = await boot(t, 'volumes', 0xffffff, 'cdrom')
    assert.ok(screen.rgb.includes(0x41999a), 'second filesystem and boot identity')
    await keys('ret', 'up', 'ret')
    await capture('volumes-list')
    await keys('down', 'ret')
    await capture('volumes-files')
    await keys('c', 'ret')
    await capture('volumes-selection')
    await until((f) => f.rgb.includes(0xff0000), 'VFM first frame on second disk')
    await keys('tab', 'spc')
    await until((f) => f.rgb.includes(0xff), 'streaming second volume')
    await keys('f2')
    await until((f) => f.rgb.includes(0xccd35b), 'first 128 entries')
    await keys('f3')
    await until((f) => f.rgb.includes(0xcc005b) && !f.rgb.includes(0xccd35b), 'last page')
    await keys('f4')
    await until((f) => f.rgb.includes(0xccd35b), 'previous 128 entries')
  }
)

test(
  'OVMF · Field radio changes audio tracks, pauses and captures stereo samples',
  { timeout: 90000 },
  async (t) => {
    const { keys, until, screen, sound, capture } = await boot(t, 'audio', 0x101515, 'cdrom', 'audio')
    const count = (frame, color) => frame.rgb.reduce((n, c) => n + (c === color), 0)
    const idle = count(screen, 0xb2e8c2)
    await keys('spc')
    await until((f) => count(f, 0xb2e8c2) > idle + 100, 'meter activity')
    await keys('n')
    await capture('audio-coast', await until((f) => f.rgb.includes(0x97d4fa), 'coast scene'))
    await keys('n')
    await until((f) => f.rgb.includes(0xf5bc80), 'cabin scene')
    await keys('spc')
    const data = await sound()
    const at = data.indexOf('data') + 8
    let different = 0
    for (let i = at; i + 3 < data.length; i += 4)
      if (Math.abs(data.readInt16LE(i) - data.readInt16LE(i + 2)) > 100) different++
    assert.ok(different > 1200, 'independent channels in captured PCM')
  }
)

test('OVMF · zoom and rotate a picture on the viewer ISO', { timeout: 90000 }, async (t) => {
  const { ui, keys, shot, capture, screen } = await boot(t, 'viewer', 0x191923, 'cdrom')
  sameFrame(screen, ui)
  for (const [key, code] of [
    ['right', 65539],
    ['r', 114],
    ['z', 122],
    ['left', 65538]
  ]) {
    await keys(key)
    ui.app.key(code)
    await capture('viewer-' + key, await waitForFrame(shot, ui))
  }
})

test(
  'OVMF · library opens BMP and WAV attachments from the ISO, converts mono to stereo and returns to video',
  { timeout: 90000 },
  async (t) => {
    const { ui, keys, until, capture, sound, screen } = await boot(t, 'library', 0x10191f, 'cdrom', 'audio')
    await keys('f3')
    ui.app.key(65549)
    const photo = await until((f) => f.rgb.includes(0xf6f1bc), 'BMP image')
    await capture('library-photo', photo)
    const box = ui.nodes().find((n) => n.w === 460 && n.h === 258)
    assert.ok(box)
    for (let y = box.y; y < box.y + box.h; y++) {
      const start = y * screen.w + box.x
      assert.deepEqual(photo.rgb.subarray(start, start + box.w), ui.rgb.subarray(start, start + box.w))
    }
    await keys('f4')
    const wave = await until((f) => f.rgb.includes(0x0f1419) && !f.rgb.includes(0xf6f1bc), 'audio display')
    await delay(800)
    await capture('library-wave')
    await keys('f2')
    await until(
      (f) =>
        f.rgb[box.y * f.w + box.x + 100] === screen.rgb[box.y * f.w + box.x + 100] &&
        f.rgb[box.y * f.w + box.x + 100] !== wave.rgb[box.y * f.w + box.x + 100],
      'return to first video frame'
    )
    const data = await sound()
    const at = data.indexOf('data') + 8
    let active = 0,
      stereo = 0
    for (let i = at; i + 3 < data.length; i += 4) {
      const l = data.readInt16LE(i),
        r = data.readInt16LE(i + 2)
      if (Math.abs(l) > 100) active++
      if (l !== r) stereo++
    }
    assert.ok(active > 10000, 'recorded real PCM')
    assert.equal(stereo, 0, 'mono to dual-mono')
  }
)

test(
  'OVMF · clipped Canvas, masked SVG, tablet strokes, eraser and pixel undo',
  { timeout: 90000 },
  async (t) => {
    const { ui, screen, keys, move, input, shot, capture } = await boot(t, 'sketch', 0xe8e7df, 'cdrom')
    sameFrame(screen, ui)
    const { x, y } = ui.id('paper')
    async function drag(x0, y0, x1, y1) {
      await move(x + x0, y + y0)
      ui.app.pointer(x + x0, y + y0, 0)
      await input('mouse_button 1')
      ui.app.pointer(x + x0, y + y0, 1)
      await move(x + x1, y + y1)
      ui.app.pointer(x + x1, y + y1, 2)
      await input('mouse_button 0')
      ui.app.pointer(x + x1, y + y1, 0)
      await move(44, 40)
      ui.app.pointer(44, 40, 0)
    }
    await drag(36, 55, 130, 236)
    await capture('sketch-draw', await waitForFrame(shot, ui, { x: 44, y: 40 }))
    await keys('e')
    ui.type('e')
    await drag(318, 100, 310, 277)
    await capture('sketch-erase', await waitForFrame(shot, ui, { x: 44, y: 40 }))
    await keys('ctrl-z')
    ui.app.key_event(122, 2, 1)
    ui.app.key_event(122, 2, 0)
    assert.ok(ui.find('Redo'))
    await capture('sketch-undo', await waitForFrame(shot, ui, { x: 44, y: 40 }))
  }
)
