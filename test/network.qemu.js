import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { machine } from '../src/qemu.js'
import { build } from '../src/build.js'
import { example, scratch } from './support.js'
import { openVM } from './ovmf.js'

const options = ['-display', 'none', '-qmp', 'stdio', '-monitor', 'none']

async function start(t, project, iso, network, tag) {
  const vm = machine(iso, options, 'usb', network)
  return openVM(t, vm, { name: tag, background: 0x101e29, media: 'usb', project })
}
test('OVMF · no NIC, DHCP on Virtio, disconnect and obtain a fresh lease', { timeout: 140000 }, async (t) => {
  const project = await scratch(t)
  const source = await fs.readFile(path.join(example('network'), 'App.vue'), 'utf8')
  await fs.writeFile(
    path.join(project, 'App.vue'),
    source
      .replace(
        '</article>',
        `
  <div v-if="network.ip === '10.0.2.15' && network.gateway === '10.0.2.2' && network.dns !== ''" class="lease"/>
  <div v-if="network.status === 'disconnected' && network.ip === ''" class="gone"/>
  <div v-if="network.error !== '' && !network.available" class="missing"/>
  </article>`
      )
      .replace(
        '</style>',
        `
  .lease,.gone,.missing { width:20px;height:8px; }
  .lease {background:#238adc;} .gone {background:#fb7299;} .missing {background:#b18df3;}
  </style>`
      )
  )
  const { iso } = await build(project)
  await t.test('no network device', async (t) => {
    const { until, capture } = await start(t, project, iso, 'none', 'net-none')
    await capture('net-error', await until((f) => f.rgb.includes(0xb18df3), 'driver diagnostic'))
  })
  await t.test('automatic DHCP over NAT', async (t) => {
    const { until, keys, capture } = await start(t, project, iso, 'nat', 'net-nat')
    const lease = () => until((f) => f.rgb.includes(0x238adc), 'address, DNS and gateway')
    await capture('net-lease', await lease())
    await keys('d')
    await until((f) => f.rgb.includes(0xfb7299), 'discard addresses on disconnect')
    await keys('r')
    await capture('net-renewed', await lease())
  })
})

test('OVMF · static IPv4 and explicit DNS instead of a DHCP lease', async (t) => {
  const project = await scratch(
    t,
    `<script setup>const link=useNetwork()</script>
  <template><main><h1>Static IPv4</h1>
   <div v-if="link.connected && link.ip === '10.0.2.42' && link.dns === '10.0.2.3'" class="ok"/>
   <p>{{ link.ip }} · {{ link.dns }} · {{ link.error }}</p>
  </main></template><style>
  main{background:#101e29;color:#ffffff;padding:40px}
  .ok{background:#1acafe;width:56px;height:20px}
  </style>`
  )
  await fs.writeFile(
    path.join(project, 'vuefi.config.json'),
    JSON.stringify({
      network: {
        dhcp: false,
        ip: '10.0.2.42',
        netmask: '255.255.255.0',
        gateway: '10.0.2.2',
        dns: '10.0.2.3'
      }
    })
  )
  const { iso } = await build(project)
  const { until } = await start(t, project, iso, 'nat', 'net-manual')
  await until((f) => f.rgb.includes(0x1acafe), 'static IP and DNS')
})
