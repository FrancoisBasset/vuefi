import test from 'node:test'
import assert from 'node:assert/strict'
import https from 'node:https'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import http from 'node:http'

import fs from 'node:fs/promises'
import path from 'node:path'

import { scratch, example } from './support.js'
import { demoServer } from '../src/dev/demo.js'
import { pollRequests, closeRequests } from '../src/dev/network.js'
import { setTimeout as delay } from 'node:timers/promises'

if (process.argv.includes('--capture')) process.env.VUEFI_CAPTURE_DIR = path.resolve('dist', 'captures')
import { listen, boot, press } from './net-fixture.js'
const filters = process.argv.filter((arg) => arg.endsWith('-only'))
const suite = (name) => !filters.length || filters.includes('--' + name + '-only')
const tls = suite('tls') ? test : test.skip
const plain = suite('http') ? test : test.skip
const screen = `</script>
<template><main><h1>VueFI · HTTP</h1>
<p>{{ note }}</p>
<div v-if="note==='All checks passed'" class="ok"/>
<div v-if="failed" class="bad"/>
</main></template>
<style>
main{background:#101e29;color:#fff;padding:40px}
.ok,.bad{width:64px;height:24px}
.ok{background:#12efb7}
.bad{background:#decade}
</style>`
async function verify(vm, tag) {
  const f = await vm.until((f) => f.rgb.includes(0x12efb7) || f.rgb.includes(0xdecade), tag)
  await vm.capture(tag, f)
  assert.ok(f.rgb.includes(0x12efb7), 'EFI application reported an error')
}
plain(
  'OVMF · native fetch, redirects, HTTP verbs, headers, JSON and binary responses',
  { timeout: 110000 },
  async (t) => {
    const log = []
    const base = await listen(
      t,
      http.createServer(async (req, res) => {
        const chunks = []
        for await (const part of req) chunks.push(part)
        log.push([req.method, req.url, req.headers['x-vuefi'], Buffer.concat(chunks).toString()])
        switch (req.url) {
          case '/start':
            return res.writeHead(302, { Location: '/api/items' }).end()
          case '/api/items':
            res.writeHead(200, { 'Content-Type': 'application/json', 'X-Result': 'ready' })
            res.write('{"items":[')
            return res.end('{"text":"Écran","id":43}]}')
          case '/submit':
            return res.writeHead(201).end('created')
          case '/check':
            return res.writeHead(200, { 'Content-Length': 3400000 }).end()
          case '/pixels':
            return res.end(Buffer.from([0, 44, 255]))
          case '/missing':
            return res.writeHead(404).end('missing')
          default:
            return res.writeHead(204).end()
        }
      })
    )
    const vm = await boot(
      t,
      `<script setup>
    const net=useNetwork()
    const failed=ref(false)
    const note=ref('Connecting')
    const bytes=ref(0)
    const base='${base}'
    onMounted(async()=>{
      try{
        await net.connect()
        note.value='Fetching'
        const r=await fetch(base+'/start',{onProgress:event=>bytes.value=event.loaded})
        if(!r.ok||!r.redirected||r.url!==base+'/api/items'||r.headers.get('x-result')!=='ready')
          throw new Error('Bad redirect')
        const doc=await r.json()
        const text=doc.items[0].text
        const id=Number(doc.items[0].id)
        if(text!=='Écran'||id!==43||bytes.value<20)throw new Error('JSON or progress error')
        note.value='Posting'
        const sent=await fetch(base+'/submit',{method:'POST',
          headers:{'X-VueFI':'firmware','Content-Type':'application/json'},
          body:JSON.stringify({text,id})})
        const echo=await sent.text()
        if(sent.status!==201||sent.statusText!=='Created'||echo!=='created')throw new Error('POST response')
        const head=await fetch(base+'/check',{method:'HEAD'})
        if(head.headers.get('Content-Length')!=='3400000')throw new Error('HEAD response')
        await fetch(base+'/put',{method:'PUT',body:'put'})
        await fetch(base+'/patch',{method:'PATCH',body:'patch'})
        await fetch(base+'/delete',{method:'DELETE'})
        const pixels=await (await fetch(base+'/pixels')).arrayBuffer()
        if(pixels.byteLength!==3||pixels[0]!==0||pixels[2]!==255)throw new Error('Invalid bytes')
        const gone=await fetch(base+'/missing')
        if(gone.status!==404||gone.ok)throw new Error('HTTP errors must resolve')
        note.value='All checks passed'
      }catch(e){note.value=e.message;failed.value=true}
    })
  ` + screen,
      'http'
    )
    await verify(vm, 'native-fetch').catch((error) => {
      t.diagnostic('Requests: ' + JSON.stringify(log))
      throw error
    })
    assert.deepEqual(log, [
      ['GET', '/start', undefined, ''],
      ['GET', '/api/items', undefined, ''],
      ['POST', '/submit', 'firmware', JSON.stringify({ text: 'Écran', id: 43 })],
      ['HEAD', '/check', undefined, ''],
      ['PUT', '/put', undefined, 'put'],
      ['PATCH', '/patch', undefined, 'patch'],
      ['DELETE', '/delete', undefined, ''],
      ['GET', '/pixels', undefined, ''],
      ['GET', '/missing', undefined, '']
    ])
  }
)

