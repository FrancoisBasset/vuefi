// OVMF boots with its i8042 controller enabled and no external network.
// The radio is simulated. A separate I/O test uses a disconnected QEMU device.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { build, buildAcerStation, inspectEFI, toolchain } from '../src/build.js'
import { createISO } from '../src/media/iso.js'
import { efiFiles } from './iso.js'
import { stationAtlas } from '../src/intel9560.js'
import { firmware as findOVMF, executable } from '../src/qemu.js'
import { buildStation } from '../drivers/iwm9560/build.mjs'
import { firmware } from './iwm/native.js'
import { buildLauncher } from './firmware-fixture.js'
import { root, scratch } from './support.js'

const exec = promisify(execFile)

test('PH317-52 · real OVMF handoff, keyboard, simulated Intel/AP, network and shutdown', async (t) => {
  const dir = await scratch(t)
  const rom = findOVMF()
  assert.ok(rom, 'Install OVMF or set VUEFI_OVMF and VUEFI_VARS')
  const env = { ...process.env, VUEFI_OVMF: rom.code, VUEFI_VARS: rom.vars || '', VUEFI_QEMU: executable }
  async function boot(medium, mode, image, markers = '') {
    await t.test(medium + ' · ' + mode, async () => {
      const { stdout } = await exec(
        process.env.VUEFI_PYTHON || 'python3',
        [path.join(root, 'test/iwm/station-vm.py'), medium, mode, image],
        { env, cwd: dir, timeout: 95000 }
      )
      assert.equal(stdout.trim(), [medium, mode, 'ok', markers].join(' ').trim())
    })
  }
  const driver = path.join(root, 'drivers/iwm9560')
  await buildLauncher(dir, path.join(root, 'test/iwm/station-ports.c'), {
    includeDirs: ['acer', 'port', 'intel/iwl', 'intel/wlan'].map((name) => path.join(driver, name)),
    extraSources: [path.join(driver, 'acer/io.c')]
  })
  await boot('folder', 'ports', path.join(dir, 'disk'), 'PCI')
  const prod = await buildAcerStation(dir)
  for (const medium of ['cdrom', 'usb']) await boot(medium, 'reject', prod.iso)
  const model = await buildStation(toolchain(), await stationAtlas(), { fixture: true })
  assert.ok(inspectEFI(model).entry && model.includes(Buffer.from('Test TCG', 'utf16le')))
  const blob = await fs.readFile(firmware)
  const iso = path.join(dir, 'controller.iso')
  await fs.writeFile(iso, createISO(model, [{ name: 'IWM9.UC', data: blob }]))
  await boot('cdrom', 'cancel', iso)
  await boot('usb', 'blocked', iso, 'B')
  await boot('cdrom', 'vtd', iso, 'D')
  await boot('cdrom', 'active', iso, 'SL')
  await boot('usb', 'badcal', iso, 'SF')
  await boot('usb', 'nomaster', iso, 'SF')
  await boot('cdrom', 'retry', iso, 'SLPAFSLPAJI')
  await boot('cdrom', 'manual', iso, 'SLPAJISLPAJI')
  await boot('usb', 'typed', iso, 'SAJI')
  // Load both versions through VueFI's regular LoadImage / StartImage path.
  const vue = path.join(dir, 'launcher')
  const cli = (cwd, ...args) => exec(process.execPath, [path.join(root, 'bin/vuefi.js'), ...args], { cwd })
  await cli(dir, 'new', 'launcher', '--network', 'acer9560', '-y')
  await fs.writeFile(path.join(vue, '.env'), 'WIFI_SSID=Aurora\nWIFI_PASSWORD=test-token!\n')
  await cli(vue, 'wifi')
  const launcher = await build(vue)
  assert.ok(launcher.privateIso)
  const profile = efiFiles(await fs.readFile(launcher.iso)).get('WIFI.CFG')
  assert.ok(profile.includes('password=test-token!'))
  await boot('usb', 'launcher', launcher.iso)
  const child = path.join(dir, 'child.iso')
  await fs.writeFile(
    child,
    createISO(launcher.data, [
      { name: 'IWM9.UC', data: blob },
      { name: 'ACER9560.EFI', data: model }
    ])
  )
  await boot('cdrom', 'child', child, 'SLPAJI')
  const media = path.join(dir, 'profile')
  await fs.mkdir(path.join(media, 'EFI/BOOT'), { recursive: true })
  await fs.writeFile(path.join(media, 'EFI/BOOT/BOOTX64.EFI'), model)
  await fs.writeFile(path.join(media, 'EFI/IWM9.UC'), blob)
  const config = path.join(media, 'EFI/WIFI.CFG')
  const valid = profile.toString('utf8')
  assert.match(valid, /security=wpa2/)
  await fs.writeFile(config, valid.replace('security=wpa2', 'security=wpa3'))
  await boot('folder', 'invalid', media)
  const optical = path.join(dir, 'profile.iso')
  await fs.writeFile(
    optical,
    createISO(model, [
      { name: 'IWM9.UC', data: blob },
      { name: 'WIFI.CFG', data: profile }
    ])
  )
  await boot('cdrom', 'profile', optical, 'SAJI')
})
