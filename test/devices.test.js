import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { compile } from '../src/compiler/index.js'
import { inspectDevices, detectWifiDriver } from '../src/devices.js'
import { setupWifi } from '../src/wifi.js'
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

test('network shows only Linux Wi-Fi switches and keeps unavailable states distinct', async (t) => {
  const root = await scratch(t)
  for (const [id, type, hard, soft] of [
    ['rfkill0', 'wlan', '1', '0'],
    ['rfkill1', 'bluetooth', '0', '1'],
    ['rfkill2', 'wlan', '0', '1'],
    ['rfkill3', 'wlan', 'invalid', null],
    ['rfkill4', 'wlan', '0', '0'],
    ['other', 'wlan', '1', '1']
  ]) {
    const dir = path.join(root, 'sys/class/rfkill', id)
    await fs.mkdir(dir, { recursive: true })
    for (const [key, value] of Object.entries({ type, hard, soft, name: 'private' })) {
      if (value !== null) await fs.writeFile(path.join(dir, key), value + '\n')
    }
  }
  assert.deepEqual(await inspectDevices('network', root), [
    'Linux Wi-Fi   rfkill0 · hardware blocked · software unblocked',
    'Linux Wi-Fi   rfkill2 · hardware unblocked · software blocked',
    'Linux Wi-Fi   rfkill3 · hardware unknown · software unknown',
    'Linux Wi-Fi   rfkill4 · hardware unblocked · software unblocked',
    '             Radio state can change at UEFI startup.'
  ])
  assert.deepEqual(await inspectDevices('audio', root), [])
})

test('the preview explicitly labels simulated devices and cannot write a report', async () => {
  const ui = await preview(example('devices'), 800, 600)
  assert.equal(ui.id('status').text, 'Simulated output')
  assert.equal(ui.id('pci').text, '0000:0000')
  assert.equal(compile(example('devices')).network, false)
  ui.click('F5 Refresh')
  ui.tap('probe')
  assert.match(ui.id('message').text, /Preview only/)
  assert.ok(ui.texts().includes('Wi-Fi 2 no'))
  assert.equal(ui.fault(), '')
  assert.ok(!ui.texts().some((s) => s.includes('Saved ')))
})

test('driver checks reject unrecognised protocols and parameters before native compilation', async (t) => {
  const unknown = await scratch(t, '<template><p>{{ uefi.drivers.bluetooth }}</p></template>')
  assert.throws(() => compile(unknown), /uefi\.drivers\.snp/)
  const invalid = await scratch(
    t,
    '<template><button @click="uefi.detectNetworkDrivers(1)">Check</button></template>'
  )
  assert.throws(() => compile(invalid), /without arguments/)
})

test('report export accepts a volume index only', async (t) => {
  const dir = await scratch(
    t,
    `<script setup>function save(){ uefi.exportDiagnostics('arbitrary.txt') }</script><template><button @click="save">Export</button></template>`
  )
  await assert.rejects(preview(dir), /number/)
})

test('audio bus exposes outputs, gain, mute, channel isolation, and a timed tone without assets', async () => {
  const ui = await preview(example('audio-test'), 800, 600)
  const { app } = ui
  assert.equal(ui.id('gain').text, '35%')
  assert.equal(ui.id('port').text, 'System output')
  const pcm = () => {
    const ptr = app.pcm(4096, 0)
    assert.notEqual(ptr, 0)
    return new Int16Array(app.memory.buffer, ptr, 8192)
  }
  for (const [id, left, right] of [
    ['left', 1400, 0],
    ['right', 0, 1400],
    ['both', 1400, 1400]
  ]) {
    ui.tap(id)
    assert.equal(ui.id('state').text, 'Testing…')
    const data = pcm()
    assert.equal(Math.max(...data.filter((_, i) => !(i % 2))), left)
    assert.equal(Math.max(...data.filter((_, i) => i % 2)), right)
    app.advance(600)
    assert.equal(app.pcm(32, 0), 0)
    assert.equal(ui.id('state').text, 'Ready')
    assert.ok(
      !ui.texts().some((s) => s.includes('Controller advanced')),
      'a simulated device never reports a hardware transfer'
    )
  }
  ui.tap('mute')
  ui.tap('both')
  assert.equal(ui.id('state').text, 'Muted')
  assert.ok(pcm().every((s) => !s))
  ui.tap('refresh')
  assert.equal(app.pcm(32, 0), 0)
  assert.equal(ui.fault(), '')
})

test('audio APIs check types and report invalid indices without accessing device memory', async (t) => {
  const dir = await scratch(
    t,
    `<script setup>function go(){uefi.audio.select(-1)}</script><template><button @click="go">Go</button></template>`
  )
  const ui = await preview(dir)
  ui.click('Go')
  assert.match(ui.fault(), /available output/)
  await fs.writeFile(
    path.join(dir, 'App.vue'),
    `<template><button @click="uefi.audio.setMuted(100)">Go</button></template>`
  )
  await assert.rejects(preview(dir), /boolean/)
})

