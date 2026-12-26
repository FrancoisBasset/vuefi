import test from 'node:test'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import fs from 'node:fs/promises'
import path from 'node:path'
import { root, scratch } from './support.js'
import { inspectEFI } from '../src/build.js'
import { templates } from '../src/scaffold.js'

const exec = promisify(execFile)
const cli = (cwd, ...args) =>
  exec(process.execPath, [path.join(root, 'bin/vuefi.js'), ...args], {
    cwd,
    env: { ...process.env, CI: 'true' }
  })

test('help, version, diagnostics and invalid options work without a project', async (t) => {
  const dir = await scratch(t)
  const { stdout } = await cli(dir, 'help')
  for (const command of ['new', 'dev', 'run', 'build', 'check', 'doctor', 'help'])
    assert.ok(stdout.includes('vuefi ' + command))
  assert.match((await cli(dir, '--version')).stdout, /^\d+\.\d+\.\d+/)
  assert.match((await cli(dir, 'doctor')).stdout, /OVMF/)
  await assert.rejects(() => cli(dir, 'build'), /App.vue/)
  await assert.rejects(() => cli(dir, 'check', 'missing-folder'), /Project directory not found/)
  await assert.rejects(() => cli(dir, 'build', '--port', '9999'), /Option unavailable/)
  await assert.rejects(() => cli(dir, 'build', '--media', 'usb'), /Option unavailable/)
  await assert.rejects(() => cli(dir, 'run', '--media', 'net'), /usb, cdrom or folder/)
  await assert.rejects(() => cli(dir, 'dev', '--no-iso'), /Option unavailable/)
  await assert.rejects(() => cli(dir, 'dev', '--port', '70000'), /65535/)
  await assert.rejects(() => cli(dir, 'buid'), /Unknown command/)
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
