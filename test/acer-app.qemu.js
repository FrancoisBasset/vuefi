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
import { prepareWifi } from '../src/wifi.js'
import { firmware } from './iwm/native.js'

const exec = promisify(execFile)
test('PH317-52 · transfer a live IP link to a Vue app, HTTPS, PNG, F4 and reconnect', async (t) => {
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
        ca: 'trust.pem',
        wifi: { ssid: '${WIFI_SSID}', password: '${WIFI_PASSWORD}', security: 'wpa2' }
      }
    })
  )
  await fs.writeFile(path.join(dir, '.env'), 'WIFI_SSID=Aurora\nWIFI_PASSWORD=test-token!\n')
  await prepareWifi(dir)
  const prod = await build(dir, { acerApp: true })
  const env = { ...process.env, VUEFI_OVMF: rom.code, VUEFI_VARS: rom.vars || '', VUEFI_QEMU: executable }
  async function boot(medium, mode, image, markers = '') {
    const { stdout } = await exec(
      process.env.VUEFI_PYTHON || 'python3',
      [path.join(root, 'test/iwm/station-vm.py'), medium, mode, image],
      { cwd: dir, env, timeout: 115000 }
    )
    assert.equal(stdout.trim(), [medium, mode, 'ok', markers].join(' ').trim())
  }
  await boot('usb', 'reject', prod.iso)
  assert.ok(!(await fs.readFile(prod.iso)).includes('test-token!'))
  const media = path.join(dir, 'test-drive')
  const efi = path.join(media, 'EFI')
  await fs.mkdir(path.join(efi, 'BOOT'), { recursive: true })
  // Byte-identical parent with only its station dependency replaced.
  await fs.copyFile(prod.output, path.join(efi, 'BOOT/BOOTX64.EFI'))
  await fs.copyFile(firmware, path.join(efi, 'IWM9.UC'))
  await fs.copyFile(path.join(dir, '.vuefi/WIFI.CFG'), path.join(efi, 'WIFI.CFG'))
  await fs.writeFile(
    path.join(efi, 'VNET9560.EFI'),
    await buildStation(toolchain(), await stationAtlas(), { fixture: true, application: true })
  )
  await boot('folder', 'cancel', media)
  await boot('folder', 'blocked', media, 'B')
  assert.deepEqual(calls, [])
  try {
    await boot('folder', 'app', media, 'SAJISLPAJI')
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
