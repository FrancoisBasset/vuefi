import test from 'node:test'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import fs from 'node:fs/promises'
import path from 'node:path'
import { root, scratch, preview } from './support.js'
import { inspectEFI } from '../src/build.js'
import { audioDevices } from '../src/qemu.js'
import { projectTemplates as templates } from '../src/scaffold.js'
import { makePhrases } from './phrases.js'
import { makeLargeFilm } from './large-film.js'

const exec = promisify(execFile)
const cli = (cwd, ...args) =>
  exec(process.execPath, [path.join(root, 'bin/vuefi.js'), ...args], {
    cwd,
    env: { ...process.env, CI: 'true' }
  })

test('media --inspect uses the VueFI decoder across 4 GiB without producing a file', async (t) => {
  const dir = await scratch(t)
  const size = 2 ** 32 + 425000
  const file = await makeLargeFilm(dir, size)
  const before = await fs.stat(file)
  const files = (await fs.readdir(dir)).sort()
  const { stdout } = await cli(dir, 'media', 'wide.mp4', '--inspect')
  assert.match(stdout, /first and last frames/)
  assert.match(stdout, /H\.264 · 384 × 216 · 288 frames · 12\.000 s/)
  assert.match(stdout, /AAC-LC · 48000 Hz · 2 ch/)
  assert.ok(stdout.includes(size + ' bytes'))
  assert.match(stdout, /FAT32 needs 5 parts.*--split/)
  assert.equal((await fs.stat(file)).mtimeMs, before.mtimeMs)
  assert.deepEqual((await fs.readdir(dir)).sort(), files)
  await assert.rejects(cli(dir, 'media', file, '--inspect', '--split'), /--inspect alone/)
  await assert.rejects(cli(dir, 'media', file, '--inspect', '--quality', 'hd'), /--inspect alone/)
  await assert.rejects(cli(dir, 'build', '--inspect'), /Option unavailable/)
  await fs.writeFile(path.join(dir, 'bad.mov'), 'not a movie')
  await assert.rejects(cli(dir, 'media', 'bad.mov', '--inspect'), /vuefi media <file> --compression h264/)
})

test('help, version, diagnostics and invalid options work without a project', async (t) => {
  const dir = await scratch(t)
  const { stdout } = await cli(dir, 'help')
  assert.match(stdout, /vuefi build --dev/)
  for (const command of ['check', 'dev', 'run', 'new', 'doctor', 'network'])
    await assert.rejects(cli(dir, command, '--dev'), /Option unavailable/)
  for (const command of [
    'new',
    'dev',
    'run',
    'build',
    'check',
    'doctor',
    'devices',
    'wifi',
    'network',
    'audio',
    'asset',
    'help'
  ])
    assert.ok(stdout.includes('vuefi ' + command))
  for (const command of ['devices', 'network', 'audio']) {
    assert.match((await cli(dir, command)).stdout, /Host hardware/)
    await assert.rejects(() => cli(dir, command, 'extra'), /Unexpected argument/)
  }
  assert.match((await cli(dir, '--version')).stdout, /^\d+\.\d+\.\d+/)
  assert.match((await cli(dir, 'doctor')).stdout, /OVMF/)
  await assert.rejects(() => cli(dir, 'build'), /App.vue/)
  await assert.rejects(() => cli(dir, 'check', 'missing-folder'), /Project directory not found/)
  await assert.rejects(() => cli(dir, 'build', '--port', '9999'), /Option unavailable/)
  await assert.rejects(() => cli(dir, 'build', '--media', 'usb'), /Option unavailable/)
  await assert.rejects(() => cli(dir, 'run', '--network', 'wan'), /nat or none/)
  await assert.rejects(() => cli(dir, 'run', '--media', 'net'), /usb, cdrom or folder/)
  await assert.rejects(() => cli(dir, 'run', '--audio', 'host'), /ac97, hda or none/)
  await assert.rejects(() => cli(dir, 'build', '--audio', 'hda'), /Option unavailable/)
  await assert.rejects(() => cli(dir, 'asset', 'http://example.test/mark.svg'), /public HTTPS/)
  await assert.rejects(() => cli(dir, 'check', '--sha256', 'abc'), /Option unavailable/)
  await assert.rejects(() => cli(dir, 'network', '--video', 'file.mp4'), /Option unavailable/)
  await assert.rejects(() => cli(dir, 'network', '--demo', '--video', 'missing.mp4'), /regular MP4/)
  assert.deepEqual(audioDevices(false), [])
  assert.deepEqual(audioDevices(true), ['AC97'])
  assert.deepEqual(audioDevices(true, 'none'), [])
  assert.deepEqual(audioDevices(true, 'hda'), ['intel-hda', 'hda-output'])
  await assert.rejects(() => cli(dir, 'dev', '--no-iso'), /Option unavailable/)
  await assert.rejects(() => cli(dir, 'dev', '--port', '70000'), /65535/)
  await assert.rejects(() => cli(dir, 'dev', '--network', 'nat'), /auto, slow or offline/)
  await assert.rejects(() => cli(dir, 'buid'), /Unknown command/)
})

