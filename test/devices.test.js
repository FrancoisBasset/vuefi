import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { inspectDevices } from '../src/devices.js'
import { example, scratch, preview } from './support.js'

test('host inventory distinguishes PCI, USB and codec IDs and omits network and serial data', async (t) => {
  const root = await scratch(t)
  async function add(name, files) {
    const dir = path.join(root, name)
    await fs.mkdir(dir, { recursive: true })
    for (const [file, value] of Object.entries(files)) await fs.writeFile(path.join(dir, file), value + '\n')
  }
  await add('sys/bus/pci/devices/sound', {
    class: '0x040300',
    vendor: '0x8086',
    device: '0x2668',
    serial: 'omit'
  })
  await add('sys/bus/pci/devices/ethernet', {
    class: '0x020000',
    vendor: '0x10ec',
    device: '0x8168',
    address: 'omit'
  })
  await add('sys/bus/pci/devices/other', { class: '0x030000' })
  await add('proc/asound/card0', {
    'codec#0': 'Codec: Realtek ALC255\nVendor Id: 0x10ec0255\nSubsystem Id: omit'
  })
  await add('sys/bus/usb/devices/2-2:1.0', { bInterfaceClass: '01', bInterfaceSubClass: '01' })
  await add('sys/bus/usb/devices/2-2', { idVendor: '1234', idProduct: 'abcd', serial: 'omit' })
  assert.deepEqual(await inspectDevices('devices', root), [
    'Ethernet     10EC:8168   class 020000   no host driver',
    'HD Audio     8086:2668   class 040300   no host driver',
    'Codec        10EC:0255   Realtek ALC255',
    'USB Audio    1234:ABCD'
  ])
  assert.equal((await inspectDevices('audio', root)).length, 3)
  assert.equal((await inspectDevices('network', root)).length, 1)
  assert.deepEqual(await inspectDevices('devices', path.join(root, 'missing')), [])
})

test('the preview explicitly labels simulated devices and cannot write a report', async () => {
  const ui = await preview(example('devices'), 800, 600)
  assert.equal(ui.id('status').text, 'Simulated output')
  assert.equal(ui.id('pci').text, '0000:0000')
  ui.click('F5 Refresh')
  assert.equal(ui.fault(), '')
  assert.ok(!ui.texts().some((s) => s.includes('Saved ')))
})

test('report export accepts a volume index only', async (t) => {
  const dir = await scratch(
    t,
    `<script setup>function save(){ uefi.exportDiagnostics('arbitrary.txt') }</script><template><button @click="save">Export</button></template>`
  )
  await assert.rejects(preview(dir), /number/)
})