test('only the exact PH317-52 board, BIOS and PCI function suggest the standalone station', async (t) => {
  const dir = await scratch(t)
  const pci = path.join(dir, 'sys/bus/pci/devices/0000:00:14.3')
  const dmi = path.join(dir, 'sys/class/dmi/id')
  await fs.mkdir(pci, { recursive: true })
  await fs.mkdir(dmi, { recursive: true })
  const hardware = {
    class: '0x028000',
    vendor: '0x8086',
    device: '0xa370',
    subsystem_vendor: '0x8086',
    subsystem_device: '0x0034',
    revision: '0x10'
  }
  const board = {
    sys_vendor: 'Acer',
    product_name: 'Predator PH317-52',
    board_vendor: 'CFL',
    board_name: 'Sienna_CFS',
    bios_vendor: 'Insyde Corp.',
    bios_version: 'V1.26'
  }
  const put = (folder, key, value) => fs.writeFile(path.join(folder, key), value + '\n')
  for (const [field, value] of Object.entries(hardware)) await put(pci, field, value)
  const hint = async () => (await inspectDevices('network', dir)).join('\n')
  assert.match(await hint(), /--network intel9560/)
  assert.equal(await detectWifiDriver(dir), 'intel9560')
  for (const [field, value] of Object.entries(board)) await put(dmi, field, value)
  await put(dmi, 'product_serial', 'private-serial')
  const result = await hint()
  assert.match(result, /vuefi wifi, then vuefi build/)
  assert.match(result, /vuefi network --acer9560/)
  assert.match(result, /vuefi new station --network acer9560/)
  assert.match(result, /ends boot services/)
  assert.doesNotMatch(result, /--network intel9560|private-serial/)
  assert.equal(await detectWifiDriver(dir), 'acer9560')
  const project = await scratch(
    t,
    '<script setup>const net = useNetwork()</script><template><p>{{net.status}}</p></template>'
  )
  const setup = (driver) => setupWifi(project, { host: dir, driver })
  assert.equal((await setup()).driver, 'acer9560')
  assert.ok(compile(project).acerApp)
  const extra = path.join(path.dirname(pci), '0000:01:00.0')
  await fs.mkdir(extra)
  await put(extra, 'class', '0x028000')
  assert.equal(await detectWifiDriver(dir), 'firmware')
  assert.equal((await setup()).driver, 'acer9560')
  assert.equal((await setup('auto')).driver, 'firmware')
  assert.equal(compile(project).acerApp, false)
  await fs.rm(extra, { recursive: true })
  assert.equal((await setup('intel9560')).driver, 'intel9560')
  assert.equal(compile(project).intel9560, true)
  assert.equal((await setup('auto')).driver, 'acer9560')
  const persisted = JSON.parse(await fs.readFile(path.join(project, 'vuefi.config.json'), 'utf8'))
  assert.equal(persisted.network.driver, 'acer9560')
  assert.equal(persisted.network.wifi.password, '${WIFI_PASSWORD}')
  assert.ok(compile(project).acerApp)
  assert.throws(() => compile(project, { acerApp: false, prefix: 'apps/child' }), /outside apps/)
  persisted.network.wifi.security = 'wpa3'
  await fs.writeFile(path.join(project, 'vuefi.config.json'), JSON.stringify(persisted))
  await assert.rejects(setup(), /WPA2/)
  assert.equal((await setup('firmware')).driver, 'firmware')
  assert.equal((await setup('auto')).driver, 'firmware')
  for (const [folder, fields] of [
    [pci, hardware],
    [dmi, board]
  ]) {
    for (const [field, value] of Object.entries(fields)) {
      await put(folder, field, 'other-board')
      assert.doesNotMatch(await hint(), /acer9560|other-board/, field)
      assert.notEqual(await detectWifiDriver(dir), 'acer9560', field)
      await put(folder, field, value)
    }
  }
  await fs.rename(pci, path.join(path.dirname(pci), '0000:00:14.0'))
  assert.match(await hint(), /--network intel9560/)
  assert.doesNotMatch(await hint(), /acer9560/)
})

test('network hints offer the Intel driver only on the exact subsystem and revision', async (t) => {
  const dir = await scratch(t)
  const pci = path.join(dir, 'sys/bus/pci/devices/test')
  await fs.mkdir(pci, { recursive: true })
  const change = (name, value) => fs.writeFile(path.join(pci, name), '0x' + value + '\n')
  for (const [name, value] of Object.entries({
    class: '028000',
    vendor: '8086',
    device: 'a370',
    subsystem_vendor: '8086',
    subsystem_device: '0034',
    revision: '10'
  }))
    await change(name, value)
  const hint = async () => (await inspectDevices('network', dir)).join('\n')
  assert.match(await hint(), /8086:0034 · revision 10\s+Intel Wireless-AC 9560 .*--network intel9560/)
  await change('subsystem_device', '4030')
  assert.doesNotMatch(await hint(), /intel9560/)
  await change('subsystem_device', '0034')
  await change('revision', '11')
  assert.doesNotMatch(await hint(), /intel9560/)
})
