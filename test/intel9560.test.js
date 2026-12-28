import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { createHash } from 'node:crypto'
import { build, inspectEFI } from '../src/build.js'
import { compile } from '../src/compiler/index.js'
import { root, scratch, example } from './support.js'

import { native, testDriver, verifySources } from './iwm/native.js'

const exec = promisify(execFile)
test('Intel 9560 · firmware, PCI, DMA, 802.11, WPA2, SNP and cleanup', { skip: !native }, async (t) => {
  const scenarios = [
    'open protected keyfail noauth linkloss rescan stale regchange policy restricted',
    'wrong revision subsystem class claimed missing partial damaged trailing',
    'highdma shortdma bar memory asleep loop msi switch clock alive nvm invalid',
    'switch-settles switch-flicker switch-restart switch-runtime switch-idle',
    'switch-float switch-asleep switch-zero switch-alive switch-nvm',
    'switch-acer switch-sleep5a switch-idle-bus switch-reclose',
    'switch-callback switch-callback-masked',
    'owner-start owner-probe owner-start-hw owner-reset owner-fw owner-stop',
    'protected-hpm bad-rfid dma-stuck no-access',
    'ant-mask ant-default ant-no-rx ant-no-tx',
    'wake wake-failure wake-stuck pme wake-msi',
    'channel reject timeout hidden nostop unmap mac profile exit killed ioerror'
  ]
    .join(' ')
    .split(' ')
  await testDriver(t, scenarios)
})

test('Intel 9560 · selection is explicit and scoped to supported station modes', async (t) => {
  const dir = await scratch(
    t,
    '<script setup>const n=useNetwork()</script><template><p>{{n.status}}</p></template>'
  )
  const config = (network) => fs.writeFile(path.join(dir, 'vuefi.config.json'), JSON.stringify({ network }))
  const wifi = { preferredInterface: 'wifi' }
  await config(wifi)
  assert.equal(compile(dir).intel9560, false)
  const intel = { ...wifi, driver: 'intel9560' }
  await config(intel)
  assert.equal(compile(dir).intel9560, true)
  for (const options of [
    { driver: 'intel' },
    { enabled: false },
    { preferredInterface: 'usb' },
    { preferredInterface: 'ethernet' },
    { wifi: { security: 'wpa3' } },
    { wifi: { hidden: true } }
  ]) {
    await config({ ...intel, ...options })
    assert.throws(() => compile(dir), /intel9560/)
  }
  assert.equal(compile(example('wifi')).intel9560, false)
})

test('Intel 9560 · new and build include an independent boot driver, firmware and rebuildable source', async (t) => {
  const dir = await scratch(t)
  const cli = (...args) =>
    exec(
      process.execPath,
      [path.join(root, 'bin', 'vuefi.js'), 'new', ...args, '--network', 'intel9560', '-y'],
      { cwd: dir }
    )
  await assert.rejects(
    cli('wrong', '-t', 'usb-network'),
    (e) => e.code === 1 && /requires --network usb/.test(e.stdout + e.stderr)
  )
  const kit = await cli('portable', '-t', 'pc-kit')
  assert.match(kit.stdout, /F2.*Intel 9560/)
  const apps = path.join(dir, 'portable', 'apps')
  const enabled = []
  for (const name of await fs.readdir(apps)) {
    if (compile(path.join(apps, name)).intel9560) enabled.push(name)
  }
  assert.deepEqual(enabled.sort(), ['wifi', 'wifi-http', 'wifi-radio', 'wifi-video'])
  const rootConfig = JSON.parse(await fs.readFile(path.join(dir, 'portable', 'vuefi.config.json')))
  assert.equal(rootConfig.network.driver, 'intel9560')
  await cli('movie', '-t', 'streaming')
  assert.equal(compile(path.join(dir, 'movie')).intel9560, true)
  const { stdout } = await cli('station')
  assert.match(stdout, /9560/)
  const app = path.join(dir, 'station')
  const config = JSON.parse(await fs.readFile(path.join(app, 'vuefi.config.json'), 'utf8'))
  assert.equal(config.network.preferredInterface, 'wifi')
  assert.equal(config.network.driver, 'intel9560')
  assert.equal(config.network.autoConnect, false)
  const secret = 'not-shared-with-the-driver'
  await fs.writeFile(path.join(app, '.env'), 'WIFI_SSID=Local\nWIFI_PASSWORD=' + secret + '\n')
  const result = await build(app)
  const image = await fs.readFile(result.iso)
  assert.equal(image.includes(secret), false)
  const extras = Object.fromEntries(
    await Promise.all(result.assets.map(async (file) => [path.basename(file), await fs.readFile(file)]))
  )
  assert.deepEqual(
    Object.keys(extras).sort(),
    ['INTEL.TXT', 'IWM9.UC', 'IWM9560.EFI', 'IWMINFO.TXT', 'IWMSRC.TGZ'].sort()
  )
  for (const [name, data] of Object.entries(extras)) assert.ok(image.includes(data), name)
  assert.ok(inspectEFI(extras['IWM9560.EFI'], 11).entry)
  assert.throws(() => inspectEFI(extras['IWM9560.EFI']), /Application/)
  assert.equal(
    createHash('sha256').update(extras['IWM9.UC']).digest('hex'),
    '9a0c5d938646942f9798e6212579c25771e4bb44301cd409b82abe361ca2c3e0'
  )
  assert.match(extras['INTEL.TXT'].toString(), /Intel/)
  assert.match(extras['IWMINFO.TXT'].toString(), /GNU GENERAL PUBLIC LICENSE/)
  await verifySources(extras['IWMSRC.TGZ'])
})