plain(
  'OVMF · simultaneous requests, cancel, timeout, malformed JSON and a 1 MiB body',
  { timeout: 95000 },
  async (t) => {
    const seen = new Set()
    let fast
    const base = await listen(
      t,
      http.createServer((req, res) => {
        seen.add(req.url)
        if (req.url === '/fast') fast = res
        if (fast && seen.has('/cancel') && seen.has('/hung')) {
          fast.end('ready')
          fast = null
        }
        if (['/hung', '/cancel', '/fast'].includes(req.url)) return
        if (req.url === '/bad') return res.end('[)')
        if (req.url === '/binary') {
          const buf = Buffer.alloc(1024 * 1024, 27)
          buf[buf.length - 1] = 79
          return res.end(buf)
        }
        res.end('ready')
      })
    )
    const vm = await boot(
      t,
      `<script setup>
    const failed=ref(false)
    const note=ref('Connecting')
    const controller=new AbortController()
    const base='${base}'
    const checks=ref(0)
    const loaded=ref(0)
    function check(){
      checks.value++
      if(checks.value===4 && !failed.value)note.value='All checks passed'
    }
    function fail(msg){
      failed.value=true
      note.value=msg
    }
    async function stall(){
      try{await fetch(base+'/hung',{timeout:2400});fail('Unexpected success')}
      catch(e){if(e.name==='TimeoutError')check();else fail(e.message)}
    }
    async function cancel(){
      try{await fetch(base+'/cancel',{signal:controller.signal});fail('Missing abort')}
      catch(e){if(e.name==='AbortError')check();else fail(e.message)}
    }
    async function malformed(){
      try{const invalid=await (await fetch(base+'/bad')).json();fail('Invalid JSON accepted')}
      catch(e){if(e.message.includes('JSON'))check();else fail(e.message)}
    }
    async function binary(){
      try{
        const res=await fetch(base+'/binary',{onProgress:p=>loaded.value=p.loaded})
        const data=await res.arrayBuffer()
        if(loaded.value===1048576 && data[0]===27 && data[1048575]===79)check()
        else fail('Binary or length mismatch')
      }catch(e){fail(e.message)}
    }
    onMounted(async()=>{
      stall()
      cancel()
      malformed()
      binary()
      const a=await fetch(base+'/fast')
      note.value=await a.text()
      controller.abort()
    })
  ` + screen,
      'http-async'
    )
    await verify(vm, 'native-concurrent')
    assert.deepEqual(seen, new Set(['/hung', '/cancel', '/bad', '/binary', '/fast']))
  }
)

