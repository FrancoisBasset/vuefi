import fs from 'node:fs/promises'
import path from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import { compile } from '../src/compiler/index.js'
import { build } from '../src/build.js'
import { networkDevices } from '../src/qemu.js'
import { example, preview, scratch } from './support.js'

test('network · native programs opt in, CLI keeps the guest offline by default', () => {
  const base = compile(example('minimal'))
  assert.equal(base.network, false)
  assert.deepEqual(networkDevices(), ['-net', 'none'])
  assert.deepEqual(networkDevices('none'), networkDevices())
  assert.ok(networkDevices('nat').includes('user,id=vuefi'))
  assert.throws(() => networkDevices('bridge'), /nat or none/)
  assert.deepEqual(networkDevices('none', 'usb'), ['-net', 'none'])
  assert.match(networkDevices('nat', 'usb').join(' '), /usb-net,netdev=link/)
  assert.doesNotMatch(networkDevices('nat', 'usb').join(' '), /virtio-net/)
  const mixed = networkDevices('nat', 'both').join(' ')
  assert.match(mixed, /usb-net,netdev=link/)
  assert.match(mixed, /virtio-net-pci,netdev=vuefi/)
  assert.equal(compile(example('network')).network, true)
})

test('network · preview indicates its own transport and reconnects after an offline event', async () => {
  const ui = await preview(example('network'), 800, 600)
  const { app } = ui
  assert.equal(ui.id('state').text, 'Connecting')
  app.advance(20)
  assert.equal(ui.id('state').text, 'Connected')
  assert.equal(ui.id('ip').text, '—')
  app.network_online(0)
  app.advance(20)
  assert.equal(ui.id('error').text, 'Browser offline')
  app.network_online(1)
  app.advance(20)
  app.advance(20)
  assert.equal(ui.id('state').text, 'Connected')
  ui.tap('stop')
  assert.equal(ui.id('state').text, 'Offline')
  app.advance(5000)
  assert.equal(ui.id('state').text, 'Offline')
  ui.tap('restart')
  app.advance(20)
  assert.equal(ui.id('state').text, 'Connected')
})

