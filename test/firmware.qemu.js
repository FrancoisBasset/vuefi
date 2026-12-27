// Real firmware integration tests. QMP supplies ordinary USB input and reads
// display pixels. The shipped EFI binaries have no test hooks or debug ports.
import test from 'node:test'
import assert from 'node:assert/strict'
import { openVM, sameFrame, waitForFrame } from './ovmf.js'
import { setTimeout as delay } from 'node:timers/promises'
import fs from 'node:fs/promises'
import path from 'node:path'
import { machine } from '../src/qemu.js'
import { makeMedia } from '../src/media/convert.js'
import { build, inspectEFI } from '../src/build.js'
import { example, scratch, simpleCounter, makeRecipe } from './support.js'
import { gallery, buildGallery } from '../tools/gallery.js'
import { makeFilm, makeHD, film, measuredTone } from './film.js'
import { makeAvi } from './avi.js'
import { makePlaylist } from './playlist.js'
import { makeFloatLoop } from './loops.js'
import { makeTrack } from './compressed.js'
import { checkSpeakers } from './speakers.js'
import { makePhotos } from './photos.js'
import { makeGif, hues } from './gif.js'
import { makeFraming } from './framing.js'
import { makeTypeProject } from './typeface.js'
import { makePhrases, pixels as phrasePixels } from './phrases.js'

async function boot(t, name, background, media = 'folder', pointing = 'tablet') {
  const project = await scratch(t)
  if (['stream', 'missing', 'film'].includes(name)) {
    await makeFilm(project)
    if (name !== 'film')
      await fs.writeFile(path.join(project, 'App.vue'), film.replace('<video ', '<video storage="external" '))
  } else if (name === 'hd') await makeHD(project)
  else if (name === 'jpeg' || name === 'avi' || name === 'avc') await makeHD(project, name)
  else if (name === 'phrases') await makePhrases(project)
  else if (name === 'loop') await makeFloatLoop(project, 'pcm_f64le')
  else if (name === 'camera') {
    await makeRecipe(project, 'avi')
    await makeAvi(project, 'detail.avi', { audio: false })
  } else if (name === 'playlist') await makePlaylist(project)
  else if (['mp3', 'ogg', 'aac', 'm4a'].includes(name)) await makeTrack(project, name)
  // A guide and a fixture can share a name (e.g. sizing). Select the source explicitly.
  else if (name.startsWith('guide-')) await makeRecipe(project, name.slice(6))
  else if (name === 'photos') await makePhotos(project)
  else if (name === 'gif') await makeGif(project, 7)
  else if (name === 'fill') await makeFraming(project)
  else if (name === 'typeface') await makeTypeProject(project)
  else if (name === 'simple-counter') await fs.copyFile(simpleCounter, path.join(project, 'App.vue'))
  else if (
    [
      'scroll',
      'focus',
      'drawing',
      'volumes',
      'grid',
      'ports',
      'palette',
      'tickets',
      'routes',
      'letter',
      'sizing',
      'parcel',
      'arcs'
    ].includes(name)
  )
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
  return openVM(t, vm, { name, background, media, project, pointing })
}

function testBoot(name, background, check) {
  test('OVMF · ' + name, { timeout: 90000 }, async (t) => check(await boot(t, name, background)))
}

