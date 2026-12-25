// Exercise the real npm tarball, including ancestor binary lookup after cd.
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { root } from './support.js'
import { inspectEFI } from '../src/build.js'

const exec = promisify(execFile)
const cwd = await fs.mkdtemp(path.join(os.tmpdir(), 'vuefi package '))
const npm = (dir, ...args) =>
  exec(process.execPath, [process.env.npm_execpath, ...args], {
    cwd: dir,
    timeout: 180000,
    env: { ...process.env, CI: 'true', npm_config_audit: 'false', npm_config_fund: 'false' }
  })
try {
  const { stdout } = await npm(root, 'pack', '--json', '--pack-destination', cwd)
  const [tarball] = JSON.parse(stdout)
  assert.ok(tarball.files.every((f) => !f.path.includes('dist/') && !f.path.includes('node_modules/')))
  await npm(cwd, 'install', './' + tarball.filename, '--ignore-scripts', '--prefer-offline')
  await npm(cwd, 'exec', '--offline', '--', 'vuefi', 'new', 'orbit', '-t', 'dashboard', '-y')
  const child = path.join(cwd, 'orbit')
  await npm(child, 'exec', '--offline', '--', 'vuefi', 'build')
  const { bytes } = inspectEFI(await fs.readFile(path.join(child, 'dist/EFI/BOOT/BOOTX64.EFI')))
  console.log(`✓ ${tarball.filename} installed and built a ${bytes}-byte dashboard`)
} finally {
  await fs.rm(cwd, { force: true, recursive: true })
}
