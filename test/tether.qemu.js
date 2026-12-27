import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import http from 'node:http'
import { build } from '../src/build.js'
import { machine } from '../src/qemu.js'
import { scratch } from './support.js'
import { openVM } from './ovmf.js'
import { listen } from './net-fixture.js'

test('OVMF · USB RNDIS over EFI USB IO, DHCP, GET, reconnect and removal', { timeout: 160000 }, async (t) => {
  const calls = []
  const base = await listen(
    t,
    http.createServer((req, res) => {
      calls.push(req.method + ' ' + req.url)
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ message: 'USB link ready', data: 'a'.repeat(24000) }))
    })
  )
  const project = await scratch(
    t,
    `<script setup>
    const net=useNetwork()
    const result=ref('')
    const passed=ref(0)
    async function check() {
      try {
        result.value='Connecting'
        await net.connect()
        const response=await fetch('${base}/usb')
        const data=await response.json()
        result.value=data.message
        if(result.value==='USB link ready') passed.value++
      } catch(e) {result.value=e.message}
    }
    function reconnect(){net.disconnect();check()}
    onMounted(()=>check())
  </script>
  <template><main @keydown.r="reconnect">
    <h1>VueFI · USB Ethernet</h1>
    <p>{{ net.interface }} · {{ net.status }} · {{ net.ip }} · {{ net.dns }}</p>
    <p>{{ result }} · {{ net.receivedBytes }} bytes</p>
    <p>{{ net.error }}</p>
    <div v-if="net.connected && net.ip==='10.0.2.15' && net.dns!=='' && net.interface==='usb' && passed===1" class="lease"/>
    <div v-if="net.connected && passed===2 && net.attempts===2" class="again"/>
    <div v-if="!net.connected && net.ip==='' && net.error!==''" class="gone"/>
    <div v-if="net.error==='No USB RNDIS adapter'" class="missing"/>
  </main></template>
  <style>
    main{background:#1d2634;color:#fff;padding:42px}
    div{width:72px;height:12px}
    .lease{background:#5fc5a3}.again{background:#20cdd4}
    .gone{background:#ef8291}.missing{background:#dd9933}
  </style>`
  )
  await fs.writeFile(
    path.join(project, 'vuefi.config.json'),
    JSON.stringify({
      network: { preferredInterface: 'usb', autoConnect: false, autoReconnect: false, timeout: 24000 }
    })
  )
  const { iso, networkAdapter } = await build(project)
  assert.equal(networkAdapter, 'usb')
  const options = ['-display', 'none', '-qmp', 'stdio', '-monitor', 'none']
  const open = (t, nic, name) =>
    openVM(t, machine(iso, options, 'usb', 'nat', nic), { name, media: 'usb', project, background: 0x1d2634 })
  await t.test('does not silently use an unrelated Virtio NIC', async (t) => {
    const vm = await open(t, 'virtio', 'tether-missing')
    await vm.until((f) => f.rgb.includes(0xdd9933), 'no USB adapter')
    assert.deepEqual(calls, [])
  })
  await t.test('RNDIS exchanges two JSON responses and handles unplug', async (t) => {
    const vm = await open(t, networkAdapter, 'tether')
    const wait = async (color, tag) => {
      const frame = await vm.until((f) => f.rgb.includes(color) || f.rgb.includes(0xef8291), tag)
      await vm.capture('tether-' + tag, frame)
      assert.ok(frame.rgb.includes(color), tag)
    }
    await wait(0x5fc5a3, 'lease')
    await vm.keys('r')
    await wait(0x20cdd4, 'again')
    assert.deepEqual(calls, ['GET /usb', 'GET /usb'])
    await vm.command('device_del', { id: 'tether' })
    await wait(0xef8291, 'removed')
  })
})
