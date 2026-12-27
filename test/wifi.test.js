import fs from 'node:fs/promises'
import path from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { build } from '../src/build.js'
import { compile } from '../src/compiler/index.js'
import { prepareWifi } from '../src/wifi.js'
import { example, scratch, preview, root } from './support.js'

test('Wi-Fi · one private sidecar, no secret in compiled code, previews, logs or boot media', async (t) => {
  const dir = await scratch(t)
  for (const name of ['App.vue', 'vuefi.config.json'])
    await fs.copyFile(path.join(example('wifi'), name), path.join(dir, name))
  const ssid = 'Lab ' + randomUUID().slice(-8)
  const key = randomUUID() + ' $# ='
  const { body } = compile(dir)
  for (const value of [ssid, key, 'WIFI_PASSWORD', 'WIFI_SSID']) assert.ok(!body.includes(value))
  await fs.writeFile(path.join(dir, '.env'), `WIFI_SSID="${ssid}"\nWIFI_PASSWORD='${key}'\n`, { mode: 0o600 })
  const run = promisify(execFile)
  const cli = () =>
    run(process.execPath, [path.join(root, 'bin', 'vuefi.js'), 'network', '--prepare'], { cwd: dir })
  const { stdout, stderr } = await cli()
  for (const secret of [key, ssid]) assert.ok(!(stdout + stderr).includes(secret))
  const sidecar = path.join(dir, '.vuefi', 'WIFI.CFG')
  const profile = await fs.readFile(sidecar, 'utf8')
  assert.equal(profile, `VUEFI-WIFI-1\nsecurity=wpa2\nhidden=0\nssid=${ssid}\npassword=${key}\n`)
  if (process.platform !== 'win32') assert.equal((await fs.stat(sidecar)).mode & 0o077, 0)
  const efi = await build(dir)
  const wasm = await build(dir, { preview: true })
  for (const bytes of [efi.data, wasm.data, await fs.readFile(efi.iso)])
    for (const secret of [ssid, key]) {
      for (const encoding of ['utf8', 'utf16le'])
        assert.equal(bytes.includes(Buffer.from(secret, encoding)), false)
    }
  assert.ok(!efi.files.some((f) => f.endsWith('.env') || f.endsWith('.CFG')))
  assert.deepEqual(await fs.readdir(path.join(dir, 'dist', 'EFI')), ['BOOT'])
  await fs.writeFile(sidecar, 'unrelated')
  await assert.rejects(prepareWifi(dir), /unrelated/)
  assert.equal(await fs.readFile(sidecar, 'utf8'), 'unrelated')
})
test('Wi-Fi · profile validation and conversion errors mask values', async (t) => {
  const secret = randomUUID()
  const dir = await scratch(t, '<template><p>Hello</p></template>')
  const config = (wifi) =>
    fs.writeFile(path.join(dir, 'vuefi.config.json'), JSON.stringify({ network: { wifi } }))
  const masked = (e) => !e.message.includes(secret)
  await config({ ssid: 'abc', password: secret })
  assert.throws(() => compile(dir), masked)
  await assert.rejects(prepareWifi(dir), masked)
  await config({ ssid: '${WIFI_SSID}', password: '${WIFI_PASSWORD}', security: 'wpa3', hidden: true })
  await fs.writeFile(path.join(dir, '.env'), `WIFI_SSID='too long ${secret}'\nWIFI_PASSWORD='short'\n`)
  await assert.rejects(prepareWifi(dir), masked)
  await fs.writeFile(path.join(dir, '.env'), `WIFI_SSID='Été'\nWIFI_PASSWORD='${secret}'\n`)
  assert.ok(
    (await fs.readFile(await prepareWifi(dir), 'utf8')).includes('security=wpa3\nhidden=1\nssid=Été\n')
  )
  await config({ ssid: 'Library', security: 'open' })
  assert.ok((await fs.readFile(await prepareWifi(dir), 'utf8')).endsWith('password=\n'))
  await config({ ssid: 'Library', security: 'open', password: secret })
  assert.throws(() => compile(dir), masked)
})
test('Wi-Fi · preview distinguishes its browser transport from firmware Wi-Fi', async () => {
  const ui = await preview(example('wifi'), 800, 600)
  assert.match(ui.id('diagnostic').text, /EFI/)
  assert.ok(ui.id('join').disabled)
  ui.tap('scan')
  assert.match(ui.id('diagnostic').text, /EFI/)
  assert.equal(ui.fault(), '')
})