const page = `<script setup>
import {useNetwork,onOnline,onDisconnected,onNetworkError} from 'vuefi'
const network=useNetwork()
const log=ref('')
onOnline(()=>{log.value+='+'})
onDisconnected(()=>{log.value+='-'})
onNetworkError(message=>{log.value+=message})
</script>
<template><main>
<p id="status">{{ uefi.network.status }}</p>
<p id="trace">{{ log }}</p>
<button id="go" @click="network.connect()">Connect</button>
</main></template>`
test('network · disabled, manual connect and callback delivery', async (t) => {
  const dir = await scratch(t, page)
  const write = (network) => fs.writeFile(path.join(dir, 'vuefi.config.json'), JSON.stringify({ network }))
  await write({ enabled: false })
  const disabled = await preview(dir)
  disabled.tap('go')
  disabled.app.advance(20)
  assert.equal(disabled.id('status').text, 'disabled')
  await write({ autoConnect: false, autoReconnect: false })
  const ui = await preview(dir)
  assert.equal(ui.id('status').text, 'idle')
  ui.tap('go')
  ui.app.advance(20)
  assert.equal(ui.id('trace').text, '+')
  ui.app.network_online(0)
  ui.app.advance(20)
  assert.equal(ui.id('trace').text, '+-Browser offline')
  ui.app.network_online(1)
  ui.app.advance(5000)
  assert.equal(ui.id('status').text, 'error')
  await write({
    dhcp: false,
    ip: '10.0.2.42',
    netmask: '255.255.255.0',
    gateway: '10.0.2.2',
    dns: '10.0.2.3'
  })
  const result = await build(dir)
  assert.ok(result.data.includes(Buffer.from('10.0.2.42')))
  assert.ok(result.data.includes(Buffer.from('Swedish Institute of Computer Science')))
  assert.equal(result.network, true)
})
test('network · networkSpinner is opt-in and selects a native mode for firmware and Acer apps', async (t) => {
  const dir = await scratch(t, '<template><p>{{ uefi.network.status }}</p></template>')
  const write = (value) => fs.writeFile(path.join(dir, 'vuefi.config.json'), JSON.stringify(value))
  assert.match(compile(dir).body, /^#define NET_SPINNER 0$/m)
  for (const [mode, networkSpinner] of ['off', 'visible', 'blocking'].entries()) {
    const expected = new RegExp('^#define NET_SPINNER ' + mode + '$', 'm')
    await write({ networkSpinner, network: { preferredInterface: 'wifi' } })
    assert.match(compile(dir).body, expected)
    await write({ networkSpinner, network: { driver: 'acer9560' } })
    assert.match(compile(dir, { acerApp: true }).body, expected)
  }
  await write({ networkSpinner: 'blocking' })
  await fs.writeFile(path.join(dir, 'App.vue'), '<template><p>Offline</p></template>')
  const offline = compile(dir)
  assert.equal(offline.network, false)
  assert.doesNotMatch(offline.body, /#define NET_SPINNER/)
})
test('network · networkSpinner requires a valid top-level name even when checking offline apps', async (t) => {
  const dir = await scratch(t, '<template><p>Offline</p></template>')
  const write = (value) => fs.writeFile(path.join(dir, 'vuefi.config.json'), JSON.stringify(value))
  for (const networkSpinner of ['private-value', '', 'BLOCKING', true, null, 2, {}, ['visible']]) {
    await write({ networkSpinner })
    assert.throws(
      () => compile(dir, { check: true }),
      (e) =>
        /vuefi\.config\.json.*off.*visible.*blocking.*networkSpinner/.test(e.message) &&
        !e.message.includes('private-value')
    )
  }
  await write({ network: { networkSpinner: 'visible' } })
  assert.throws(() => compile(dir), /networkSpinner.*root/)
})
test('network · config diagnostics never print input values', async (t) => {
  const dir = await scratch(t, page)
  const secret = 'do-not-echo-this-value'
  for (const network of [
    { password: secret },
    { [secret]: 123 },
    { timeout: 1 },
    { ip: '10.1.1.1' },
    { dhcp: false },
    { preferredInterface: 'bus' },
    { dns: secret }
  ]) {
    await fs.writeFile(path.join(dir, 'vuefi.config.json'), JSON.stringify({ network }))
    assert.throws(
      () => compile(dir),
      (e) => e.message.startsWith('vuefi.config.json') && !e.message.includes(secret)
    )
  }
  await fs.writeFile(path.join(dir, 'vuefi.config.json'), '{"' + secret + '":')
  assert.throws(
    () => compile(dir),
    (e) => !e.message.includes(secret) && e.message.includes('JSON')
  )
})

test('network · TLS trust is scoped to the app and rejects private keys and paths outside it', async (t) => {
  const dir = await scratch(
    t,
    `<script setup>
    onMounted(async()=>{ await fetch('https://example.com/') })
  </script><template><p>HTTPS</p></template>`
  )
  const set = (ca) => fs.writeFile(path.join(dir, 'vuefi.config.json'), JSON.stringify({ network: { ca } }))
  const { rootCertificates } = await import('node:tls')
  assert.equal(compile(dir).tls, true)
  assert.equal(compile(example('network')).tls, false)
  const file = path.join(dir, 'roots.pem')
  await fs.writeFile(file, rootCertificates[0])
  await set('./roots.pem')
  const program = compile(dir)
  assert.equal(program.anchors.length, 1)
  assert.ok(program.files.includes(file))
  for (const name of ['../roots.pem', '/tmp/other.crt', '.env', true, 'missing.crt']) {
    await set(name)
    assert.throws(() => compile(dir), /network.ca/)
  }
  await set('roots.pem')
  await fs.writeFile(file, rootCertificates[0] + '\n-----BEGIN PRIVATE KEY-----\nPRIVATE_SENTINEL')
  assert.throws(
    () => compile(dir),
    (err) => err.message.includes('network.ca') && !err.message.includes('PRIVATE_SENTINEL')
  )
})
