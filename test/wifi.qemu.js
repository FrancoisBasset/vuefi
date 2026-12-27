import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { buildFixture } from './firmware-fixture.js'
import { machine } from '../src/qemu.js'
import { build } from '../src/build.js'
import { example, scratch } from './support.js'
import { openVM } from './ovmf.js'
import { prepareWifi } from '../src/wifi.js'

const options = ['-display', 'none', '-qmp', 'stdio', '-monitor', 'none']
test('OVMF · the standard Wi-Fi starter distinguishes a missing radio driver', async (t) => {
  const project = example('wifi')
  const { iso } = await build(project)
  const vm = machine(iso, options, 'usb')
  const { until, capture } = await openVM(t, vm, {
    name: 'wifi',
    background: 0x101f26,
    media: 'usb',
    project
  })
  await capture('wifi-no-driver', await until((f) => f.rgb.includes(0xffba89), 'absence of Wi-Fi firmware'))
})

test('OVMF · scripted Wi-Fi 2 and supplicant tokens, real events, boot-side profile and Ethernet adapter', async (t) => {
  const project = await scratch(
    t,
    `<script setup>
 const wifi=useNetwork()
 const password=ref('')
 function change() {
   password.value='test-token!'
   wifi.connect(1,password)
 }
 </script>
 <template><main @keydown.r="wifi.scan()" @keydown.s="change" @keydown.o="wifi.connect(2,password)" @keydown.d="wifi.disconnect()">
    <h1>Radio test</h1>
    <p>{{ wifi.status }} · {{ wifi.ssid }} · {{ wifi.security }} · {{ wifi.signal }}</p>
    <p>{{ wifi.error }} {{ wifi.wifiError }}</p>
    <div v-if="wifi.connected && wifi.ip === '10.0.2.42' && wifi.ssid === 'Beacon' && wifi.signal === 65 && wifi.security === 'WPA2'" class="first"/>
    <div v-if="wifi.connected && wifi.ssid === 'Beacon' && wifi.signal === 72 && wifi.wifiError === '' && wifi.attempts === 1 && wifi.networks.length === 32 && wifi.networks[31].ssid === 'Beacon'" class="updated"/>
    <div v-if="wifi.connected && wifi.ssid === 'Wave' && wifi.security === 'WPA3' && password === ''" class="second"/>
    <div v-if="wifi.connected && wifi.ssid === 'Cafe' && wifi.security === 'Open'" class="third"/>
    <div v-if="wifi.networks.length === 4 && !wifi.networks[3].supported && wifi.networks[1].secure" class="scanned"/>
    <div v-if="wifi.status === 'disconnected' && wifi.ssid === ''" class="gone"/>
 </main></template>
 <style>
 main{background:#101f26;color:white;padding:32px}
 div{width:80px;height:20px}
 .first{background:#27da69}.second{background:#25aaec}.third{background:#ba8ff1}
 .updated{background:#78d5a5}.scanned{background:#ffdf88}.gone{background:#ff689a}
 </style>`
  )
  await fs.writeFile(
    path.join(project, 'vuefi.config.json'),
    JSON.stringify({
      network: {
        preferredInterface: 'wifi',
        dhcp: false,
        ip: '10.0.2.42',
        netmask: '255.255.255.0',
        gateway: '10.0.2.2',
        wifi: { ssid: '${WIFI_SSID}', password: '${WIFI_PASSWORD}', hidden: true }
      }
    })
  )
  await fs.writeFile(path.join(project, '.env'), 'WIFI_SSID=Beacon\nWIFI_PASSWORD=test-token!\n')
  await buildFixture(project, 'wifi')
  const disk = path.join(project, 'disk')
  await fs.copyFile(await prepareWifi(project), path.join(disk, 'EFI', 'WIFI.CFG'))
  const vm = machine(disk, options, 'folder', 'nat')
  const { until, capture, keys } = await openVM(t, vm, {
    name: 'wifi-double',
    background: 0x101f26,
    media: 'folder',
    project
  })
  const marker = async (key, color, name) => {
    if (key) await keys(key)
    const frame = await until((f) => f.rgb.includes(color), name)
    await capture('wifi-double-' + name, frame)
    return frame
  }
  const first = await marker(null, 0x27da69, 'psk')
  assert.ok(first.rgb.includes(0xffdf88))
  await marker('r', 0x78d5a5, 'rescan')
  await marker('s', 0x25aaec, 'sae')
  await marker('o', 0xba8ff1, 'open')
  await marker('d', 0xff689a, 'gone')
})