test('new --list describes each available starter and never creates a directory', async (t) => {
  const dir = await scratch(t)
  const { stdout } = await cli(dir, 'new', '--list')
  const rows = [...stdout.matchAll(/^ +([0-9]+)  ([a-z0-9_-]+) +(.+)$/gm)]
  assert.deepEqual(
    rows.map((row) => Number(row[1])),
    Array.from({ length: templates.size }, (_, i) => i + 1)
  )
  assert.deepEqual(rows.map((row) => row[2]).sort(), [...templates.keys()].sort())
  for (const [, , name, description] of rows) assert.equal(description, templates.get(name))
  assert.match(stdout, /Video and audio/)
  assert.match(stdout, /testcard.*no FFmpeg/)
  assert.doesNotMatch(stdout, /\x1b/)
  assert.ok(stdout.split('\n').every((row) => row.length <= 80))
  await assert.rejects(cli(dir, 'new', 'x', '--list'), /on its own/)
  await assert.rejects(cli(dir, 'new', '--list', '--yes'), /on its own/)
  await assert.rejects(cli(dir, 'new', '--list', '--network', 'usb'), /on its own/)
  await assert.rejects(cli(dir, 'build', '--list'), /Option unavailable/)
  assert.deepEqual(await fs.readdir(dir), [])
})

test('all templates scaffold, validate and exclude local build products', async (t) => {
  const dir = await scratch(t)
  for (const name of templates.keys()) {
    await cli(dir, 'new', name, '-t', name, '--yes')
    const project = path.join(dir, name)
    assert.match((await cli(project, 'check')).stdout, /Checked/)
    const files = await fs.readdir(project)
    assert.ok(files.includes('App.vue') && files.includes('package.json') && !files.includes('dist'))
  }
  await assert.rejects(() => cli(dir, 'new', 'counter', '-y'), /already exists/)
  await assert.rejects(() => cli(dir, 'new', '../bad', '-y'), /project name/)
  await assert.rejects(() => cli(dir, 'new', 'x', '-t', 'constructor'), /template/)
})

test('PC Kit · one menu, three interfaces and no files with private credentials', async (t) => {
  const dir = await scratch(t)
  await cli(dir, 'new', 'portable', '-t', 'pc-kit', '-y')
  await assert.rejects(cli(dir, 'new', 'bad', '-t', 'pc-kit', '--network', 'usb'), /Connected template/)
  const project = path.join(dir, 'portable')
  const files = await fs.readdir(project, { recursive: true })
  assert.ok(
    !files.some((s) =>
      ['wifi.cfg', '.env', '.vuefi', 'dist', 'node_modules'].includes(path.basename(s).toLowerCase())
    )
  )
  assert.ok(files.includes('.env.example'))
  const pkg = JSON.parse(await fs.readFile(path.join(project, 'package.json'), 'utf8'))
  assert.equal(pkg.scripts.wifi, 'vuefi wifi')
  const targets = (await fs.readdir(path.join(project, 'apps'))).sort()
  const source = await fs.readFile(path.join(project, 'App.vue'), 'utf8')
  assert.deepEqual(
    [...source.matchAll(/uefi\.launch\('\/EFI\/([\w-]+)\.efi'\)/g)].map((m) => m[1]).sort(),
    targets
  )
  assert.equal(targets.length, 15)
  for (const [w, h] of [
    [800, 600],
    [1280, 800]
  ]) {
    const ui = await preview(project, w, h)
    for (const [index, note] of [/Simple Network/, /profile in your private ISO/, /RNDIS/].entries()) {
      ui.tap('mode' + index)
      assert.match(ui.id('note').text, note)
      assert.ok(ui.nodes().every((n) => n.x >= 0 && n.y >= 0 && n.x + n.w <= w && n.y + n.h <= h))
      assert.equal(ui.fault(), '')
    }
  }
})

