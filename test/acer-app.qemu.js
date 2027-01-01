// Real ExitBootServices, Intel and access point model; a QEMU user network
// exists only behind that simulated AP. Endpoints run on loopback.
import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import fs from 'node:fs/promises'
import path from 'node:path'
import https from 'node:https'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { setTimeout as delay } from 'node:timers/promises'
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
test('PH317-52 · production and development Wi-Fi, HTTPS, PNG, keyboard, mouse and wheel', async (t) => {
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
        // Keep the transfer pending until QMP samples the screen.
        const pending = path.join(dir, 'sprite-pending')
        await fs.writeFile(pending, 'received')
        for (let i = 0; i < 100 && existsSync(pending); i++) await delay(50)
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
  await fs.writeFile(path.join(dir, '.env'), 'WIFI_SSID=Aurora\nWIFI_PASSWORD=test-token!\n')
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
  const atlas = await stationAtlas()
  const media = path.join(dir, 'test-drive.iso')
  async function application(dev) {
    await fs.writeFile(
      path.join(dir, 'vuefi.config.json'),
      JSON.stringify({ networkSpinner: dev ? 'visible' : 'blocking', network: { ca: 'trust.pem' } })
    )
    await setupWifi(dir, { driver: 'acer9560' })
    const result = await build(dir, { dev })
    assert.ok(result.acerApp && result.privateIso)
    const files = efiFiles(await fs.readFile(result.iso))
    const profile = files.get('WIFI.CFG')
    assert.ok(profile.includes('password=test-token!'))
    const app = files.get('BOOT').get('BOOTX64.EFI')
    assert.ok(app.equals(result.data) && !app.includes('test-token!'))
    assert.ok(app.includes(Buffer.from('Connecting to Wi-Fi', 'utf16le')), 'Wi-Fi startup label')
    const driver = files.get('VNET9560.EFI')
    for (const text of ['Diagnostic de la souris USB', 'Station Wi-Fi', 'Station indisponible'])
      assert.equal(driver.includes(Buffer.from(text, 'utf16le')), dev, text)
    // On an unsupported board, boot the original image with no test driver.
    await boot('usb', dev ? 'reject' : 'app-offline', result.iso)
    // For the remaining tests replace only the station dependency, keeping
    // both halves of the application in the same build mode.
    files.delete('BOOT')
    files.set(
      'VNET9560.EFI',
      await buildStation(toolchain(), atlas, { fixture: true, application: true, dev })
    )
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
    return { profile, prepare }
  }
  const production = await application(false)
  await production.prepare()
  await boot('cdrom', 'app-offline', media)
  await production.prepare(Buffer.from(production.profile.toString().replace('Aurora', 'Lantern')))
  await boot('usb', 'app-prod-mismatch', media, 'SF')
  await production.prepare(production.profile)
  await boot('usb', 'app-prod-blocked', media, 'B')
  await boot('usb', 'app-prod', media, 'SAJI')
  assert.deepEqual(calls.splice(0), [
    ['main', 'GET', '/25', ''],
    ['main', 'GET', '/sprite.png', '']
  ])
  const { profile, prepare } = await application(true)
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
