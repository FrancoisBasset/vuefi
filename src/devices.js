// Host-only, read-only hints. Firmware may expose different handles.
// Deliberately skip addresses, serials, Wi-Fi names and configuration.
import fs from 'node:fs/promises'
import path from 'node:path'

const types = new Map([
  ['0401', 'Audio'],
  ['0403', 'HD Audio'],
  ['0480', 'Multimedia'],
  ['0200', 'Ethernet'],
  ['0280', 'Network']
])

async function list(dir) {
  return fs.readdir(dir).catch(() => [])
}

async function read(file) {
  return (await fs.readFile(file, 'utf8').catch(() => '')).trim()
}

async function hex(dir, attr, digits = 4) {
  const value = (await read(path.join(dir, attr))).replace(/^0x/i, '')
  return value.length === digits && /^[\da-f]+$/i.test(value) ? value.toUpperCase() : '?'
}

// Use the same non-unique board identifiers as the station's SMBIOS
// preflight. Only "vuefi wifi" saves the selection. The EFI repeats all checks.
async function isAcerStation(root, slot) {
  if (slot !== '0000:00:14.3') return false
  const dmi = path.join(root, 'sys/class/dmi/id')
  const board = {
    sys_vendor: 'Acer',
    product_name: 'Predator PH317-52',
    board_vendor: 'CFL',
    board_name: 'Sienna_CFS',
    bios_vendor: 'Insyde Corp.',
    bios_version: 'V1.26'
  }
  for (const [file, expected] of Object.entries(board))
    if ((await read(path.join(dmi, file))) !== expected) return false
  return true
}

async function intelTarget(root, entry, dir) {
  const sub = (await hex(dir, 'subsystem_vendor')) + ':' + (await hex(dir, 'subsystem_device'))
  const rev = await hex(dir, 'revision', 2)
  let driver
  if (sub === '8086:0034' && rev === '10')
    driver = (await isAcerStation(root, entry)) ? 'acer9560' : 'intel9560'
  return { sub, rev, driver }
}

// Use a native target only for a unique, supported wireless controller.
// Cross builds and machines without readable PCI/DMI data can set driver
// explicitly. Generic hardware uses the firmware's Wi-Fi 2 protocol.
export async function detectWifiDriver(root = '/') {
  const pci = path.join(root, 'sys/bus/pci/devices')
  const radios = []
  for (const entry of await list(pci)) {
    const dir = path.join(pci, entry)
    if ((await hex(dir, 'class', 6)) !== '028000') continue
    const id = (await hex(dir, 'vendor')) + ':' + (await hex(dir, 'device'))
    radios.push(id === '8086:A370' ? (await intelTarget(root, entry, dir)).driver : undefined)
  }
  return radios.length === 1 && radios[0] ? radios[0] : 'firmware'
}

// Platform and adapter switches can both affect Wi-Fi. Group by rfkill
// index rather than associating an unrelated platform switch with a PCI ID.
async function wifiSwitches(root) {
  const lines = []
  const dir = path.join(root, 'sys/class/rfkill')
  const state = (bit) => (bit === '0' ? 'unblocked' : bit === '1' ? 'blocked' : 'unknown')
  for (const id of (await list(dir)).sort()) {
    if (!/^rfkill\d+$/.test(id)) continue
    const file = (attr) => read(path.join(dir, id, attr))
    if ((await file('type')) !== 'wlan') continue
    const [hard, soft] = await Promise.all([file('hard'), file('soft')])
    lines.push(`Linux Wi-Fi   ${id} · hardware ${state(hard)} · software ${state(soft)}`)
  }
  if (lines.length) lines.push('             Radio state can change at UEFI startup.')
  return lines
}

export async function inspectDevices(group, root = '/') {
  const lines = []
  const pci = path.join(root, 'sys/bus/pci/devices')
  for (const entry of (await list(pci)).sort()) {
    const dir = path.join(pci, entry)
    const code = await hex(dir, 'class', 6)
    const kind = types.get(code.slice(0, 4))
    if (
      !kind ||
      (group === 'network' && !code.startsWith('02')) ||
      (group === 'audio' && !code.startsWith('04'))
    )
      continue
    const id = (await hex(dir, 'vendor')) + ':' + (await hex(dir, 'device'))
    const driver = path.basename(await fs.readlink(path.join(dir, 'driver')).catch(() => ''))
    lines.push(
      `${kind.padEnd(12)} ${id}   class ${code}   ${/^[\w.-]+$/.test(driver) ? driver : 'no host driver'}`
    )
    if (id === '8086:A370' && code === '028000') {
      const { sub, rev, driver: target } = await intelTarget(root, entry, dir)
      lines.push('             Subsystem ' + sub + ' · revision ' + rev)
      if (target) {
        if (target === 'acer9560') {
          lines.push(
            '             Intel Wireless-AC 9560 · Acer Predator PH317-52 · Insyde V1.26',
            '             Vue app with fetch · vuefi wifi, then vuefi build (acer9560)',
            '             Standalone ACPI station · vuefi network --acer9560',
            '             Vue launcher · vuefi new station --network acer9560',
            '             Confirming the handoff ends boot services. The station shuts down the PC on exit.'
          )
        } else {
          lines.push(
            '             Intel Wireless-AC 9560 · experimental · vuefi new station --network intel9560'
          )
        }
      }
    }
  }
  if (group === 'network') lines.push(...(await wifiSwitches(root)))
  if (group !== 'network') {
    const alsa = path.join(root, 'proc/asound')
    for (const card of (await list(alsa)).filter((c) => /^card\d+$/.test(c)).sort()) {
      const dir = path.join(alsa, card)
      for (const file of (await list(dir)).filter((f) => /^codec#\d+$/.test(f))) {
        const data = await read(path.join(dir, file))
        const name = data.match(/^Codec: ([\w .+/-]{1,60})$/m)?.[1]
        const id = data.match(/^Vendor Id: 0x([\da-f]{4})([\da-f]{4})$/im)
        if (name && id) lines.push(`Codec        ${id[1].toUpperCase()}:${id[2].toUpperCase()}   ${name}`)
      }
    }
    const usb = path.join(root, 'sys/bus/usb/devices')
    for (const entry of await list(usb)) {
      if (!entry.includes(':')) continue
      const dir = path.join(usb, entry)
      if (
        (await hex(dir, 'bInterfaceClass', 2)) !== '01' ||
        (await hex(dir, 'bInterfaceSubClass', 2)) !== '01'
      )
        continue
      const parent = path.join(usb, entry.split(':')[0])
      lines.push(`USB Audio    ${await hex(parent, 'idVendor')}:${await hex(parent, 'idProduct')}`)
    }
  }
  return lines
}