plain('OVMF + preview · HTTP starter reads the installed loopback example', { timeout: 80000 }, async (t) => {
  const log = []
  const demo = await demoServer(0, (line) => log.push(line))
  t.after(() => demo.close())
  const url = 'http://127.0.0.1:' + demo.port
  assert.equal((await fetch(url + '/status', { headers: { Origin: 'https://example.net' } })).status, 403)
  assert.equal((await fetch(url + '/.env')).status, 404)
  const source = (await fs.readFile(path.join(example('http-client'), 'App.vue'), 'utf8'))
    .replaceAll(':8181', ':' + demo.port)
    .replace(
      '</article>',
      `<div v-if="reply==='Hello from the other side!'" style="width:28px;height:7px;background:#a4f5c2"/></article>`
    )
  const vm = await boot(t, source, 'http-client', {}, 0x101927)
  const { ui } = vm
  ui.app.advance(20)
  ui.tap('send')
  for (let i = 0; i < 40 && !ui.find('Hello from the other side!'); i++) {
    ui.app.advance(20)
    pollRequests(ui.app)
    await delay(20)
  }
  assert.ok(ui.find('Hello from the other side!'))
  closeRequests(ui.app)
  const btn = ui.id('send')
  await vm.move(btn.x + btn.w / 2, btn.y + btn.h / 2)
  await vm.input('mouse_button 1')
  await vm.input('mouse_button 0')
  await vm.capture('http-message', await vm.until((f) => f.rgb.includes(0xa4f5c2), 'HTTP starter reply'))
  assert.deepEqual(log, ['GET /status', 'GET /status'])
})

if (suite('dashboard')) {
  test(
    'OVMF · link monitor counts exact body sizes, statuses and failures',
    { timeout: 80000 },
    async (t) => {
      let calls = 0
      const base = await listen(
        t,
        http.createServer((req, res) => {
          if (++calls === 1) res.writeHead(200).end(Buffer.alloc(11264, 0x2e))
          else res.writeHead(404).end('Missing')
        })
      )
      const source = (await fs.readFile(path.join(example('connected-dashboard'), 'App.vue'), 'utf8'))
        .replace('http://10.0.2.2:8181', base)
        .replace(
          'v-if="success"',
          'v-if="success && link.requests===1 && link.lastStatus===200 && link.receivedKiB===11 && link.receivedBytes===11264 && link.lastDurationMs>0"'
        )
        .replace(
          '</article>',
          `<div v-if="link.requests===2 && link.pendingRequests===0 && link.failedRequests===1 && link.lastStatus===404 && link.receivedBytes===11271" style="width:28px;height:7px;background:#1a693e"/></article>`
        )
      const vm = await boot(t, source, 'connected-dashboard', {}, 0xf3f4ed)
      await press(vm, 'send')
      await vm.capture(
        'link-monitor',
        await vm.until((f) => f.rgb.includes(0x198669), 'success and response metrics')
      )
      await press(vm, 'send')
      await vm.until((f) => f.rgb.includes(0x1a693e), '404 and aggregate metrics')
      assert.equal(calls, 2)
    }
  )
}

plain('demo server · fixed catalog, binary ranges, CORS and no directory serving', async (t) => {
  const demo = await demoServer(0)
  t.after(() => demo.close())
  const url = 'http://127.0.0.1:' + demo.port
  const { videos } = await (await fetch(url + '/videos')).json()
  const file = videos[0].url
  assert.equal(file, url + '/cove.mp4')
  assert.equal((await fetch(videos[0].thumbnail)).headers.get('Content-Type'), 'image/png')
  const piece = await fetch(file, { headers: { Origin: 'http://127.0.0.1:5182', Range: 'bytes=5-19' } })
  assert.equal(piece.status, 206)
  assert.equal(piece.headers.get('Access-Control-Allow-Origin'), 'http://127.0.0.1:5182')
  const original = await fs.readFile(path.join(example('library'), 'cove.mp4'))
  assert.deepEqual(Buffer.from(await piece.arrayBuffer()), original.subarray(5, 20))
  assert.equal((await fetch(file, { headers: { Range: 'bytes=9000000-' } })).status, 416)
  assert.equal((await fetch(url + '/package.json')).status, 404)
})

