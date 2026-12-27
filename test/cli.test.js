import test from 'node:test'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import fs from 'node:fs/promises'
import path from 'node:path'
import { root, scratch } from './support.js'
import { inspectEFI } from '../src/build.js'
import { audioDevices } from '../src/qemu.js'
import { templates } from '../src/scaffold.js'
import { makePhrases } from './phrases.js'

const exec = promisify(execFile)
const cli = (cwd, ...args) =>
  exec(process.execPath, [path.join(root, 'bin/vuefi.js'), ...args], {
    cwd,
    env: { ...process.env, CI: 'true' }
  })

test('help, version, diagnostics and invalid options work without a project', async (t) => {
  const dir = await scratch(t)
  const { stdout } = await cli(dir, 'help')
  for (const command of [
    'new',
    'dev',
    'run',
    'build',
    'check',
    'doctor',
    'devices',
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

test('new → build from a clean directory, with no terminal escape sequences', async (t) => {
  const dir = await scratch(t)
  await cli(dir, 'new', '--yes')
  const project = path.join(dir, 'my-first-app')
  const source = await fs.readFile(path.join(project, 'App.vue'), 'utf8')
  assert.equal(source, await fs.readFile(path.join(root, 'examples/minimal/App.vue'), 'utf8'))
  assert.doesNotMatch(source, /<style/)
  const iso = path.join(project, 'dist/vuefi.iso')
  await cli(project, 'build', '--no-iso')
  await assert.rejects(fs.stat(iso), { code: 'ENOENT' })
  const result = await cli(project, 'build')
  assert.match(result.stdout, /BOOTX64\.EFI/)
  assert.match(result.stdout, /vuefi\.iso/)
  assert.doesNotMatch(result.stdout, /\x1b/)
  const efi = await fs.readFile(path.join(project, 'dist/EFI/BOOT/BOOTX64.EFI'))
  inspectEFI(efi)
  const image = await fs.readFile(iso)
  assert.ok(image.includes(efi))
  await fs.writeFile(path.join(project, 'App.vue'), '<template><p>Change</p></template>')
  await cli(project, 'build', '--no-iso')
  assert.ok((await fs.readFile(iso)).equals(image))
})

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
