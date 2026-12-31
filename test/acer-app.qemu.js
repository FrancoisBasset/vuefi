// Real ExitBootServices, Intel and access point model; a QEMU user network
// exists only behind that simulated AP. Endpoints run on loopback.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import https from 'node:https'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { PNG } from 'pngjs'
import { issue } from './https-fixture.js'
import { listen } from './net-fixture.js'
import { root, scratch } from './support.js'
import { build, toolchain } from '../src/build.js'
import { stationAtlas } from '../src/intel9560.js'
import { firmware as findOVMF, executable } from '../src/qemu.js'
import { buildStation } from '../drivers/iwm9560/build.mjs'
import { setupWifi } from '../src/wifi.js'
import { createISO } from '../src/media/iso.js'
import { efiFiles } from './iso.js'

const exec = promisify(execFile)
test('PH317-52 · automatic Wi-Fi, manual fallback, Vue app, HTTPS, PNG, F4 and reconnect', async (t) => {
  const dir = await scratch(t)
  const rom = findOVMF()
  assert.ok(rom, 'Install OVMF or set VUEFI_OVMF and VUEFI_VARS')
  const certs = await issue(t)
  const image = new PNG({ width: 64, height: 64 })
  image.data.fill(Buffer.from([0x12, 0xef, 0xb7, 0xff]))
  const png = PNG.sync.write(image)
  const calls = []
  async function endpoint(name) {
    const server = https.createServer(certs[name], async (req, res) => {
      const body = []
      for await (const chunk of req) body.push(chunk)
      calls.push([name, req.method, req.url, Buffer.concat(body).toString()])
      if (req.url === '/sprite.png') {
        return res.writeHead(200, { 'Content-Type': 'image/png' }).end(png)
      }
      if (req.url === '/hold') {
        // Leave the request outstanding. The app must report cancellation,
        // never resubmit a POST on the next network.
        await fs.writeFile(path.join(dir, 'pending'), 'received')
        return
      }
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ id: req.url.slice(1), image: api + '/sprite.png' }))
    })
    return (await listen(t, server)).replace('http:', 'https:')
  }
  const api = await endpoint('main')
  const source = (await fs.readFile(path.join(root, 'test/iwm/connected.vue'), 'utf8'))
    .replaceAll('https://fixture.invalid', api)
    .replace('https://wrong.invalid', await endpoint('wrong'))
    .replace('https://unknown.invalid', await endpoint('unknown'))
  await fs.writeFile(path.join(dir, 'App.vue'), source)
  await fs.writeFile(path.join(dir, 'trust.pem'), certs.ca)
  await fs.writeFile(
    path.join(dir, 'vuefi.config.json'),
    JSON.stringify({
      network: {
        ca: 'trust.pem'
      }
    })
  )
  await fs.writeFile(path.join(dir, '.env'), 'WIFI_SSID=Aurora\nWIFI_PASSWORD=test-token!\n')
  await setupWifi(dir, { driver: 'acer9560' })
  const prod = await build(dir)
  assert.ok(prod.acerApp)
  const env = { ...process.env, VUEFI_OVMF: rom.code, VUEFI_VARS: rom.vars || '', VUEFI_QEMU: executable }
  async function boot(medium, mode, image, markers = '') {
    t.diagnostic(medium + ' · ' + mode)
    const { stdout } = await exec(
      process.env.VUEFI_PYTHON || 'python3',
      [path.join(root, 'test/iwm/station-vm.py'), medium, mode, image],
      { cwd: dir, env, timeout: 115000 }
    )
    assert.equal(stdout.trim(), [medium, mode, 'ok', markers].join(' ').trim())
  }
  await boot('usb', 'reject', prod.iso)
  assert.ok(prod.privateIso)
  const files = efiFiles(await fs.readFile(prod.iso))
  assert.ok(files.get('WIFI.CFG').includes('password=test-token!'))
  const app = files.get('BOOT').get('BOOTX64.EFI')
  assert.ok(app.equals(prod.data) && !app.includes('test-token!'))
  // Replace only the station dependency. The parent, profile and firmware
  // come from the production ISO. Only the successful path gets a virtual
  // NIC. Type during radio startup, before the first socket can open.
  files.delete('BOOT')
  files.set(
    'VNET9560.EFI',
    await buildStation(toolchain(), await stationAtlas(), { fixture: true, application: true })
  )
  const media = path.join(dir, 'test-drive.iso')
  const profile = files.get('WIFI.CFG')
  async function prepare(data) {
    if (data) files.set('WIFI.CFG', data)
    else files.delete('WIFI.CFG')
    await fs.writeFile(
      media,
      createISO(
        app,
        Array.from(files, ([name, data]) => ({ name, data }))
      )
    )
  }
  await prepare()
  await boot('usb', 'cancel', media)
  await prepare(Buffer.from(profile.toString().replace('hidden=0', 'hidden=1')))
  await boot('cdrom', 'invalid', media)
  // Never downgrade to the open AP named Lantern for a WPA2 profile.
  await prepare(Buffer.from(profile.toString().replace('Aurora', 'Lantern')))
  await boot('usb', 'app-mismatch', media, 'SLP')
  await prepare(Buffer.from(profile.toString().replace('test-token!', 'test-tokenX')))
  await boot('cdrom', 'app-denied', media, 'SAFSLP')
  await prepare(profile)
  await boot('usb', 'app-rescan', media, 'SLP')
  await boot('usb', 'app-blocked', media, 'B')
  await boot('usb', 'app-direct', media, 'SAJI')
  assert.deepEqual(calls, [])
  try {
    await boot('usb', 'app', media, 'SAJISLPAJI')
  } finally {
    t.diagnostic(JSON.stringify(calls))
  }
  assert.deepEqual(calls, [
    ['main', 'GET', '/25', ''],
    ['main', 'GET', '/sprite.png', ''],
    ['main', 'POST', '/hold', 'once'],
    ['main', 'GET', '/42', '']
  ])
})
