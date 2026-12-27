import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { machine } from '../src/qemu.js'
import { build, toolchain } from '../src/build.js'
import { compile } from '../src/compiler/index.js'
import { example, root, scratch } from './support.js'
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

// This deliberately uses a separate build, so the double can never be
// selected in the compiler or included in the release binary.
async function installDouble(project) {
  const { body, assets } = compile(project)
  const { cc, efi, env } = toolchain()
  const src = path.join(root, 'runtime')
  const lwip = path.join(src, 'vendor', 'lwip')
  const image = path.join(project, 'disk', 'EFI', 'BOOT')
  await fs.mkdir(image, { recursive: true })
  const args = [
    '-target',
    'x86_64-windows-msvc',
    '-mno-red-zone',
    '-mno-stack-arg-probe',
    '-ffreestanding',
    '-fshort-wchar',
    '-fno-builtin',
    '-fno-stack-protector',
    '-fno-strict-aliasing',
    '-fwrapv',
    '-Oz',
    '-g0',
    '-I',
    src,
    '-I',
    path.join(root, 'test'),
    '-ffunction-sections',
    '-fdata-sections',
    '-c'
  ]
  const run = (cmd, args) =>
    promisify(execFile)(cmd[0], [...cmd.slice(1), ...args], {
      cwd: project,
      env: {
        ...env,
        ZIG_GLOBAL_CACHE_DIR: path.join(project, 'cache'),
        ZIG_LOCAL_CACHE_DIR: path.join(project, 'local')
      }
    })
  await fs.writeFile(path.join(project, 'assets.h'), assets)
  await fs.writeFile(
    path.join(project, 'app.c'),
    '#define efi_main wifi_test_entry\n' + body + '\n#include "wifi-firmware.h"\n'
  )
  await run(cc, [...args, 'app.c', '-o', 'app.o'])
  await run(cc, [
    ...args,
    '-I',
    path.join(src, 'net', 'port'),
    '-I',
    lwip,
    '-I',
    path.join(lwip, 'include'),
    path.join(src, 'net', 'stack.c'),
    '-o',
    'stack.o'
  ])
  await run(efi, [
    '/entry:efi_main',
    '/subsystem:efi_application',
    '/nodefaultlib',
    '/machine:x64',
    '/opt:ref',
    '/out:disk/EFI/BOOT/BOOTX64.EFI',
    'app.o',
    'stack.o'
  ])
}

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
 <template><main @keydown.s="change" @keydown.o="wifi.connect(2,password)" @keydown.d="wifi.disconnect()">
    <h1>Radio test</h1>
    <p>{{ wifi.status }} · {{ wifi.ssid }} · {{ wifi.security }} · {{ wifi.signal }}</p>
    <p>{{ wifi.error }} {{ wifi.wifiError }}</p>
    <div v-if="wifi.connected && wifi.ip === '10.0.2.42' && wifi.ssid === 'Beacon' && wifi.signal === 65 && wifi.security === 'WPA2'" class="first"/>
    <div v-if="wifi.connected && wifi.ssid === 'Wave' && wifi.security === 'WPA3' && password === ''" class="second"/>
    <div v-if="wifi.connected && wifi.ssid === 'Cafe' && wifi.security === 'Open'" class="third"/>
    <div v-if="wifi.networks.length === 4 && !wifi.networks[3].supported && wifi.networks[1].secure" class="scanned"/>
    <div v-if="wifi.status === 'disconnected' && wifi.ssid === ''" class="gone"/>
 </main></template>
 <style>
 main{background:#101f26;color:white;padding:32px}
 div{width:80px;height:20px}
 .first{background:#27da69}.second{background:#25aaec}.third{background:#ba8ff1}
 .scanned{background:#ffdf88}.gone{background:#ff689a}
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
  await installDouble(project)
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
  await marker('s', 0x25aaec, 'sae')
  await marker('o', 0xba8ff1, 'open')
  await marker('d', 0xff689a, 'gone')
})