test('new → build from a clean directory, with no terminal escape sequences', async (t) => {
  const dir = await scratch(t)
  await cli(dir, 'new', '--yes')
  const project = path.join(dir, 'my-first-app')
  const source = await fs.readFile(path.join(project, 'App.vue'), 'utf8')
  assert.equal(source, await fs.readFile(path.join(root, 'examples/minimal/App.vue'), 'utf8'))
  assert.doesNotMatch(source, /<style/)
  const iso = path.join(project, 'dist/my-first-app.iso')
  await cli(project, 'build', '--no-iso')
  await assert.rejects(fs.stat(iso), { code: 'ENOENT' })
  const result = await cli(project, 'build')
  assert.match(result.stdout, /BOOTX64\.EFI/)
  assert.match(result.stdout, /my-first-app\.iso/)
  assert.doesNotMatch(result.stdout, /\x1b/)
  const efi = await fs.readFile(path.join(project, 'dist/EFI/BOOT/BOOTX64.EFI'))
  inspectEFI(efi)
  const image = await fs.readFile(iso)
  assert.ok(image.includes(efi))
  await fs.writeFile(path.join(project, 'App.vue'), '<template><p>Change</p></template>')
  await cli(project, 'build', '--no-iso')
  assert.ok((await fs.readFile(iso)).equals(image))
})

test('build isolates development EFI files, companions and ISOs from production', async (t) => {
  const source = '<script setup>const n=ref(0)</script><template><p>{{ 4 / n }}</p></template>'
  const project = await scratch(t, source)
  await fs.writeFile(path.join(project, 'package.json'), '{"name":"orbit"}')
  const child = path.join(project, 'apps', 'Moon')
  await fs.mkdir(child, { recursive: true })
  await fs.writeFile(path.join(child, 'App.vue'), source)
  const read = (file) => fs.readFile(path.join(project, 'dist', file))
  const diagnostic = Buffer.from('VueFI  /  ', 'utf16le')
  const panel = Buffer.from('Division by zero', 'utf16le')
  const production = await cli(project, 'build')
  assert.match(production.stdout, /Production/)
  const iso = await read('orbit.iso')
  const dev = await cli(project, 'build', '--dev', '--public')
  assert.match(dev.stdout, /Development/)
  const debugISO = await read('dev/orbit.iso')
  assert.ok((await read('orbit.iso')).equals(iso))
  for (const file of ['EFI/BOOT/BOOTX64.EFI', 'EFI/Moon.efi']) {
    const app = await read(file)
    const debug = await read('dev/' + file)
    inspectEFI(app)
    inspectEFI(debug)
    assert.ok(iso.includes(app) && debugISO.includes(debug))
    for (const text of [panel, diagnostic]) {
      assert.ok(!app.includes(text) && !iso.includes(text))
      assert.ok(debug.includes(text))
    }
  }
  assert.equal((await preview(project)).fault(), 'Division by zero')
})

test(
  'run boots development files from the same isolated folder',
  { skip: process.platform === 'win32' },
  async (t) => {
    const project = await scratch(t, '<template><p>Orbit</p></template>')
    const qemu = path.join(project, 'qemu')
    await fs.writeFile(qemu, '#!/bin/sh\nprintf "%s\\n" "$@"\n', { mode: 0o700 })
    const { stdout } = await exec(
      process.execPath,
      [path.join(root, 'bin/vuefi.js'), 'run', '--media', 'folder'],
      {
        cwd: project,
        env: { ...process.env, CI: 'true', VUEFI_QEMU: qemu, VUEFI_OVMF: qemu, VUEFI_VARS: qemu }
      }
    )
    assert.ok(stdout.includes('file=fat:ro:' + path.join(project, 'dist/dev') + ',readonly=on'))
    const app = await fs.readFile(path.join(project, 'dist/dev/EFI/BOOT/BOOTX64.EFI'))
    assert.ok(app.includes(Buffer.from('VueFI  /  ', 'utf16le')))
    await assert.rejects(fs.stat(path.join(project, 'dist/EFI')), { code: 'ENOENT' })
  }
)