async function issue(t, host = false) {
  const dir = await scratch(t)
  const run = (...args) => promisify(execFile)('openssl', args, { cwd: dir })
  const read = (name) => fs.readFile(path.join(dir, name))
  for (const name of ['test', 'other']) {
    await run(
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-sha256',
      '-nodes',
      '-days',
      '4',
      '-subj',
      '/CN=VueFI ' + name,
      '-addext',
      'basicConstraints=critical,CA:TRUE',
      '-addext',
      'keyUsage=critical,keyCertSign,cRLSign',
      '-keyout',
      name + '.key',
      '-out',
      name + '.pem'
    )
  }
  async function leaf(name, ip, authority, days, ec) {
    const type = ec ? ['ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1'] : ['rsa:2048']
    await run(
      'req',
      '-new',
      '-newkey',
      ...type,
      '-nodes',
      '-subj',
      '/CN=VueFI test endpoint',
      '-keyout',
      name + '.key',
      '-out',
      name + '.csr'
    )
    await fs.writeFile(
      path.join(dir, name + '.cnf'),
      'basicConstraints=critical,CA:FALSE\nkeyUsage=digitalSignature\nextendedKeyUsage=serverAuth\nsubjectAltName=IP:' +
        ip +
        '\n'
    )
    await run(
      'x509',
      '-req',
      '-in',
      name + '.csr',
      '-CA',
      authority + '.pem',
      '-CAkey',
      authority + '.key',
      '-CAcreateserial',
      '-days',
      String(days),
      '-sha256',
      '-out',
      name + '.pem',
      '-extfile',
      name + '.cnf'
    )
    return { key: await read(name + '.key'), cert: await read(name + '.pem') }
  }
  if (host) return { ca: path.join(dir, 'test.pem'), host: await leaf('host', '127.0.0.1', 'test', 2, true) }
  const main = await leaf('actual', '10.0.2.2', 'test', 2, true)
  const rsa = await leaf('rsa', '10.0.2.2', 'test', 2, false)
  const wrong = await leaf('wrong', '10.0.2.9', 'test', 2, true)
  const unknown = await leaf('unknown', '10.0.2.2', 'other', 2, true)
  const expired = await leaf('expired', '10.0.2.2', 'test', 1, true)
  return { ca: await read('test.pem'), main, rsa, wrong, unknown, expired }
}

tls(
  'OVMF · verified TLS 1.2 and 1.3, wrong host, unknown issuer, invalid dates and HTTPS downgrade',
  { timeout: 140000 },
  async (t) => {
    const certs = await issue(t)
    const api = {},
      calls = [],
      errors = []
    for (const name of ['main', 'rsa', 'wrong', 'unknown', 'expired']) {
      const version = name === 'rsa' ? 'TLSv1.2' : 'TLSv1.3'
      const server = https.createServer(
        { ...certs[name], minVersion: version, maxVersion: version },
        (req, res) => {
          calls.push([name, req.url, req.socket.getProtocol()])
          if (req.url === '/down') return res.writeHead(302, { Location: 'http://10.0.2.2:8181/plain' }).end()
          res.end('{"result":"secure"}')
        }
      )
      server.on('tlsClientError', (err) => errors.push([name, err.code]))
      api[name] = (await listen(t, server)).replace('http:', 'https:')
    }
    const vm = await boot(
      t,
      `<script setup>
    const note=ref('Connecting')
    const failed=ref(false)
    async function valid(url){
      const response=await fetch(url)
      const data=await response.json()
      if(!response.ok||data.result!=='secure')throw new Error('Bad TLS reply')
    }
    async function reject(url){
      try{await fetch(url)}
      catch(e){if(e.message.includes('timed out'))throw e;return}
      throw new Error('Accepted '+url)
    }
    onMounted(async()=>{
      try{
        await valid('${api.main}/one')
        await valid('${api.rsa}/two')
        await reject('${api.unknown}/private')
        await reject('${api.wrong}/private')
        await reject('${api.expired}/private')
        await reject('${api.main}/down')
        await valid('${api.main}/again')
        note.value='All checks passed'
      }catch(e){note.value=e.message;failed.value=true}
    })
  ` + screen,
      'tls',
      { ca: './trust.pem' },
      0x101e29,
      certs.ca
    )
    try {
      await verify(vm, 'verified-https')
    } finally {
      t.diagnostic(JSON.stringify({ calls, errors }))
    }
    assert.deepEqual(calls, [
      ['main', '/one', 'TLSv1.3'],
      ['rsa', '/two', 'TLSv1.2'],
      ['main', '/down', 'TLSv1.3'],
      ['main', '/again', 'TLSv1.3']
    ])
    for (const name of ['unknown', 'wrong', 'expired'])
      assert.ok(
        errors.some((e) => e[0] === name),
        'TLS rejected before HTTP for ' + name
      )
  }
)

