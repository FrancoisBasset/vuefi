import test from 'node:test'
import fs from 'node:fs/promises'
import path from 'node:path'
import https from 'node:https'
import assert from 'node:assert/strict'
import { example, scratch } from './support.js'
import { buildFixture } from './firmware-fixture.js'
import { build } from '../src/build.js'
import { machine } from '../src/qemu.js'
import { openVM } from './ovmf.js'
import { listen } from './net-fixture.js'
import { prepareWifi } from '../src/wifi.js'

// Only the Wi-Fi association protocol is a double. Address acquisition,
// certificate verification, TCP, HTTP and the USB RNDIS transport run
// unchanged inside the virtual machine. No public traffic is necessary.
export function checkAdapters(issue) {
  for (const wifi of [true, false]) {
    const name = wifi ? 'wifi' : 'usb-network'
    const device = wifi ? 'Wi-Fi 2 double' : 'USB RNDIS'
    test(
      'OVMF · ' + device + ' starter connects, waits for user action and verifies HTTPS',
      { timeout: 140000 },
      async (t) => {
        const certs = await issue(t)
        const log = []
        const base = await listen(
          t,
          https.createServer(certs.main, (req, res) => {
            log.push([req.method, req.url, req.socket.getProtocol()])
            res.writeHead(200, { 'Content-Type': 'text/plain' }).end('VueFI')
          })
        )
        const read = (f) => fs.readFile(path.join(example(name), f), 'utf8')
        const config = JSON.parse(await read('vuefi.config.json'))
        config.network.ca = 'ca.pem'
        const network = wifi ? 'wifi' : 'link'
        const source = (await read('App.vue'))
          .replace('https://example.com/', base.replace('http:', 'https:') + '/check')
          .replace(
            '</article>',
            `
          <div v-if="${network}.connected && ${network}.ip === '10.0.2.15' && ${network}.dns !== '' && ${network}.interface === '${wifi ? 'wifi' : 'usb'}'" style="width:60px;height:7px;background:#d16ed2"/>
          <div v-if="${network}.lastStatus===200 && ${network}.receivedBytes===5" style="width:60px;height:7px;background:#23af61"/>
          <div v-if="${network}.failedRequests>0 || ${network}.error!==''" style="width:60px;height:7px;background:#ef2233"/>
        </article>`
          )
        const project = await scratch(t, source)
        await fs.writeFile(path.join(project, 'vuefi.config.json'), JSON.stringify(config))
        await fs.writeFile(path.join(project, 'ca.pem'), certs.ca)
        const args = ['-display', 'none', '-qmp', 'stdio', '-monitor', 'none']
        let vm
        if (wifi) {
          await fs.writeFile(path.join(project, '.env'), 'WIFI_SSID=Beacon\nWIFI_PASSWORD=test-token!\n')
          await buildFixture(project, 'wifi')
          const disk = path.join(project, 'disk')
          await fs.copyFile(await prepareWifi(project), path.join(disk, 'EFI/WIFI.CFG'))
          vm = machine(disk, args, 'folder', 'nat')
        } else {
          const { iso, networkAdapter } = await build(project)
          assert.equal(networkAdapter, 'usb')
          vm = machine(iso, args, 'usb', 'nat', networkAdapter)
        }
        const run = await openVM(t, vm, {
          name: device.replaceAll(' ', '-'),
          project,
          media: wifi ? 'folder' : 'usb',
          background: wifi ? 0x101f26 : 0xeef3f6
        })
        const wait = async (color, tag) => {
          const frame = await run.until((f) => f.rgb.includes(color) || f.rgb.includes(0xef2233), tag)
          await run.capture(name + '-' + tag, frame)
          assert.ok(frame.rgb.includes(color), tag)
        }
        await run.keys(wifi ? 'f5' : 'c')
        await wait(0xd16ed2, 'dhcp')
        assert.deepEqual(log, [])
        await run.keys(wifi ? 'f6' : 't')
        await wait(0x23af61, 'https')
        assert.deepEqual(log, [['GET', '/check', 'TLSv1.3']])
      }
    )
  }
}
