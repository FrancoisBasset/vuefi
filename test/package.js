// Exercise the real npm tarball, including ancestor binary lookup after cd.
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import { execFile, spawn } from 'node:child_process'
import { once } from 'node:events'
import { createInterface } from 'node:readline'
import { promisify } from 'node:util'
import { root, simulate } from './support.js'
import { inspectEFI } from '../src/build.js'

const exec = promisify(execFile)
const cwd = await fs.mkdtemp(path.join(os.tmpdir(), 'vuefi package '))
const npm = (dir, ...args) =>
  exec(process.execPath, [process.env.npm_execpath, ...args], {
    cwd: dir,
    timeout: 180000,
    env: { ...process.env, CI: 'true', npm_config_audit: 'false', npm_config_fund: 'false' }
  })
// Run the installed CLI directly so shutdown targets the server, not a parent npm process.
async function checkDev(dir) {
  const cli = path.join(cwd, 'node_modules/vuefi/bin/vuefi.js')
  const dev = spawn(process.execPath, [cli, 'dev'], {
    cwd: dir,
    env: { ...process.env, CI: 'true' },
    stdio: ['ignore', 'pipe', 'pipe']
  })
  const exit = once(dev, 'exit')
  const timeout = setTimeout(() => dev.kill('SIGKILL'), 45000)
  let url,
    errors = ''
  dev.stderr.on('data', (chunk) => {
    errors += chunk
  })
  try {
    for await (const line of createInterface({ input: dev.stdout })) {
      url ??= line.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0]
      if (!url || !line.includes('Preview 1')) continue
      for (const resource of ['/', '/client.js', '/state.js', '/style.css']) {
        const response = await fetch(url + resource)
        assert.ok(response.ok, 'Missing preview resource ' + resource)
        await response.arrayBuffer()
      }
      const wasm = await (await fetch(url + '/app.wasm')).arrayBuffer()
      const ui = await simulate(wasm)
      ui.click('View devices →')
      assert.ok(ui.find('1280 px'))
      console.log('✓ Installed CLI served an interactive dashboard')
      return
    }
    throw new Error('The installed preview never became ready. ' + errors)
  } finally {
    dev.kill('SIGTERM')
    await exit
    clearTimeout(timeout)
  }
}

try {
  const { stdout } = await npm(root, 'pack', '--json', '--pack-destination', cwd)
  const [tarball] = JSON.parse(stdout)
  assert.ok(tarball.files.every((f) => !f.path.includes('dist/') && !f.path.includes('node_modules/')))
  await npm(cwd, 'install', './' + tarball.filename, '--ignore-scripts', '--prefer-offline')
  await npm(cwd, 'exec', '--offline', '--', 'vuefi', 'new', 'orbit', '-t', 'dashboard', '-y')
  const child = path.join(cwd, 'orbit')
  const project = JSON.parse(await fs.readFile(path.join(child, 'package.json'), 'utf8'))
  const source = new URL(project.devDependencies.vuefi)
  assert.equal(source.origin, 'https://github.com')
  assert.equal(
    source.pathname,
    `/FrancoisBasset/vuefi/releases/download/v${tarball.version}/${tarball.filename}`
  )
  await checkDev(child)
  await npm(child, 'exec', '--offline', '--', 'vuefi', 'build')
  const { bytes } = inspectEFI(await fs.readFile(path.join(child, 'dist/EFI/BOOT/BOOTX64.EFI')))
  console.log(`✓ ${tarball.filename} installed and built a ${bytes}-byte dashboard`)
} finally {
  await fs.rm(cwd, { force: true, recursive: true })
}
