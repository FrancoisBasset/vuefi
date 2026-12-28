import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import http from 'node:http'
import https from 'node:https'
import { issue } from './https-fixture.js'
import { buildLauncher } from './firmware-fixture.js'
import { machine } from '../src/qemu.js'
import { build } from '../src/build.js'
import { setTimeout as delay } from 'node:timers/promises'
import { example, root, scratch } from './support.js'
import { openVM } from './ovmf.js'
import { listen } from './net-fixture.js'
import { prepareWifi } from '../src/wifi.js'

const options = ['-display', 'none', '-qmp', 'stdio', '-monitor', 'none']
const background = 0x101f26

async function quit(keys, until) {
  await keys('esc')
  const end = await until((f) => f.rgb[0] === 0x28cead || f.rgb[0] >> 16 === 0xdd, 'driver unload')
  assert.equal(end.rgb[0], 0x28cead, 'PCI fixture check at line ' + (end.rgb[0] & 65535))
}

test('OVMF · Intel 9560 boot driver, PCI I/O, network, unload', { timeout: 300000 }, async (t) => {
  const requests = []
  const certs = await issue(t)
  const reply = (req, res) => {
    requests.push([req.url, req.socket.encrypted ? req.socket.getProtocol() : 'HTTP'])
    res.writeHead(200, { 'Content-Type': 'text/plain', 'Content-Length': '9' }).end('via radio')
  }
  const endpoint = await listen(t, http.createServer(reply))
  const tlsEndpoint = (
    await listen(t, https.createServer({ ...certs.main, minVersion: 'TLSv1.3' }, reply))
  ).replace('http:', 'https:')
  const project = await scratch(
    t,
    `<script setup>
    const wifi=useNetwork()
    const pass=ref('')
    const message=ref('')
    onMounted(()=>wifi.scan())
    async function check() {
      message.value='Request started'
      try {
        const url=wifi.security==='Open' ? '${tlsEndpoint}/iwm' : '${endpoint}/iwm'
        const response=await fetch(url)
        message.value=await response.text()
      } catch(e) {message.value=e.message}
    }
    </script>
    <template><main @keydown.f4="wifi.scan()" @keydown.j="wifi.connect(1,pass)" @keydown.f5="wifi.reconnect()" @keydown.f6="check">
    <h1>Intel Wireless-AC 9560</h1>
    <p>{{ wifi.status }} · {{ wifi.ssid }} · {{ wifi.security }} · {{ wifi.ip }}</p>
    <p>{{ wifi.error }} {{ wifi.wifiError }} {{ message }}</p>
    <p v-for="(ap,i) in wifi.networks" :key="i">{{ ap.ssid }} · {{ ap.security }} · {{ ap.signal }}%</p>
    <div v-if="wifi.wifiError==='Intel 9560 A370/0034 rev 10 not found'" class="missing"/>
    <div v-if="wifi.wifiError==='Missing EFI/IWM9.UC'" class="microcode"/>
    <div v-if="wifi.wifiError==='Invalid Intel firmware EFI/IWM9.UC'" class="invalid"/>
    <div v-if="wifi.wifiError==='9560 13 04040000 radio blocked after probe rev 0312 CRF 00002816 RF 00105110' && !wifi.scanning && !wifi.networks.length" class="blocked"/>
    <div v-if="!wifi.wifiError && wifi.wifiDriver==='intel9560' && wifi.networks.length===3 && wifi.networks[0].supported && wifi.networks[0].secure && !wifi.networks[2].supported" class="scan"/>
    <div v-if="wifi.connected && wifi.ip==='10.0.2.15' && wifi.ssid==='Lantern' && wifi.security==='Open'" class="online"/>
    <div v-if="wifi.connected && wifi.ip==='10.0.2.15' && wifi.ssid==='Aurora' && wifi.security==='WPA2'" class="wpa"/>
    <div v-if="message==='via radio'" class="fetch"/>
    </main></template>
    <style>
    main{background:#101f26;color:white;padding:40px}
    div{width:90px;height:20px}
    .missing{background:#d0924b}.microcode{background:#df838a}.invalid{background:#a53ad3}.scan{background:#5eacf9}
    .blocked{background:#ed432c}.wpa{background:#75dcab}.online{background:#4de187}.fetch{background:#4dded9}
    </style>`
  )
  await fs.writeFile(path.join(project, 'trust.pem'), certs.ca)
  await fs.writeFile(
    path.join(project, 'vuefi.config.json'),
    JSON.stringify({
      network: {
        enabled: true,
        ca: './trust.pem',
        driver: 'intel9560',
        preferredInterface: 'wifi',
        autoConnect: false,
        autoReconnect: false,
        timeout: 30000,
        wifi: { ssid: '${WIFI_SSID}', password: '${WIFI_PASSWORD}', security: 'wpa2' }
      }
    })
  )
  const { iso, assets, output } = await build(project)
  await t.test('unaltered USB image, no matching hardware', async (t) => {
    const vm = machine(iso, options, 'usb')
    const { until, capture } = await openVM(t, vm, { name: 'iwm-usb', background, media: 'usb', project })
    await capture(
      'iwm-no-pci',
      await until((f) => f.rgb.includes(0xd0924b), 'absence of the requested PCI controller')
    )
  })
  const disk = path.join(project, 'disk')
  const station = path.join(disk, 'EFI', 'STATION.EFI')
  await buildLauncher(project, path.join(root, 'test', 'iwm', 'launcher.c'))
  await fs.copyFile(output, station)
  const copy = (name) =>
    fs.copyFile(
      assets.find((file) => path.basename(file) === name),
      path.join(disk, 'EFI', name)
    )
  await copy('IWM9560.EFI')
  const boot = (t, name, scenario) => {
    const secure = scenario === 'wpa2'
    const vm = machine(disk, options, 'folder', 'nat')
    {
      // Avoid firmware MNP traffic on the fixture's VirtIO uplink. The
      // second lab VM uses a deterministic EFI RNG for one fixed test vector.
      const rng = vm.args.indexOf('virtio-rng-pci')
      const network = vm.args.findIndex((v) => v.startsWith('virtio-net-pci,'))
      assert.ok(rng > network && network > 0)
      vm.args.splice(rng - 1, 2)
      if (secure) vm.args[network] += ',mac=02:24:43:65:66:10'
      if (scenario === 'retry') vm.args[network] += ',mac=02:24:43:65:66:11'
      if (scenario === 'idle') vm.args[network] += ',mac=02:24:43:65:66:15'
      // The open network exercises the CPU random source. The WPA2 lab uses
      // fixed test entropy, restricted to our disposable loopback servers.
      vm.args.push('-cpu', secure ? 'qemu64,-rdrand,-rdseed' : 'qemu64,+rdrand')
    }
    return openVM(t, vm, { name, background, media: 'folder', project })
  }
  await t.test('matching controller, missing microcode', async (t) => {
    const { until, capture } = await boot(t, 'iwm-incomplete')
    await capture(
      'iwm-no-microcode',
      await until((f) => f.rgb.includes(0xdf838a), 'missing microcode message')
    )
  })
  await t.test('matching controller, invalid microcode', async (t) => {
    await fs.writeFile(path.join(disk, 'EFI', 'IWM9.UC'), Buffer.alloc(1519568))
    const { until, capture } = await boot(t, 'iwm-invalid')
    await capture(
      'iwm-invalid-microcode',
      await until((f) => f.rgb.includes(0xa53ad3), 'invalid microcode message')
    )
  })
  await copy('IWM9.UC')
  for (const scenario of ['open', 'retry', 'idle', 'wpa2']) {
    const tag = 'iwm-' + scenario
    const secure = scenario === 'wpa2'
    const retry = scenario === 'retry'
    await t.test(
      'synthetic PCI controller, ' +
        (retry ? 'RF-kill, second Scan, ' : scenario === 'idle' ? 'TPL_CALLBACK releases RF at idle, ' : '') +
        (secure ? 'WPA2 profile, DHCP and HTTP' : 'manual open network, DHCP and verified HTTPS'),
      async (t) => {
        if (secure) {
          await fs.writeFile(path.join(project, '.env'), 'WIFI_SSID=Aurora\nWIFI_PASSWORD=test-token!\n')
          await fs.copyFile(await prepareWifi(project), path.join(disk, 'EFI', 'WIFI.CFG'))
        }
        const { until, capture, keys } = await boot(t, tag, scenario)
        if (retry) {
          await capture(
            tag + '-blocked',
            await until((f) => f.rgb.includes(0xed432c), 'radio blocked before calibration')
          )
          await keys('f4')
        }
        await capture(
          tag + '-scan',
          await until((f) => f.rgb.includes(0x5eacf9), 'driver scan results and capabilities')
        )
        await keys(secure ? 'f5' : 'j')
        await capture(
          tag + '-online',
          await until((f) => f.rgb.includes(secure ? 0x75dcab : 0x4de187), 'association and DHCP lease')
        )
        await keys('f6')
        await capture(
          tag + '-fetch',
          await until((f) => f.rgb.includes(0x4dded9), 'HTTP response on the wireless SNP')
        )
        assert.deepEqual(requests.splice(0), [['/iwm', secure ? 'HTTP' : 'TLSv1.3']])
        await quit(keys, until)
      }
    )
  }
  await t.test('RF-kill suspends profile retries and fetch until explicit F5', async (t) => {
    const app = await scratch(
      t,
      `<script setup>
        const wifi = useNetwork()
        const result = ref('')
        async function check() {
          try { await fetch('${endpoint}/blocked') } catch(e) { result.value = e.message }
        }
      </script>
      <template><main @keydown.f5="wifi.reconnect()" @keydown.f6="check">
        <p>{{ wifi.error }} {{ wifi.status }} {{ wifi.attempts }} {{ result }}</p>
        <div v-if="wifi.needsAction && wifi.attempts===1 && wifi.status==='error'" class="blocked"/>
        <div v-if="wifi.needsAction && wifi.attempts===1 && result==='Reconnect Wi-Fi explicitly'" class="idle"/>
        <div v-if="wifi.connected && !wifi.needsAction && wifi.attempts===2 && wifi.ssid==='Lantern'" class="joined"/>
      </main></template>
      <style>
        main{background:#101f26;color:white;padding:40px}
        div{width:90px;height:20px}
        .blocked{background:#ed432c}.idle{background:#f9ad55}.joined{background:#4de187}
      </style>`
    )
    await fs.writeFile(
      path.join(app, 'vuefi.config.json'),
      JSON.stringify({
        network: {
          preferredInterface: 'wifi',
          driver: 'intel9560',
          autoConnect: true,
          autoReconnect: true,
          wifi: { ssid: 'Lantern', security: 'open' }
        }
      })
    )
    const { data } = await build(app, { write: false })
    await fs.writeFile(station, data)
    await fs.copyFile(await prepareWifi(app), path.join(disk, 'EFI', 'WIFI.CFG'))
    const { until, keys, shot } = await boot(t, 'iwm-profile-retry', 'retry')
    await until((f) => f.rgb.includes(0xed432c), 'blocked profile')
    await keys('f6')
    await until((f) => f.rgb.includes(0xf9ad55), 'blocked implicit connection')
    await delay(6000)
    assert.ok((await shot()).rgb.includes(0xf9ad55), 'no automatic reset after five seconds')
    assert.deepEqual(requests, [])
    await keys('f5')
    await until((f) => f.rgb.includes(0x4de187), 'explicit profile retry')
    await quit(keys, until)
  })
  // Optional, because this deliberately waits out the thirty-second beacon
  // deadline. Reuse the shipped UI with a private test CA and loopback URL.
  if (process.argv.includes('--starter'))
    await t.test(
      'Wi-Fi starter · manual WPA2 after the first survey expires, DHCP and F6 HTTPS',
      async (t) => {
        const app = await fs.readFile(path.join(example('wifi'), 'App.vue'), 'utf8')
        assert.match(tlsEndpoint, /^https:\/\/10\.0\.2\.2:\d+$/)
        assert.deepEqual(app.match(/https?:\/\/[^'"]+/g), ['https://example.com/'])
        const source = app
          .replace('https://example.com/', tlsEndpoint + '/station')
          .replaceAll('example.com', 'test server')
        await fs.unlink(path.join(disk, 'EFI', 'WIFI.CFG'))
        // Two tiny non-interactive markers expose state to the framebuffer test.
        // Only a second survey reports a signal of 50 in this controller.
        await fs.writeFile(
          path.join(project, 'App.vue'),
          source.replace(
            '</main>',
            `
        <div v-if="wifi.connected && wifi.signal === 50" style="position:fixed;left:2px;top:2px;width:3px;height:3px;background:#5763bd"/>
        <div v-if="result === 'HTTPS · HTTP 200  OK'" style="position:fixed;left:6px;top:2px;width:3px;height:3px;background:#6fb34d"/>
      </main>`
          )
        )
        const { data } = await build(project, { write: false })
        await fs.writeFile(station, data)
        const { until, keys, capture, move, input, shot } = await boot(t, 'iwm-starter', 'wpa2')
        const row = (frame, color, from = 0) => {
          for (let y = from; y < frame.h; y++)
            if (frame.rgb[y * frame.w + frame.w / 2 - 240] === color) return y
          return -1
        }
        const scan = await until((f) => row(f, 0x25414e) > 0, 'first access point')
        const click = async (y) => {
          assert.ok(y > 0)
          await move(scan.w / 2 - 240, y + 14)
          await input('mouse_button 1')
          await input('mouse_button 0')
        }
        await capture('iwm-starter-list', scan)
        await click(row(scan, 0x25414e))
        const field = row(await shot(), 0xe0f0f3)
        await click(field)
        await keys('t', 'e', 's', 't', 'minus', 't', 'o', 'k', 'e', 'n', 'shift-1')
        await delay(33000)
        await click(row(await shot(), 0x7de8c8, field + 24))
        await until((f) => f.rgb.includes(0x5763bd), 'refreshed signal and IP address')
        assert.deepEqual(requests, [])
        await keys('f6')
        await capture(
          'iwm-starter-https',
          await until((f) => f.rgb.includes(0x6fb34d), 'HTTP 200 in the Wi-Fi starter')
        )
        assert.deepEqual(requests, [['/station', 'TLSv1.3']])
        await quit(keys, until)
      }
    )
})
