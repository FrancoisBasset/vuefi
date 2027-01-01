import test from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { buildFixture, wifiFixture } from './firmware-fixture.js'
import { machine } from '../src/qemu.js'
import { build } from '../src/build.js'
import { example, scratch } from './support.js'
import { openVM } from './ovmf.js'
import { press } from './net-fixture.js'
import { prepareWifi, setupWifi } from '../src/wifi.js'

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

test('OVMF · Tailwind Wi-Fi starter highlights the selected row and connects with F5', async (t) => {
  const project = await scratch(t)
  const starter = example('tw-wifi')
  await fs.copyFile(path.join(starter, 'App.vue'), path.join(project, 'App.vue'))
  const config = JSON.parse(await fs.readFile(path.join(starter, 'vuefi.config.json'), 'utf8'))
  Object.assign(config.network, {
    dhcp: false,
    ip: '10.0.2.42',
    netmask: '255.255.255.0',
    gateway: '10.0.2.2'
  })
  config.network.wifi.hidden = true
  await fs.writeFile(path.join(project, 'vuefi.config.json'), JSON.stringify(config))
  await fs.writeFile(path.join(project, '.env'), 'WIFI_SSID=Beacon\nWIFI_PASSWORD=test-token!\n', {
    mode: 0o600
  })
  await setupWifi(project, { driver: 'firmware' })
  const { iso } = await build(project)
  const disk = await wifiFixture(project, iso)
  const vm = await openVM(t, machine(disk, options, 'usb', 'nat'), {
    name: 'tw-wifi',
    media: 'usb',
    project,
    background: 0x0d1928
  })
  // Only the guest has a radio. Locate its first result above the password field,
  // ignoring the footer buttons that share the row background.
  const bottom = vm.ui.id('key').y
  const frame = await vm.until(({ rgb, w }) => {
    const first = rgb.indexOf(0x203750)
    return first >= 0 && first < w * bottom
  }, 'wireless scan results')
  const first = frame.rgb.indexOf(0x203750)
  const x = (first % frame.w) + 12
  const y = Math.floor(first / frame.w) + 8
  await press(vm, { x, y, w: 120, h: 24 })
  await vm.until((f) => f.rgb[y * f.w + x] === 0xa2f4fd, 'selected network in cyan')
  await vm.keys('f5')
  const connected = await vm.until((f) => f.rgb.includes(0x002c22), 'connected badge in emerald')
  await vm.capture('tw-wifi-connected', connected)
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
    <div v-if="wifi.wifiDriver === 'firmware' && wifi.connected && wifi.ip === '10.0.2.42' && wifi.ssid === 'Beacon' && wifi.signal === 65 && wifi.security === 'WPA2'" class="first"/>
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
      networkSpinner: 'visible',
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
  await setupWifi(project)
  const { iso } = await build(project)
  const disk = await wifiFixture(project, iso)
  const vm = machine(disk, options, 'usb', 'nat')
  const { until, capture, keys } = await openVM(t, vm, {
    name: 'wifi-double',
    background: 0x101f26,
    media: 'usb',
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
  assert.ok(!first.rgb.includes(0x172531), 'no startup indicator after acquiring an address')
  await marker('r', 0x78d5a5, 'rescan')
  await marker('s', 0x25aaec, 'sae')
  await marker('o', 0xba8ff1, 'open')
  await marker('d', 0xff689a, 'gone')
})

test('OVMF · Wi-Fi 2 takes priority over the Intel fallback, rejected profiles stop retries and fetch', async (t) => {
  const project = await scratch(
    t,
    `<script setup>
    const net=useNetwork()
    const password=ref('')
    const result=ref('')
    async function check() {
      try {
        const response=await fetch('http://10.0.2.2:1/test')
        result.value=response.statusText
      } catch(e) {
        result.value=e.message
      }
    }
    function join() {
      password.value='test-token!'
      net.connect(0,password)
    }
    function reject() {
      password.value='wrong-key!'
      net.connect(0,password)
    }
  </script>
  <template><main @keydown.g="check" @keydown.j="join" @keydown.k="reject">
    <h1>Wi-Fi recovery</h1>
    <p>{{ net.status }} · {{ net.attempts }} · {{ net.error }}</p>
    <p>{{ result }}</p>
    <div v-if="net.wifiDriver==='firmware' && net.needsAction && net.error==='Wi-Fi connection refused' && net.attempts===1" class="denied"/>
    <div v-if="net.needsAction && result==='Reconnect Wi-Fi explicitly' && net.attempts===1" class="blocked"/>
    <div v-if="net.connected && !net.needsAction && net.attempts===2 && net.ssid==='Beacon'" class="joined"/>
    <div v-if="net.needsAction && password==='' && net.attempts===3 && net.error==='Firmware refused Wi-Fi credentials'" class="failed"/>
  </main></template>
  <style>main{background:#101f26;color:white;padding:40px}
  div{width:80px;height:20px}
  .denied{background:#eeb384}.blocked{background:#ffbc09}.joined{background:#46dc9b}.failed{background:#bc874a}
  </style>`
  )
  await fs.writeFile(
    path.join(project, 'vuefi.config.json'),
    JSON.stringify({
      networkSpinner: 'blocking',
      network: {
        preferredInterface: 'wifi',
        driver: 'intel9560',
        autoReconnect: true,
        dhcp: false,
        ip: '10.0.2.42',
        netmask: '255.255.255.0',
        gateway: '10.0.2.2',
        wifi: { ssid: '${WIFI_SSID}', password: '${WIFI_PASSWORD}' }
      }
    })
  )
  await fs.writeFile(path.join(project, '.env'), 'WIFI_SSID=Beacon\nWIFI_PASSWORD=denied-key!\n')
  await buildFixture(project, 'wifi')
  const disk = path.join(project, 'disk')
  await fs.copyFile(await prepareWifi(project), path.join(disk, 'EFI', 'WIFI.CFG'))
  const vm = machine(disk, options, 'folder', 'nat')
  const { until, capture, keys, shot } = await openVM(t, vm, {
    name: 'wifi-reject',
    background: 0x101f26,
    media: 'folder',
    project
  })
  const refused = await until((f) => f.rgb.includes(0xeeb384), 'association explicitly refused')
  assert.ok(!refused.rgb.includes(0x172531), 'no startup indicator after a rejected association')
  await keys('g')
  await capture('wifi-no-retry', await until((f) => f.rgb.includes(0xffbc09), 'blocked fetch'))
  await delay(6000)
  assert.ok((await shot()).rgb.includes(0xffbc09), 'no retry after five seconds')
  await keys('j')
  await until((f) => f.rgb.includes(0x46dc9b), 'explicit input allows reconnection')
  await keys('k')
  await until((f) => f.rgb.includes(0xbc874a), 'driver rejected and cleared a manual key')
})