test('media creates a portable VFM with no project or overwrite', async (t) => {
  const dir = await scratch(t)
  await fs.copyFile(path.join(root, 'examples/cinema/switch.wav'), path.join(dir, 'one.wav'))
  const result = await cli(dir, 'media', 'one.wav')
  assert.match(result.stdout, /one\.vfm/)
  assert.match(result.stdout, /VFM1 . [0-9.]+ s . 48 kHz stereo . [0-9.]+ KiB/)
  const before = await fs.readFile(path.join(dir, 'one.vfm'))
  assert.equal(before.toString('ascii', 0, 4), 'VFM1')
  assert.equal(before.readUInt32LE(20), 0)
  assert.ok(before.readUInt32LE(24) > 0)
  await assert.rejects(cli(dir, 'media', 'one.wav'), /already exists/)
  assert.ok((await fs.readFile(path.join(dir, 'one.vfm'))).equals(before))
  await assert.rejects(cli(dir, 'media'), /Choose a local file/)
  await assert.rejects(cli(dir, 'media', 'one.wav', '--fps', '30'), /video source/)
  await makePhrases(dir)
  const details = await cli(dir, 'media', 'motion.mov', '--quality', 'compact', '--fps', '20')
  assert.match(details.stdout, /VFM2 . 2\.00 s . 192 × 108 . 20 fps/)
  await fs.copyFile(path.join(dir, 'motion.mov'), path.join(dir, 'legacy.mov'))
  await cli(dir, 'media', 'legacy.mov', '--vfm1', '--quality', 'compact', '--fps', '20')
  const legacy = await fs.readFile(path.join(dir, 'legacy.vfm'))
  assert.equal(legacy.toString('ascii', 0, 4), 'VFM1')
  const compact = await fs.readFile(path.join(dir, 'motion.vfm'))
  assert.ok(compact.length < legacy.length)
  assert.ok(compact.readUInt32LE(8) <= 320 && compact.readUInt32LE(12) <= 180)
  assert.equal(compact.readUInt32LE(16), 20)
  await fs.copyFile(path.join(dir, 'motion.mov'), path.join(dir, 'small.mov'))
  await assert.rejects(cli(dir, 'media', 'small.mov', '--compression', 'jpeg', '--vfm1'), /VFM3/)
  await assert.rejects(cli(dir, 'media', 'one.wav', '--compression', 'jpeg'), /video source/)
  const jpeg = await cli(dir, 'media', 'small.mov', '--compression', 'jpeg', '--fps', '20')
  assert.match(jpeg.stdout, /VFM3 . 2\.00 s . 192 × 108 . 20 fps/)
  assert.equal((await fs.readFile(path.join(dir, 'small.vfm'))).toString('ascii', 0, 4), 'VFM3')
  await assert.rejects(cli(dir, 'build', '--compression', 'jpeg'), /Option unavailable/)
  await assert.rejects(cli(dir, 'build', '--quality', 'hd'), /Option unavailable/)
  await assert.rejects(cli(dir, 'build', '--vfm1'), /Option unavailable/)
  await assert.rejects(cli(dir, 'doctor', '--media-storage', 'auto'), /Option unavailable/)
})

test('new · choose a physical interface, preserve the starter and keep credentials out of scaffolds', async (t) => {
  const dir = await scratch(t)
  const run = (name, template, network) =>
    cli(dir, 'new', name, ...(template ? ['-t', template] : []), '--network', network, '--yes')
  for (const [name, template, adapter] of [
    ['screen', 'streaming', 'wifi'],
    ['forecast', 'weather', 'usb'],
    ['wired', 'http-client', 'ethernet'],
    ['radio', null, 'wifi'],
    ['tether', null, 'usb'],
    ['cable', null, 'ethernet']
  ]) {
    const { stdout } = await run(name, template, adapter)
    const destination = path.join(dir, name)
    const read = (file) => fs.readFile(path.join(destination, file), 'utf8')
    const source = template ?? { wifi: 'wifi', usb: 'usb-network', ethernet: 'network' }[adapter]
    assert.equal(
      await read('App.vue'),
      await fs.readFile(path.join(root, 'examples', source, 'App.vue'), 'utf8')
    )
    const { network } = JSON.parse(await read('vuefi.config.json'))
    assert.equal(network.preferredInterface, adapter)
    const paths = await fs.readdir(destination)
    assert.ok(!paths.includes('.env') && !paths.includes('WIFI.CFG') && !paths.includes('.vuefi'))
    if (adapter === 'wifi') {
      assert.equal(JSON.parse(await read('package.json')).scripts.wifi, 'vuefi wifi')
      assert.equal(network.wifi.ssid, '${WIFI_SSID}')
      assert.equal(network.wifi.password, '${WIFI_PASSWORD}')
      assert.equal(network.autoReconnect, false)
      assert.equal(network.autoConnect === false, source === 'wifi')
      assert.match(stdout, /plain text/i)
      const guide = await read('README.md')
      assert.match(guide, /vuefi wifi/)
      assert.ok(guide.includes('private/' + name + '.iso'))
      assert.match(guide, /vuefi build --public/)
      assert.doesNotMatch(guide, /WIFI\.CFG/)
      assert.match(await read('.env.example'), /WIFI_PASSWORD=\s*$/)
      assert.match(await read('.gitignore'), /WIFI\.CFG/)
    } else {
      assert.ok(!network.wifi && !paths.includes('.env.example'))
      assert.match(stdout, /--network nat/)
    }
    assert.match((await cli(destination, 'check')).stdout, /Checked/)
  }
  for (const [template, network, reason] of [
    ['counter', 'wifi', /Connected template/],
    ['wifi', 'usb', /requires --network wifi/],
    ['usb-network', 'ethernet', /requires --network usb/],
    ['weather', 'nat', /wifi, usb or ethernet/]
  ])
    await assert.rejects(run('bad', template, network), reason)
  await assert.rejects(fs.stat(path.join(dir, 'bad')), { code: 'ENOENT' })
})
