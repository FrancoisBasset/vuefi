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
  await assert.rejects(() => cli(dir, 'dev', '--port', '70000'), /65535/)
  await assert.rejects(() => cli(dir, 'buid'), /Unknown command/)
})

test('all templates scaffold, validate and exclude local build products', async (t) => {
  const dir = await scratch(t)
  const version = (await cli(dir, '--version')).stdout.trim()
  for (const name of templates.keys()) {
    await cli(dir, 'new', name, '-t', name, '--yes')
    const project = path.join(dir, name)
    const manifest = JSON.parse(await fs.readFile(path.join(project, 'package.json'), 'utf8'))
    assert.deepEqual(manifest.devDependencies, {
      vuefi: `https://github.com/FrancoisBasset/vuefi/releases/download/v${version}/vuefi-${version}.tgz`
    })
    assert.equal(manifest.private, true)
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
  const result = await cli(project, 'build')
  assert.match(result.stdout, /BOOTX64\.EFI/)
  assert.doesNotMatch(result.stdout, /\x1b/)
  inspectEFI(await fs.readFile(path.join(project, 'dist/EFI/BOOT/BOOTX64.EFI')))
})
