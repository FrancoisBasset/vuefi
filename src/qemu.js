import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'

export const executable = process.env.VUEFI_QEMU || 'qemu-system-x86_64'

export function firmware() {
  const { VUEFI_OVMF, VUEFI_VARS } = process.env
  const files = VUEFI_OVMF
    ? [VUEFI_OVMF]
    : [
        '/usr/share/OVMF/x64/OVMF.4m.fd',
        '/usr/share/edk2/x64/OVMF.4m.fd',
        '/usr/share/ovmf/OVMF.fd',
        '/usr/share/OVMF/OVMF.fd',
        '/usr/share/OVMF/OVMF_CODE_4M.fd',
        '/usr/share/OVMF/OVMF_CODE.fd',
        '/usr/share/edk2/ovmf/OVMF_CODE.fd',
        '/usr/share/edk2/x64/OVMF_CODE.fd'
      ]
  for (const file of files) {
    if (!fs.existsSync(file)) continue
    const code = path.resolve(file)
    const vars = VUEFI_VARS ?? code.replace('OVMF_CODE', 'OVMF_VARS')
    if (vars === code) return { code }
    if (fs.existsSync(vars)) return { code, vars: path.resolve(vars) }
  }
  return null
}

export function qemuReady() {
  return spawnSync(executable, ['--version'], { timeout: 5000, windowsHide: true }).status === 0
}

const escapeOption = (file) => file.replaceAll(',', ',,')
function bootDrive(source, media) {
  const file = escapeOption(path.resolve(source))
  if (media === 'folder') return ['-drive', `format=raw,file=fat:ro:${file},readonly=on,if=virtio`]
  if (media === 'cdrom') return ['-drive', `format=raw,file=${file},media=cdrom,readonly=on,if=ide`]
  if (media === 'usb')
    return [
      '-drive',
      `format=raw,file=${file},media=disk,readonly=on,if=none,id=stick`,
      '-device',
      'usb-storage,drive=stick,removable=on,bootindex=1'
    ]
  throw new Error('Choose a boot medium with --media usb, cdrom or folder.')
}

export function networkDevices(network = 'none', nic = 'virtio') {
  if (network === 'none') return ['-net', 'none']
  if (network !== 'nat') throw new Error('Choose --network nat or none.')
  const devices = []
  if (nic !== 'usb')
    devices.push('-netdev', 'user,id=vuefi', '-device', 'virtio-net-pci,netdev=vuefi,romfile=')
  if (nic === 'usb' || nic === 'both')
    devices.push('-netdev', 'user,id=link', '-device', 'usb-net,netdev=link,id=tether')
  return [...devices, '-device', 'virtio-rng-pci']
}
export function machine(source, extra = [], media = 'folder', network = 'none', nic = 'virtio') {
  const rom = firmware()
  if (!rom) throw new Error('Install OVMF or set VUEFI_OVMF to OVMF.fd. See docs/uefi.md.')
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'vuefi-vm-'))
  const cleanup = () => fs.rmSync(temp, { recursive: true, force: true })
  try {
    let bios = ['-bios', rom.code]
    if (rom.vars) {
      const writable = path.join(temp, 'vars.fd')
      fs.copyFileSync(rom.vars, writable)
      fs.chmodSync(writable, 0o600)
      bios = [
        '-drive',
        `if=pflash,format=raw,unit=0,readonly=on,file=${escapeOption(rom.code)}`,
        '-drive',
        `if=pflash,format=raw,unit=1,file=${escapeOption(writable)}`
      ]
    }
    const args = [
      '-machine',
      'q35,i8042=off',
      '-m',
      '256M',
      '-accel',
      'tcg',
      ...bios,
      '-device',
      'qemu-xhci',
      '-device',
      'usb-kbd',
      '-device',
      'usb-tablet',
      ...bootDrive(source, media),
      ...networkDevices(network, nic),
      '-serial',
      'none',
      '-no-reboot',
      ...extra
    ]
    return { args, cleanup, temp }
  } catch (error) {
    cleanup()
    throw error
  }
}

export function audioDevices(audio, controller = 'auto') {
  if (controller === 'auto') controller = audio ? 'ac97' : 'none'
  if (controller === 'none') return []
  if (controller === 'hda') return ['intel-hda', 'hda-output']
  if (controller === 'ac97') return ['AC97']
  throw new Error('Choose --audio auto, ac97, hda or none.')
}
export async function run(
  source,
  media = 'folder',
  audio = false,
  controller = 'auto',
  network = 'none',
  nic = 'virtio',
  entropy = false
) {
  if (!qemuReady())
    throw new Error('Install qemu-system-x86_64 to run the EFI, or use vuefi dev for the preview.')
  const extra = ['-monitor', 'none', '-name', 'VueFI']
  // NAT already includes a virtual RNG for HTTPS. With networking disabled,
  // apps using nanoid still need entropy on QEMU CPUs without RDRAND.
  if (entropy && network === 'none') extra.push('-device', 'virtio-rng-pci')
  for (const device of audioDevices(audio, controller)) extra.push('-device', device)
  const vm = machine(source, extra, media, network, nic)
  try {
    const child = spawn(executable, vm.args, { stdio: 'inherit' })
    const [code, signal] = await once(child, 'exit')
    if (code && !signal) throw new Error('QEMU exited with code ' + code + '. See docs/uefi.md.')
  } finally {
    vm.cleanup()
  }
}