if (process.argv.includes('--public'))
  for (const [suiteName, driver] of [
    ['tls', 'ethernet'],
    ['usb', 'usb']
  ]) {
    if (!suite(suiteName)) continue
    test('OVMF · optional public DNS and HTTPS round trip via ' + driver, { timeout: 110000 }, async (t) => {
      // The default CI suite is loopback-only. This opt-in request includes no
      // device identifiers, cookies, addresses from the Wi-Fi profile or tokens.
      const vm = await boot(
        t,
        `<script setup>
    const net=useNetwork()
    const note=ref('DNS and HTTPS')
    const failed=ref(false)
    onMounted(async()=>{
      try{
        const r=await fetch('https://example.com/',{timeout:20000})
        if(!r.ok)throw new Error('Public HTTP '+r.status)
        const page=await r.text()
        if(!page.includes('Example Domain'))throw new Error('Unexpected public document')
        note.value='All checks passed'
      }catch(e){note.value=e.message;failed.value=true}
    })
  ` + screen,
        'internet-' + driver,
        { preferredInterface: driver }
      )
      await verify(vm, driver === 'usb' ? 'public-usb' : 'public-https')
    })
  }

tls(
  'OVMF · weather starter receives a local sample and can switch to public HTTPS',
  { timeout: 140000 },
  async (t) => {
    const log = []
    const demo = await demoServer(0, (line) => log.push(line))
    t.after(() => demo.close())
    const source = (await fs.readFile(path.join(example('weather'), 'App.vue'), 'utf8'))
      .replaceAll(':8181', ':' + demo.port)
      .replace(
        '</article>',
        `
      <div v-if="!busy && city==='Sample' && wind==='7.3' && temperature==='18.5' && humidity==='64'" style="width:28px;height:7px;background:#a4f5c2"/>
      <div v-if="!busy && city==='Paris' && measured!=='' && temperature!=='' && wind!==''" style="width:28px;height:7px;background:#ca7f7d"/>
      <div v-if="error" style="width:28px;height:7px;background:#decade"/>
    </article>`
      )
    const vm = await boot(t, source, 'weather', { timeout: 20000 }, 0x10233d)
    async function press(id, marker) {
      const btn = vm.ui.id(id)
      await vm.move(btn.x + btn.w / 2, btn.y + btn.h / 2)
      await vm.input('mouse_button 1')
      await vm.input('mouse_button 0')
      const frame = await vm.until(
        (f) => f.rgb.includes(marker) || f.rgb.includes(0xdecade),
        'weather for ' + id
      )
      await vm.capture('weather-' + id, frame)
      assert.ok(frame.rgb.includes(marker))
    }
    await press('sample', 0xa4f5c2)
    assert.deepEqual(log, ['GET /weather'])
    if (process.argv.includes('--public')) await press('paris', 0xca7f7d)
  }
)