for (const [source, adapter] of [
  ['film', 'audio'],
  ['stream', 'audio'],
  ['film', 'hda'],
  ['stream', 'ich9']
])
  test(
    'OVMF · synchronized video + 600 Hz PCM through ' +
      (adapter === 'audio' ? 'AC97' : adapter) +
      ', replay and fullscreen · ' +
      source,
    { timeout: 90000 },
    async (t) => {
      const { screen, keys, until, shot, sound } = await boot(t, source, 0xffffff, 'cdrom', adapter)
      const color = (frame) => frame.rgb[frame.w * 110 + 120]
      assert.ok(!screen.rgb.includes(0xff6611), adapter + ' not available')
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
      for (const channel of [0, 1]) {
        const hz = measuredTone(wav, channel)
        assert.ok(Math.abs(hz - 600) < 4, 'frequency was ' + hz)
      }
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

testBoot('orbits', 0x091428, async ({ keys, ui, screen, until, shot }) => {
  sameFrame(screen, ui)
  await keys('right')
  ui.app.key(65539)
  assert.ok(ui.find('60°'))
  // The planet and the angle are transferred to GOP in distinct regions.
  // The first changed region does not establish that the scanout is done.
  const moved = await waitForFrame(shot, ui)
  assert.ok(moved.rgb.reduce((n, p, i) => n + (p !== screen.rgb[i]), 0) > 1200, 'an orbital step')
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

async function exerciseGallery({ keys, until, shot, ui }) {
  await waitForFrame(shot, ui)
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
  const { ui, keys, shot, capture, until } = await boot(t, 'viewer', 0x191923, 'cdrom')
  await waitForFrame(shot, ui)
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
  await keys('g')
  ui.app.key(103)
  const { x, y, w, h } = ui.id('photo')
  const first = await until((f) => f.rgb.includes(0x0a1025), 'northern lights')
  await until((f) => {
    let delta = 0
    for (let i = y; i < y + h; i += 2)
      for (let j = x; j < x + w; j += 2) {
        const k = i * f.w + j
        if (f.rgb[k] !== first.rgb[k]) delta++
      }
    return delta > 500
  }, 'GIF motion')
  await keys('home')
  ui.app.key(65543)
  assert.ok(ui.find('Play GIF'))
  await capture('viewer-aurora', await waitForFrame(shot, ui))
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
  'OVMF · direct MP4 from the library on USB matches the preview after a pointer seek',
  { timeout: 120000 },
  async (t) => {
    const { ui, keys, move, input, until, capture, shot } = await boot(t, 'library', 0x10191f, 'usb', 'hda')
    await keys('f7')
    ui.app.key(65553)
    const { x, y, w, h } = ui.id('direct')
    const value = (f, i, j) => f.rgb[(y + j) * f.w + x + i]
    await until((f) => value(f, 10, h - 18) === 0xf5f5f5, 'Cove playing')
    async function clickAt(dx, dy) {
      await move(x + dx, y + dy)
      ui.app.pointer(x + dx, y + dy, 0)
      await input('mouse_button 1')
      ui.app.pointer(x + dx, y + dy, 1)
      await input('mouse_button 0')
      ui.app.pointer(x + dx, y + dy, 0)
    }
    await clickAt(15, h - 18)
    await until((f) => value(f, 10, h - 18) === 0x242424, 'Cove paused')
    // The timeline of the 460 px control spans [182,328] relative to its left edge.
    await clickAt(255, h - 18)
    await move(40, 40)
    ui.app.pointer(40, 40, 0)
    function match(frame) {
      for (let j = 2; j < h - 2; j++)
        for (let i = 2; i < w - 2; i++) {
          const at = (y + j) * frame.w + x + i
          if (frame.rgb[at] !== ui.rgb[at]) return false
        }
      return true
    }
    const image = await until(match, 'paused frame at six seconds')
    await capture('library-cove', image)
    await delay(350)
    assert.ok(match(await shot()), 'a paused movie should not advance')
    await clickAt(15, h - 18)
    await until((f) => {
      if (value(f, 10, h - 18) !== 0xf5f5f5) return false
      let changed = 0
      for (let j = 4; j < h - 38; j += 4)
        for (let i = 4; i < w - 4; i += 4) if (value(f, i, j) !== value(image, i, j)) changed++
      return changed > 100
    }, 'Cove resumed')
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

test(
  'OVMF · firefly ferry scores a catch, freezes on pause and redraws its starting scene',
  { timeout: 90000 },
  async (t) => {
    const { ui, screen, keys, until, shot, capture } = await boot(t, 'lantern', 0x0c1525, 'cdrom')
    sameFrame(screen, ui)
    await keys('spc')
    ui.app.key(32)
    ui.app.advance(200)
    ui.app.advance(200)
    ui.app.advance(200)
    const { x, y, w, h } = ui.find('1 / 12')
    await capture(
      'lantern-first',
      await until((f) => {
        for (let j = y; j < y + h; j++) {
          const start = j * f.w + x
          for (let k = start; k < start + w; k++) if (f.rgb[k] !== ui.rgb[k]) return false
        }
        return true
      }, 'first firefly caught')
    )
    await keys('spc')
    const box = ui.id('lake')
    const paused = await until((f) => {
      const start = (box.y + 120) * f.w
      return f.rgb.subarray(start, start + 50 * f.w).includes(0xffdb83)
    }, 'pause overlay')
    await delay(350)
    sameFrame(await shot(), paused)
    await keys('r')
    ui.type('r')
    await waitForFrame(shot, ui)
  }
)

test('OVMF · monitor receives timer samples, draws bars and freezes them', { timeout: 90000 }, async (t) => {
  const { ui, keys, until, shot, capture } = await boot(t, 'pulse', 0x081424, 'cdrom')
  const box = ui.id('chart')
  function region(f, n) {
    const data = new Uint32Array(n.w * n.h)
    for (let i = 0; i < n.h; i++) {
      const start = (n.y + i) * f.w + n.x
      data.set(f.rgb.subarray(start, start + n.w), i * n.w)
    }
    return data
  }
  await until((f) => region(f, box).filter((c) => c === 0xffb578).length >= 9 * 2 * 5, 'five time windows')
  await keys('spc')
  const frozen = await until((f) => region(f, ui.find('LIVE')).includes(0xffb578), 'frozen badge')
  await delay(520)
  assert.deepEqual(region(await shot(), box), region(frozen, box))
  await capture('pulse-frozen', frozen)
  await keys('r')
  await until((f) => !region(f, box).includes(0xffb578), 'chart reset')
  await keys('spc')
  await until((f) => region(f, box).includes(0xffb578), 'new sample')
})

test(
  'OVMF · intro finishes, chainloads two EFI utilities and replays after both returns',
  { timeout: 120000 },
  async (t) => {
    const { ui, keys, until, capture, screen } = await boot(t, 'departure', 0x101b32, 'cdrom', 'audio')
    ui.app.advance(4200)
    const cabin = ui.id('cabin')
    const board = (f) =>
      f.rgb[0] === 0x101b32 && f.rgb[(cabin.y + 20) * f.w + cabin.x + cabin.w - 22] === 0xffd292
    assert.ok(!board(screen), 'opening film')
    await capture('departure-menu', await until(board, 'end of intro'))
    await keys('ret')
    await capture('departure-cabin', await until((f) => f.rgb[0] === 0x14283b, 'flight computer'))
    await keys('ret')
    await until(board, 'return from cabin')
    await keys('tab', 'ret')
    await capture(
      'departure-screen',
      await until((f) => f.rgb[0] === 0xffffff && f.rgb[Math.floor(f.w / 2)] === 0x00ff00, 'display bars')
    )
    await keys('right', 'right')
    await until((f) => f.rgb[0] === 0xff0000, 'change display test page')
    await keys('ret')
    await until((f) => f.rgb[0] === 0x101b32, 'return from display')
    await keys('f4')
    const skip = ui.find('F4 Replay')
    assert.ok(skip)
    await capture(
      'departure-replay',
      await until(
        (f) => f.rgb[0] === 0x101b32 && f.rgb[(cabin.y + 20) * f.w + cabin.x + 600] !== 0x223b5a && !board(f),
        'restart film'
      )
    )
    await keys('f4')
    await until(board, 'skip film')
  }
)

test(
  'OVMF · named grid areas, nested row spans and reflow keep keyboard focus on ISO',
  { timeout: 90000 },
  async (t) => {
    const { ui, screen, keys, until, capture } = await boot(t, 'grid', 0xe8eef4, 'cdrom')
    sameFrame(screen, ui)
    ui.app.key(13)
    await keys('ret')
    const flipped = await until(
      (frame) => frame.rgb[frame.w * 78 + 26] === 0x47bc9c,
      'move the sidebar and resize nested tracks'
    )
    sameFrame(flipped, ui)
    await keys('tab', 'ret')
    ui.app.key(9)
    ui.app.key(13)
    const { x, y } = ui.find('Stop 5')
    const filled = await until(
      (frame) => frame.rgb[frame.w * (y + 6) + x + 6] === 0xffd980,
      'insert the fifth stop'
    )
    sameFrame(filled, ui)
    await capture('grid-stops', filled)
  }
)

test(
  'OVMF · drag two native scrollbars to reach a distant table button with sticky headings',
  { timeout: 90000 },
  async (t) => {
    const { ui, screen, move, input, shot, keys, capture } = await boot(t, 'ports', 0xe8eef4, 'cdrom')
    sameFrame(screen, ui)
    async function drag(x, y, u, v) {
      await move(x, y)
      ui.app.pointer(x, y, 0)
      await input('mouse_button 1')
      ui.app.pointer(x, y, 1)
      await move(u, v)
      ui.app.pointer(u, v, 2)
      await input('mouse_button 0')
      ui.app.pointer(u, v, 0)
      await waitForFrame(shot, ui, { x: u, y: v })
    }
    await drag(60, 241, 468, 242)
    await drag(373, 90, 374, 330)
    assert.ok(ui.find('360 / 180 of 720 · Disk 0'))
    await move(275, 219)
    ui.app.pointer(275, 219, 0)
    await input('mouse_button 1')
    ui.app.pointer(275, 219, 1)
    await input('mouse_button 0')
    ui.app.pointer(275, 219, 0)
    assert.ok(ui.find('360 / 180 of 720 · Disk 8'))
    await capture('scrolled', await waitForFrame(shot, ui, { x: 275, y: 219 }))
    await keys('home')
    ui.app.key(65543)
    assert.ok(ui.find('360 / 0 of 720 · Disk 8'))
    await waitForFrame(shot, ui, { x: 275, y: 219 })
    const link = ui.find('Last disk')
    const x = link.x + 8,
      y = link.y + 8
    await move(x, y)
    ui.app.pointer(x, y, 0)
    await input('mouse_button 1')
    ui.app.pointer(x, y, 1)
    await input('mouse_button 0')
    ui.app.pointer(x, y, 0)
    assert.ok(ui.id('disk8').focused && ui.find('360 / 180 of 720 · Disk 8'))
    await waitForFrame(shot, ui, { x, y })
  }
)

test(
  'OVMF · reactive variables, sibling combinators and data attributes agree with the preview',
  { timeout: 90000 },
  async (t) => {
    const { ui, screen, keys, until, shot } = await boot(t, 'palette', 0xe8eef4, 'cdrom')
    sameFrame(screen, ui)
    await keys('ret')
    ui.app.key(13)
    sameFrame(await until((f) => f.rgb[0] === 0x162635, 'night theme'), ui)
    const before = ui.find('Display 1').y
    await keys('tab', 'ret')
    ui.app.key(9)
    ui.app.key(13)
    assert.ok(ui.find('Display 1').y > before)
    await waitForFrame(shot, ui)
    await keys('tab', 'ret')
    ui.app.key(9)
    ui.app.key(13)
    assert.ok(ui.find('Selected 1'))
    const first = ui.find('Display 1')
    const picked = await until(
      (f) => f.rgb[(first.y + 6) * f.w + first.x + 6] === 0x42bf9f,
      'selected data attribute'
    )
    sameFrame(picked, ui)
  }
)

for (const [kind, size, rate, target] of [
  ['hd', '1280 × 720', 30, '40/90'],
  ['jpeg', '480 × 270', 24, '32/72'],
  ['avi', '480 × 270', 24, '32/72'],
  ['avc', '480 × 270', 24, '32/72']
])
  test(
    `OVMF · ${kind} media on ISO uses indexed ${rate} fps images with matching seek and moving overlay`,
    { timeout: 90000 },
    async (t) => {
      const { ui, screen, keys, shot, capture, until, sound } = await boot(t, kind, 0xffffff, 'cdrom', 'hda')
      assert.ok(ui.find(`Cinema ${size} · ${rate} fps`), ui.texts())
      sameFrame(screen, ui)
      const get = (frame, x, y) => frame.rgb[frame.w * y + x]
      assert.equal(get(screen, 28, 380), 0xffffff)
      await keys('b')
      ui.app.key(98)
      const middle = await waitForFrame(shot, ui)
      assert.equal(get(middle, 28, 380), 0xff0000)
      assert.equal(get(middle, 190, 380), 0xffffff)
      await keys('k')
      ui.app.key(107)
      const next = await waitForFrame(shot, ui)
      assert.ok(ui.texts().some((s) => s.startsWith(`Frame ${target} plays`)))
      assert.equal(get(next, 190, 380), 0xff)
      assert.equal(get(next, 340, 380), 0xffffff)
      assert.equal(get(next, 400, 442), 0x151515, 'English captions')
      assert.equal(get(next, 400, 416), 0xff)
      await capture('cinema-' + kind, next)
      await keys('c')
      ui.app.key(99)
      const french = await waitForFrame(shot, ui)
      assert.equal(get(french, 400, 416), 0x151515, 'French captions wrap to two lines')
      assert.equal(get(french, 400, 442), 0x151515)
      await capture('cinema-' + kind + '-fr', french)
      await keys('c')
      ui.app.key(99)
      const off = await waitForFrame(shot, ui)
      assert.equal(get(off, 400, 442), 0xff, 'disabled captions')
      if (kind !== 'hd') {
        await keys('s')
        await until((f) => get(f, 120, 110) === 0xff0000, kind + ' rewind')
        await keys('spc')
        await until((f) => get(f, 120, 110) === 0xff, kind + ' scene change')
        await keys('spc')
        await until((f) => f.rgb.includes(0xbbeedd), kind + ' pause')
        const wav = await sound()
        for (const channel of [0, 1]) {
          const hz = measuredTone(wav, channel)
          assert.ok(Math.abs(hz - 600) < 4)
          t.diagnostic(kind + ' channel ' + (channel + 1) + ' · ' + hz.toFixed(2) + ' Hz')
        }
      }
    }
  )

test(
  'OVMF · VFM2 seeks rebuild two independent films on ISO from bounded patch chains',
  { timeout: 90000 },
  async (t) => {
    const { ui, screen, keys, shot, capture } = await boot(t, 'phrases', 0xffffff, 'cdrom')
    sameFrame(screen, ui)
    for (const [key, n] of [
      ['k', 43],
      ['b', 11],
      ['r', 1],
      ['k', 43]
    ]) {
      await keys(key)
      ui.type(key)
      const frame = await waitForFrame(shot, ui)
      assert.ok(ui.find(n + ' and ' + (49 - n)), ui.texts())
      phrasePixels(ui, 'left', n, frame.w, frame.rgb)
      phrasePixels(ui, 'right', 49 - n, frame.w, frame.rgb)
      if (key === 'b') await capture('vfm2', frame)
    }
  }
)

test(
  'OVMF · styled option rows, SVG icons and selected content agree on an ISO',
  { timeout: 90000 },
  async (t) => {
    const { ui, keys, shot, capture, move, input } = await boot(t, 'tickets', 0xffffff, 'cdrom')
    const first = await waitForFrame(shot, ui)
    assert.ok(first.rgb.includes(0x148362) && !first.rgb.includes(0xdb5926))
    await keys('ret')
    ui.app.key(13)
    const open = await waitForFrame(shot, ui)
    assert.ok(open.rgb.includes(0x148362) && open.rgb.includes(0xdb5926))
    await capture('tickets-open', open)
    await keys('end', 'ret')
    ui.app.key(65544)
    ui.app.key(13)
    const picked = await waitForFrame(shot, ui)
    assert.ok(picked.rgb.includes(0xdb5926) && !picked.rgb.includes(0x148362))
    assert.ok(ui.find('Ticket S to 2'))
    await keys('ret')
    ui.app.key(13)
    const menu = await waitForFrame(shot, ui)
    const mark = menu.rgb.indexOf(0x148362),
      x = (mark % menu.w) + 2,
      y = Math.floor(mark / menu.w) + 3
    await move(x, y)
    ui.app.pointer(x, y, 0)
    await input('mouse_button 1')
    ui.app.pointer(x, y, 1)
    await input('mouse_button 0')
    ui.app.pointer(x, y, 0)
    await capture('tickets-north', await waitForFrame(shot, ui, { x, y }))
    assert.equal(ui.id('zone').text, 'North 1 min')
    assert.ok(ui.find('Ticket N to 2'))
  }
)

test('OVMF · multiple listbox keyboard, row hit testing, reset and scroll', { timeout: 90000 }, async (t) => {
  const { ui, keys, shot, capture, move, input, command } = await boot(t, 'routes', 0xffffff, 'cdrom')
  await waitForFrame(shot, ui)
  await keys('down', 'spc', 'end', 'spc')
  for (const key of [65537, 32, 65544, 32]) ui.app.key(key)
  assert.ok(ui.find('3 selected / 2 edits'), ui.texts())
  await capture('waypoints-last', await waitForFrame(shot, ui))
  const a = ui.id('routes'),
    x = a.x + 32,
    y = a.y + 13
  await move(x, y)
  ui.app.pointer(x, y, 0)
  await input('mouse_button 1')
  ui.app.pointer(x, y, 1)
  await input('mouse_button 0')
  ui.app.pointer(x, y, 0)
  assert.equal(ui.id('routes').text, 'Atlas Base camp, Birch, Dawn, Glade')
  await waitForFrame(shot, ui, { x, y })
  for (const down of [true, false])
    await command('input-send-event', { events: [{ type: 'btn', data: { button: 'wheel-up', down } }] })
  await delay(165)
  ui.app.pointer(x, y, 0, 1)
  await waitForFrame(shot, ui, { x, y })
  await keys('tab', 'ret')
  ui.app.key(9)
  ui.app.key(13)
  assert.ok(ui.find('1 selected / 3 edits'), ui.texts())
  await waitForFrame(shot, ui, { x, y })
})

test(
  'OVMF · wrapped text, nested links, pointer holes and resize agree with the preview',
  { timeout: 90000 },
  async (t) => {
    const { ui, keys, shot, capture, move, input } = await boot(t, 'letter', 0xffffff, 'cdrom')
    await capture('paragraph', await waitForFrame(shot, ui))
    const n = ui.id('notes')
    assert.equal(n.h, 48)
    const click = async (x, y, want) => {
      await move(x, y)
      ui.app.pointer(x, y, 0)
      await input('mouse_button 1')
      ui.app.pointer(x, y, 1)
      await input('mouse_button 0')
      ui.app.pointer(x, y, 0)
      assert.ok(ui.find('Notes ' + want), ui.texts())
      await waitForFrame(shot, ui, { x, y })
    }
    await click(n.x + 12, n.y + 12, 0)
    await click(n.x + 12, n.y + 36, 1)
    await click(n.x + n.w - 15, n.y + 12, 2)
    await keys('tab', 'ret')
    ui.app.key(9)
    ui.app.key(13)
    assert.equal(ui.id('notes').h, 24)
    await capture('paragraph-wide', await waitForFrame(shot, ui, { x: n.x + n.w - 15, y: n.y + 12 }))
  }
)

test(
  'OVMF · content-box, border-box and flex basis control pointer regions after a style change',
  { timeout: 90000 },
  async (t) => {
    const { ui, keys, shot, capture, move, input } = await boot(t, 'sizing', 0xffffff, 'cdrom')
    await capture('sizing-small', await waitForFrame(shot, ui))
    assert.equal(ui.id('outside').w, 168)
    assert.equal(ui.id('inside').w, 200)
    const b = ui.id('b')
    assert.equal(b.w, 130)
    assert.deepEqual(
      ['1', '2', '3'].map((text) => ui.find(text).w),
      [128, 128, 128]
    )
    const x = b.x + b.w - 5,
      y = b.y + 15
    await move(x, y)
    ui.app.pointer(x, y, 0)
    await input('mouse_button 1')
    ui.app.pointer(x, y, 1)
    await input('mouse_button 0')
    ui.app.pointer(x, y, 0)
    assert.ok(ui.find('Dock / 2'))
    await waitForFrame(shot, ui, { x, y })
    await keys('tab', 'tab', 'end', '1', '7', 'tab', 'ret')
    for (const key of [9, 9, 65544, 49, 55, 9, 13]) ui.app.key(key)
    assert.ok(ui.find('Dock17 / 2'))
    assert.equal(ui.id('outside').w, 200)
    assert.equal(ui.id('inside').w, 168)
    await capture('sizing-large', await waitForFrame(shot, ui, { x, y }))
  }
)

test(
  'OVMF · image map, background and video positioning switch together on a booted ISO',
  { timeout: 90000 },
  async (t) => {
    const { ui, shot, capture, move, input } = await boot(t, 'fill', 0xffffff, 'cdrom')
    await capture('fit-top', await waitForFrame(shot, ui))
    let cursor
    const tap = async (id) => {
      const a = ui.id(id),
        x = a.x + (a.w >> 1),
        y = a.y + (a.h >> 1)
      cursor = { x, y }
      await move(x, y)
      ui.app.pointer(x, y, 0)
      await input('mouse_button 1')
      ui.app.pointer(x, y, 1)
      await input('mouse_button 0')
      ui.app.pointer(x, y, 0)
      return waitForFrame(shot, ui, cursor)
    }
    await tap('photo')
    assert.ok(ui.find('Map Sky'))
    await tap('swap')
    const result = await tap('photo')
    assert.ok(ui.find('Map Sea'))
    const video = ui.id('film')
    assert.equal(result.rgb[(video.y + 9) * result.w + video.x + 20], 0)
    assert.equal(result.rgb[(video.y + 105) * result.w + video.x + 20], 0xff0000)
    await capture('fit-bottom', result)
  }
)

test(
  'OVMF · full-match patterns, validation hints, reserved numbers and submission on ISO',
  { timeout: 90000 },
  async (t) => {
    const { ui, keys, shot, capture } = await boot(t, 'parcel', 0xffffff, 'cdrom')
    const step = async (input, presses, label, save) => {
      await keys(...input)
      for (const code of presses) ui.app.key(code)
      assert.ok(ui.find(label), ui.texts().join(', '))
      const frame = await waitForFrame(shot, ui)
      if (save) await capture('parcel-' + save, frame)
    }
    await waitForFrame(shot, ui)
    await step(['ret'], [13], 'Fill in this field. / 1 / 0')
    await step(['a', 'b', 'ret'], [97, 98, 13], 'Match the requested format. / 2 / 0', 'format')
    await step(['1', '7', 'tab', 'tab', 'ret'], [49, 55, 9, 9, 13], 'Reserved code. / 3 / 0', 'reserved')
    await step(['backspace', '9', 'ret'], [8, 57, 13], 'Sent / 3 / 1', 'sent')
    assert.ok(ui.find('Ready to ship'))
    await step(['tab', 'tab', 'tab', 'ret'], [9, 9, 9, 13], 'Waiting')
    await step(['tab', 'ret'], [9, 13], 'Sent / 3 / 2')
  }
)

test(
  'OVMF · an 80-frame WAV loop in 64-bit float retains its 600 Hz period on an HD Audio ISO',
  { timeout: 90000 },
  async (t) => {
    const { ui, keys, shot, sound } = await boot(t, 'loop', 0xffffff, 'cdrom', 'hda')
    assert.ok(ui.find('Playing at 100'))
    await waitForFrame(shot, ui)
    await delay(1200)
    await keys('ret')
    ui.app.key(13)
    assert.ok(ui.find('Paused at 100'))
    await waitForFrame(shot, ui)
    await keys('ret', 'tab', 'tab', 'tab', 'tab', 'tab', 'tab', 'ret')
    for (const key of [13, 9, 9, 9, 9, 9, 9, 13]) ui.app.key(key)
    assert.ok(ui.find('Balance -100 / -100'))
    await waitForFrame(shot, ui)
    await delay(350)
    await keys('tab', 'ret')
    ui.app.key(9)
    ui.app.key(13)
    assert.ok(ui.find('Balance 100 / 100'))
    await waitForFrame(shot, ui)
    await delay(350)
    const pcm = await sound()
    let left = 0,
      right = 0
    for (let i = pcm.indexOf('data') + 8; i + 3 < pcm.length; i += 4) {
      const l = pcm.readInt16LE(i),
        r = pcm.readInt16LE(i + 2)
      if (!l && r) right++
      if (!r && l) left++
    }
    assert.ok(left > 5000 && right > 5000, 'isolated channel counts ' + left + ' / ' + right)
    for (const channel of [0, 1]) {
      const hz = measuredTone(pcm, channel)
      assert.ok(Math.abs(hz - 600) < 4, 'frequency was ' + hz)
    }
  }
)

test(
  'OVMF · open PNG and JPEG on the FAT volume, discard a partial photo and load again',
  { timeout: 90000 },
  async (t) => {
    const { ui, keys, shot, capture } = await boot(t, 'photos', 0xffffff, 'usb')
    const { x, y } = ui.id('photo')
    const first = await waitForFrame(shot, ui)
    assert.ok(ui.find('OK / 1 / 0 / 432 x 252'))
    assert.equal(first.rgb[(y + 10) * first.w + x + 8], 0xdc3028)
    assert.equal(first.rgb[(y + 10) * first.w + x + 350], 0x224466)
    await capture('photo-png', first)
    for (const [key, status] of [
      ['j', 'OK / 2 / 0 / 432 x 252'],
      ['e', 'Invalid or unsupported JPEG / 2 / 1 / 0 x 0'],
      ['p', 'OK / 3 / 1 / 432 x 252']
    ]) {
      await keys(key)
      ui.app.key(key.charCodeAt(0))
      assert.ok(ui.find(status), ui.texts())
      const frame = await waitForFrame(shot, ui)
      await capture('photo-' + key, frame)
    }
  }
)

test(
  'OVMF · reactive SVG arcs, dashed paths and radial Canvas light on ISO',
  { timeout: 90000 },
  async (t) => {
    const { ui, keys, shot, capture, move, input } = await boot(t, 'arcs', 0xe8eef4, 'cdrom')
    const map = ui.id('map')
    const at = (f, x, y) => f.rgb[(y + map.y) * f.w + map.x + x]
    const first = await waitForFrame(shot, ui)
    assert.equal(at(first, 105, 82), 0x17364c)
    assert.equal(at(first, 20, 105), 0xdbe4eb)
    await capture('waypoints-start', first)
    await keys('r', 'l')
    ui.type('rl')
    const next = await waitForFrame(shot, ui)
    assert.equal(at(next, 105, 82), 0xffffff)
    assert.equal(at(next, 105, 116), 0x17364c)
    assert.notEqual(at(next, 20, 105), 0xdbe4eb)
    const art = ui.id('art')
    const lamp = (art.y + 80) * first.w + art.x + 52
    assert.ok((first.rgb[lamp] & 0xff) > 130)
    assert.notEqual(first.rgb[lamp], next.rgb[lamp])
    await capture('waypoints-shift', next)
    const x = map.x + 109,
      y = map.y + 116
    await move(x, y)
    ui.app.pointer(x, y, 0)
    await input('mouse_button 1')
    ui.app.pointer(x, y, 1)
    await input('mouse_button 0')
    ui.app.pointer(x, y, 0)
    assert.ok(ui.find('78% / selected'), ui.texts())
    await waitForFrame(shot, ui, { x, y })
  }
)

for (const [format, kind] of [
  ['mp3', 'MP3'],
  ['ogg', 'Ogg Vorbis'],
  ['aac', 'AAC-LC'],
  ['m4a', 'M4A']
])
  test(
    'OVMF · raw ' + kind + ' from FAT, HD Audio, pause, seek and resume',
    { timeout: 90000 },
    async (t) => {
      const { ui, keys, shot, sound } = await boot(t, format, 0xffffff, 'usb', 'hda')
      const check = async (text) => {
        assert.ok(ui.find(text), ui.texts().join(' '))
        await waitForFrame(shot, ui)
      }
      // ADTS keeps the initial 1024 samples of encoder delay and final padding.
      const duration = format === 'aac' ? Math.ceil((217 * 1024 * 1000) / 44100) : 5000
      await check('Playing / ' + duration + ' ms / 0 seeks')
      await delay(1100)
      await keys('ret', 'tab', 'ret')
      for (const key of [13, 9, 13]) ui.app.key(key)
      await check('Paused / ' + duration + ' ms / 1 seeks')
      await keys('tab', 'ret', 'tab', 'ret')
      for (const key of [9, 13, 9, 13]) ui.app.key(key)
      await check('Playing / ' + duration + ' ms / 2 seeks')
      await delay(900)
      const pcm = await sound()
      for (const channel of [0, 1]) {
        const hz = measuredTone(pcm, channel)
        assert.ok(Math.abs(hz - 600) < 4, 'frequency was ' + hz)
        t.diagnostic(kind + ' channel ' + (channel + 1) + ' · ' + hz.toFixed(2) + ' Hz')
      }
    }
  )

test(
  'OVMF · intrinsic flex, line stretching and stable focus in the departure board guide',
  { timeout: 90000 },
  async (t) => {
    const { ui, keys, shot, capture, move, input } = await boot(t, 'guide-flex', 0xffffff, 'cdrom')
    assert.equal(ui.id('bay').w, 160)
    await capture('flex-wide', await waitForFrame(shot, ui))
    await keys('r', 'c')
    ui.type('rc')
    const lake = ui.id('lake')
    assert.ok(lake.x < ui.id('bay').x)
    assert.ok(ui.id('bay').focused)
    assert.equal(lake.h, 52)
    assert.equal(ui.id('cape').w, 320)
    await waitForFrame(shot, ui)
    const x = lake.x + lake.w - 8,
      y = lake.y + lake.h - 9
    await move(x, y)
    ui.app.pointer(x, y, 0)
    await input('mouse_button 1')
    ui.app.pointer(x, y, 1)
    await input('mouse_button 0')
    ui.app.pointer(x, y, 0)
    assert.ok(ui.find('Trajet Grand Lac'))
    await capture('flex-compact', await waitForFrame(shot, ui, { x, y }))
    await keys('c', 'tab', 'ret')
    for (const key of [99, 9, 13]) ui.app.key(key)
    assert.ok(ui.find('Trajet Cap'))
    await waitForFrame(shot, ui, { x, y })
  }
)

test(
  'OVMF · keyed players retain audio controls, focus and a paused frame when reordered on ISO',
  { timeout: 90000 },
  async (t) => {
    const { ui, keys, shot, capture } = await boot(t, 'playlist', 0xffffff, 'cdrom', 'hda')
    const sync = async (key, code) => {
      await keys(key)
      ui.app.key(code)
      return waitForFrame(shot, ui)
    }
    await waitForFrame(shot, ui)
    await sync('f1', 65547)
    assert.ok(ui.find('First · 80 · 31'))
    await sync('f2', 65548)
    assert.ok(ui.id('North').focused)
    await sync('up', 65536)
    assert.ok(ui.find('North · Ready 1300 ms · 85'))
    await capture('playlist-take', await sync('f3', 65549))
    assert.ok(ui.find('Mix · 3 loaded · 2 decks'))
    assert.ok(ui.find('First · 50 · 0'))
    await sync('f1', 65547)
    assert.ok(ui.find('East · Ready 1300 ms · 50'))
    await sync('f4', 65550)
    assert.ok(ui.find('Mix · 3 loaded · 1 decks'))
  }
)

test(
  'OVMF · open a raw AVI from the file picker in the guide, seek and close it',
  { timeout: 90000 },
  async (t) => {
    const { ui, keys, shot, capture } = await boot(t, 'camera', 0xffffff, 'usb')
    await waitForFrame(shot, ui)
    await keys('ret', 'ret', 'd', 'ret')
    for (const key of [13, 13, 100, 13]) ui.app.key(key)
    assert.ok(ui.find('Image 1 sur 60'), ui.texts())
    await waitForFrame(shot, ui)
    await keys('tab', 'right')
    ui.app.key(9)
    ui.app.key(65539)
    assert.ok(ui.find('Image 6 sur 60'), ui.texts())
    await capture('camera-seek', await waitForFrame(shot, ui))
    await keys('tab', 'ret')
    ui.app.key(9)
    ui.app.key(13)
    assert.ok(!ui.texts().some((line) => line.startsWith('Image ')))
    await waitForFrame(shot, ui)
  }
)

test(
  'OVMF · relative selectors update a checklist after keyboard entry, checkbox and reset',
  { timeout: 90000 },
  async (t) => {
    const { ui, keys, shot, capture } = await boot(t, 'guide-relations', 0xe8eef4, 'cdrom')
    const sync = async (...steps) => {
      for (const [name, code] of steps) {
        await keys(name)
        ui.app.key(code)
      }
      return waitForFrame(shot, ui)
    }
    assert.ok(ui.rgb.includes(0x87460a) && ui.rgb.includes(0xf0f5fb))
    await capture('checklist-empty', await sync())
    await sync(['a', 97], ['r', 114], ['c', 99], ['tab', 9])
    assert.ok(ui.id('beacon').focused && !ui.rgb.includes(0xf0f5fb))
    await capture('checklist-ready', await sync(['spc', 32]))
    assert.ok(ui.find('Départ autorisé') && ui.rgb.includes(0x126045) && ui.rgb.includes(0xdaf6e7))
    await sync(['tab', 9], ['ret', 13])
    assert.ok(ui.find('Contrôles en attente') && ui.rgb.includes(0x87460a) && !ui.rgb.includes(0xdaf6e7))
  }
)

test(
  'OVMF · Unicode icons, reactive labels and whole-glyph editing agree with the preview',
  { timeout: 90000 },
  async (t) => {
    const { ui, keys, shot, capture } = await boot(t, 'guide-unicode', 0xe4e6eb, 'usb')
    assert.ok(ui.find('🔧') && ui.find('Ariane 🚀'))
    await capture('flight-start', await waitForFrame(shot, ui))
    for (const [name, icon] of [
      ['signal', '📡'],
      ['orbit', '🌍']
    ]) {
      await keys('ret')
      ui.app.key(13)
      assert.ok(ui.find(icon))
      await capture('flight-' + name, await waitForFrame(shot, ui))
    }
    assert.ok(!ui.rgb.includes(0xb42c38))
    await keys('tab', 'end', 'x')
    for (const k of [9, 65544, 120]) ui.app.key(k)
    assert.ok(ui.rgb.includes(0xb42c38))
    await waitForFrame(shot, ui)
    await keys('backspace', 'backspace')
    ui.app.key(8)
    ui.app.key(8)
    assert.ok(!ui.rgb.includes(0xb42c38))
    assert.equal(ui.id('flight-name').text, 'Ariane ')
    await waitForFrame(shot, ui)
  }
)

test(
  'OVMF · positioned WebVTT speakers, styled text and reverse seek on a USB drive',
  { timeout: 90000 },
  async (t) => {
    const { ui, keys, shot, capture } = await boot(t, 'guide-captions', 0xe8eef4, 'usb', 'hda')
    assert.ok(ui.find('2 / 2') && ui.rgb.includes(0x00ffff) && ui.rgb.includes(0xffff00))
    await capture('radio-both', await waitForFrame(shot, ui))
    for (const [key, label] of [
      ['k', 'Delta'],
      ['c', 'Silence'],
      ['c', 'Delta'],
      ['j', 'Tour']
    ]) {
      await keys(key)
      ui.type(key)
      assert.ok(ui.find(label))
      await capture('radio-' + label, await waitForFrame(shot, ui))
    }
  }
)

test(
  'OVMF · opacity groups fade a layered SVG without changing the route overprint',
  { timeout: 90000 },
  async (t) => {
    const { ui, keys, shot, capture } = await boot(t, 'guide-opacity', 0xe8eef4, 'cdrom')
    assert.ok(ui.find('50 %') && ui.id('fade').focused)
    await capture('opacity-half', await waitForFrame(shot, ui))
    for (const [name, code, value] of [
      ['end', 65544, 100],
      ['home', 65543, 0],
      ['right', 65539, 10]
    ]) {
      await keys(name)
      ui.app.key(code)
      assert.ok(ui.find(value + ' %'))
      assert.equal(ui.rgb.includes(0xffc252), value === 100)
      await capture('opacity-' + value, await waitForFrame(shot, ui))
    }
  }
)

test(
  'OVMF · generated content follows data and routes a click on the badge to its origin',
  { timeout: 90000 },
  async (t) => {
    const { ui, keys, shot, capture, move, input } = await boot(t, 'guide-generated', 0xe8eef4, 'usb')
    assert.ok(ui.find('Brest') && ui.id('sample').focused)
    await capture('station-before', await waitForFrame(shot, ui))
    await keys('ret', 'ret')
    ui.app.key(13)
    ui.app.key(13)
    assert.ok(ui.find('En service') && ui.rgb.includes(0x14825e))
    await capture('station-after', await waitForFrame(shot, ui))
    const { x, y } = ui.find('2')
    await move(x + 8, y + 8)
    ui.app.pointer(x + 8, y + 8, 0)
    for (const down of [1, 0]) {
      await input('mouse_button ' + down)
      ui.app.pointer(x + 8, y + 8, down)
    }
    assert.ok(ui.find('3'))
    // Move the hardware cursor off the label before comparing its pixels.
    await move(520, 245)
    ui.app.pointer(520, 245, 0)
    await capture('station-click', await waitForFrame(shot, ui, { x: 520, y: 245 }))
    await keys('tab', 'ret')
    ui.app.key(9)
    ui.app.key(13)
    assert.ok(ui.find('0') && ui.rgb.includes(0xce7935))
    await waitForFrame(shot, ui, { x: 520, y: 245 })
  }
)

test(
  'OVMF · collapsed table borders, dynamic row groups and captions from the timetable guide',
  { timeout: 90000 },
  async (t) => {
    const { ui, keys, shot, capture, move, input } = await boot(t, 'guide-timetable', 0xe8eef4, 'usb')
    const board = ui.id('board')
    assert.equal(ui.id('am').h, 84)
    assert.equal(ui.id('am').x, ui.id('pm').x)
    await capture('timetable-start', await waitForFrame(shot, ui))
    await keys('ret')
    ui.app.key(13)
    assert.equal(ui.id('am').h, 126)
    assert.equal(ui.id('bay').y + 42, ui.id('pm').y)
    await capture('timetable-joined', await waitForFrame(shot, ui))
    await keys('tab', 'ret')
    ui.app.key(9)
    ui.app.key(13)
    assert.equal(ui.id('am').h, 134)
    assert.equal(ui.id('caption').y, board.y)
    await capture('timetable-separated', await waitForFrame(shot, ui))
    const button = ui.find('Retirer')
    const x = button.x + button.w - 9,
      y = button.y + button.h - 11
    await move(x, y)
    ui.app.pointer(x, y, 0)
    for (const down of [1, 0]) {
      await input('mouse_button ' + down)
      ui.app.pointer(x, y, down)
    }
    assert.ok(ui.find('3 prises prévues'))
    await waitForFrame(shot, ui, { x, y })
  }
)

test(
  'OVMF · Cue Studio plays the movie, scrubs the waveform and adds a named cue on USB',
  { timeout: 150000 },
  async (t) => {
    const { ui, shot, keys, input, move, capture, until, sound } = await boot(
      t,
      'studio',
      0x10181b,
      'usb',
      'hda'
    )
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
    let x = ruler.x + (ruler.w >> 1)
    await move(x, y)
    ui.app.pointer(x, y, 0)
    await input('mouse_button 1')
    ui.app.pointer(x, y, 1)
    assert.equal(ui.id('time').text, '06:00')
    await waitForFrame(shot, ui, { x, y })
    x = ruler.x + Math.floor(ruler.w / 4)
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
)

test(
  'OVMF · animated GIF from USB composites partial frames, loops and freezes on command',
  { timeout: 120000 },
  async (t) => {
    const { ui, shot, keys, capture, until } = await boot(t, 'gif', 0xd3d5eb, 'usb')
    const { x, y } = ui.id('pic')
    const frame = (pattern) => (f) =>
      [...pattern].every((n, index) => f.rgb[(y + 42) * f.w + x + 42 + 108 * index] === hues[n])
    await keys('r')
    ui.app.key(114)
    await capture('gif-first', await waitForFrame(shot, ui))
    await keys('p')
    for (const name of ['1220', '3100', '0002', '1100']) {
      await until(frame(name), 'GIF pattern ' + name)
    }
    ui.app.key(112)
    ui.app.advance(2800)
    ui.app.advance(2800)
    assert.ok(ui.find('Ended 3'))
    await until(frame('0002'), 'GIF last frame')
    await capture('gif-last', await waitForFrame(shot, ui))
    await keys('r', 's')
    ui.app.key(114)
    ui.app.key(115)
    assert.ok(ui.find('Still 0'))
    await waitForFrame(shot, ui)
    await keys('e')
    ui.app.key(101)
    ui.app.advance(750)
    assert.ok(ui.find('Invalid or unsupported GIF'))
    await waitForFrame(shot, ui)
    await keys('l', 'r')
    ui.app.key(108)
    ui.app.key(114)
    assert.ok(ui.find('Paused 0'))
    await waitForFrame(shot, ui)
  }
)

test(
  'OVMF · document selection across a formatted paragraph, Ctrl+C and Ctrl+V on USB',
  { timeout: 90000 },
  async (t) => {
    const { ui, keys, shot, capture, move, input } = await boot(t, 'guide-selection', 0xe8eef4, 'usb')
    const ctrl = async (name) => {
      await keys('ctrl-' + name)
      ui.app.key_event(name.charCodeAt(0), 2, 1)
      ui.app.key_event(name.charCodeAt(0), 2, 0)
    }
    async function point(id, dx, state) {
      const node = ui.id(id),
        x = node.x + dx,
        y = node.y + 12
      await move(x, y)
      ui.app.pointer(x, y, state === 2 ? 2 : 0, 0)
      if (state === 1) {
        await input('mouse_button 1')
        ui.app.pointer(x, y, 1, 0)
      }
      if (state !== 3) {
        await input('mouse_button 0')
        ui.app.pointer(x, y, 0, 0)
      }
      return { x, y, offset: -2 }
    }
    let cursor = await point('code', 18, 1)
    await ctrl('c')
    assert.equal(ui.id('result').text, '[FR-2418]')
    await waitForFrame(shot, ui, cursor)
    cursor = await point('memo', 22, 1)
    await ctrl('v')
    assert.equal(ui.id('memo').text, 'FR-2418')
    await waitForFrame(shot, ui, cursor)
    await point('flight', 2, 3)
    await input('mouse_button 1')
    ui.app.pointer(ui.id('flight').x + 2, ui.id('flight').y + 12, 1, 0)
    cursor = await point('last', 130, 2)
    await ctrl('c')
    assert.equal(ui.id('result').text, '[ORION à 12 h.\nFR-2418\nPorte 6]')
    await capture('selection-note', await waitForFrame(shot, ui, cursor))
    await ctrl('a')
    await ctrl('c')
    assert.equal(ui.id('result').text, '[Vol ORION à 12 h.\nFR-2418\nPorte 6]')
    await waitForFrame(shot, ui, cursor)
  }
)

test(
  'OVMF · responsive tide card with nested clamp, relative edges and an SVG buoy on USB',
  { timeout: 90000 },
  async (t) => {
    const { ui, keys, shot, capture, move, input } = await boot(t, 'guide-responsive', 0xe8eef4, 'usb')
    assert.ok(ui.id('switch').focused)
    const low = ui.id('water').y
    assert.equal(ui.id('buoy').y, low - 48)
    await capture('tide-low', await waitForFrame(shot, ui))
    await keys('ret')
    ui.app.key(13)
    assert.ok(ui.find('4,80 m') && ui.id('water').y < low - 75)
    assert.equal(ui.id('buoy').y, ui.id('water').y - 48)
    await capture('tide-high', await waitForFrame(shot, ui))
    const button = ui.id('switch')
    const x = button.x + 24,
      y = button.y + 22
    await move(x, y)
    ui.app.pointer(x, y, 0)
    for (const down of [1, 0]) {
      await input('mouse_button ' + down)
      ui.app.pointer(x, y, down, 0)
    }
    assert.equal(ui.id('water').y, low)
    await waitForFrame(shot, ui, { x, y })
  }
)

function samePanel(ui, id) {
  const { x, y, w, h } = ui.id(id)
  return (f) => {
    for (let j = y; j < y + h; j++)
      for (let i = x; i < x + w; i++) if (f.rgb[j * f.w + i] !== ui.rgb[j * f.w + i]) return false
    return true
  }
}

test(
  'OVMF · signal check isolates left and right on HD Audio, then plays its embedded movie over USB',
  { timeout: 120000 },
  async (t) => {
    const { screen, ui, keys, until, capture, sound } = await boot(t, 'testcard', 0xe6e5dc, 'usb', 'hda')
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
)

test(
  'OVMF · signal check without a sound card keeps video and pointer diagnostics available',
  { timeout: 120000 },
  async (t) => {
    const { screen, ui, keys, move, input, until, capture } = await boot(t, 'testcard', 0xe6e5dc, 'cdrom')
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
)

test(
  'OVMF · safe and unsafe overflow, mirrored tracks and a folded flex item on ISO',
  { timeout: 90000 },
  async (t) => {
    const { ui, keys, shot, capture } = await boot(t, 'guide-alignment', 0xe7e5df, 'cdrom')
    const y = ui.id('toggle').y,
      width = ui.id('crop').w
    const { x } = ui.id('strip')
    assert.equal(ui.id('a').x, x)
    await capture('alignment-safe', await waitForFrame(shot, ui))
    for (const key of ['c', 'r', 'd']) {
      await keys(key)
      ui.app.key(key.charCodeAt(0))
      await capture('alignment-' + key, await waitForFrame(shot, ui))
    }
    assert.ok(ui.id('info').hidden && ui.id('crop').w > width && ui.id('crop').focused)
    assert.equal(ui.id('a').x, x - 56)
    assert.ok(ui.id('first').x > ui.id('last').x)
    assert.equal(ui.id('toggle').y, y)
    await keys('tab', 'ret', 'tab', 'ret')
    for (const code of [9, 13, 9, 13]) ui.app.key(code)
    assert.ok(ui.id('first').x < ui.id('last').x && !ui.id('info').hidden)
    assert.equal(ui.id('crop').w, width)
    await waitForFrame(shot, ui)
  }
)

test(
  'OVMF · named links replace an MP4 with a WAV and restore the picture on an ISO',
  { timeout: 110000 },
  async (t) => {
    const { ui, shot, keys, capture } = await boot(t, 'guide-navigation', 0xe8eef4, 'cdrom', 'hda')
    assert.ok(ui.find('Source 1') && ui.find('./card.mp4') && ui.id('image').focused)
    await capture('navigation-card', await waitForFrame(shot, ui))
    await keys('tab', 'ret', 'ret')
    ui.app.key(9)
    ui.app.key(13)
    ui.app.key(13)
    assert.ok(ui.find('Source 2') && ui.find('./tone.wav') && ui.id('son').focused)
    await capture('navigation-signal', await waitForFrame(shot, ui))
    await keys('left', 'ret')
    ui.app.key(65538)
    ui.app.key(13)
    assert.ok(ui.find('Source 3') && ui.find('./card.mp4') && ui.id('image').focused)
    await waitForFrame(shot, ui)
  }
)

test(
  'OVMF · flex overlay follows a paused MP4 across three chapter positions on ISO',
  { timeout: 110000 },
  async (t) => {
    const { ui, keys, shot, capture } = await boot(t, 'guide-position', 0xe8eef4, 'cdrom')
    const center = ui.id('toggle').x
    assert.ok(ui.id('toggle').focused)
    await capture('position-start', await waitForFrame(shot, ui))
    for (const key of ['d', 'b', 'c', 'a', 'd']) {
      await keys(key)
      ui.app.key(key.charCodeAt(0))
      assert.ok(ui.id('toggle').focused)
      if (key !== 'd') assert.equal(ui.id('marker').x, ui.id(key).x)
      if (key === 'c') assert.ok(ui.id('toggle').x > center && ui.find('4 s / 6 s'))
      const frame = await waitForFrame(shot, ui)
      if (key === 'c') await capture('position-end', frame)
    }
    assert.equal(ui.id('toggle').x, center)
  }
)

test(
  'OVMF · intrinsic grid shows first and last baselines for a changing itinerary on USB',
  { timeout: 90000 },
  async (t) => {
    const { ui, keys, shot, capture } = await boot(t, 'guide-sizing', 0xe8eef4, 'usb')
    const delta = () => ui.id('distance').y - ui.id('name').y
    const w = ui.id('distance').w,
      rise = delta()
    assert.equal(ui.id('name').w, 132)
    await capture('sizing-full', await waitForFrame(shot, ui))
    await keys('l')
    ui.app.key(108)
    assert.equal(delta(), rise + 24)
    await waitForFrame(shot, ui)
    await keys('ret')
    ui.app.key(13)
    assert.ok(ui.id('names').focused && ui.id('distance').w > w && ui.id('name').h === 24)
    await capture('sizing-short', await waitForFrame(shot, ui))
    await keys('n', 'tab', 'ret')
    for (const key of [110, 9, 13]) ui.app.key(key)
    assert.ok(ui.id('lines').focused && ui.id('distance').w === w && delta() === rise)
    await waitForFrame(shot, ui)
  }
)