if (suite('pins'))
  test(
    'CLI · verified SVG and font imports from a TLS server stay usable in an offline EFI',
    { timeout: 140000 },
    async (t) => {
      const { root } = await import('./support.js')
      const { makeTypeface } = await import('./typeface.js')
      const { createHash } = await import('node:crypto')
      const { machine } = await import('../src/qemu.js')
      const { openVM } = await import('./ovmf.js')
      const certs = await issue(t, true)
      const art = Buffer.from(
        '<svg viewBox="0 0 64 64"><circle cx="32" cy="32" r="20" fill="#ca344f"/></svg>'
      )
      const font = makeTypeface()
      const log = []
      const base = (
        await listen(
          t,
          https.createServer(certs.host, (req, res) => {
            log.push(req.url)
            if (req.url === '/moved.svg') return res.writeHead(302, { Location: '/ring.svg' }).end()
            res.end(req.url === '/board.otf' ? font : art)
          })
        )
      ).replace('http://10.0.2.2', 'https://127.0.0.1')
      const project = await scratch(
        t,
        `<template>
    <main>
     <h1>Offline</h1>
     <img width="64" height="64" src="${base}/ring.svg" alt="Ring"/>
     <p id="mark">A&#57364;</p>
    </main>
    </template><style>
     @font-face{font-family:Board;src:url("${base}/board.otf")}
     main{background:#102039;color:white;align-items:center;justify-content:center;gap:12px}
     #mark{font-family:Board;color:#95f5bb;font-size:40px}
    </style>`
      )
      const run = (trust, ...args) =>
        promisify(execFile)(process.execPath, [path.join(root, 'bin/vuefi.js'), ...args], {
          cwd: project,
          env: { ...process.env, CI: 'true', NODE_EXTRA_CA_CERTS: trust ? certs.ca : '' }
        })
      await assert.rejects(run(false, 'asset', base + '/ring.svg'), /HTTPS download failed/)
      await assert.rejects(run(true, 'asset', base + '/moved.svg'), /HTTPS download failed/)
      await assert.rejects(run(true, 'asset', base + '/ring.svg', '--sha256', '0'.repeat(64)), /differs/)
      const hash = createHash('sha256').update(art).digest('hex')
      assert.ok((await run(true, 'asset', base + '/ring.svg', '--sha256', hash)).stdout.includes(hash))
      await run(true, 'asset', base + '/board.otf')
      await run(false, 'asset', base + '/ring.svg')
      await run(false, 'build')
      assert.deepEqual(log, ['/moved.svg', '/ring.svg', '/ring.svg', '/board.otf'])
      const qemu = machine(
        path.join(project, 'dist/vuefi.iso'),
        ['-display', 'none', '-qmp', 'stdio', '-monitor', 'none'],
        'usb'
      )
      const vm = await openVM(t, qemu, {
        project,
        name: 'offline-assets',
        background: 0x102039,
        media: 'usb'
      })
      for (const color of [0xca344f, 0x95f5bb]) {
        const count = (f) => f.filter((pixel) => pixel === color).length
        assert.ok(count(vm.screen.rgb) > 500)
        assert.equal(count(vm.screen.rgb), count(vm.ui.rgb))
      }
    }
  )
if (suite('assets')) await import('./remote.qemu.js')
if (suite('stream')) await import('./streaming.qemu.js')
if (suite('radio')) await import('./radio.qemu.js')
if (suite('downloads')) await import('./downloads.qemu.js')
if (suite('film')) await import('./demo.qemu.js')
if (suite('usb')) await import('./tether.qemu.js')
if (process.argv.includes('--endurance-only')) (await import('./endurance.qemu.js')).runEndurance(issue)
if (suite('pc')) (await import('./pc.qemu.js')).checkProjects(issue)
if (suite('connect')) (await import('./connectivity.qemu.js')).checkAdapters(issue)
if (process.argv.includes('--reel-only') || process.argv.includes('--multi-gib'))
  await import('./reel.qemu.js')
