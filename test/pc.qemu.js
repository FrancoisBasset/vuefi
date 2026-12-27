// Exercise a project created through the public CLI. Only the access point
// association is simulated. The USB case uses a stock, packaged ISO.
import test from 'node:test'
import fs from 'node:fs/promises'
import path from 'node:path'
import https from 'node:https'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { root, scratch } from './support.js'
import { buildFixture } from './firmware-fixture.js'
import { machine } from '../src/qemu.js'
import { openVM } from './ovmf.js'
import { listen, press } from './net-fixture.js'
import { makeLargeFilm } from './large-film.js'

function cli(cwd, ...args) {
  return promisify(execFile)(process.execPath, [path.join(root, 'bin/vuefi.js'), ...args], {
    cwd,
    timeout: 140000,
    env: { ...process.env, CI: 'true' }
  })
}
async function create(t, adapter, starter, ca, patch) {
  const parent = await scratch(t)
  await cli(parent, 'new', 'sample', '-t', starter, '--network', adapter)
  const project = path.join(parent, 'sample')
  const settings = path.join(project, 'vuefi.config.json')
  const config = JSON.parse(await fs.readFile(settings, 'utf8'))
  assert.equal(config.network.preferredInterface, adapter)
  config.network.ca = 'ca.pem'
  await fs.writeFile(settings, JSON.stringify(config))
  await fs.writeFile(path.join(project, 'ca.pem'), ca)
  const component = path.join(project, 'App.vue')
  await fs.writeFile(component, patch(await fs.readFile(component, 'utf8')))
  return project
}
async function mark(vm, tag, color) {
  const frame = await vm.until((f) => f.rgb.includes(color) || f.rgb.includes(0xdecade), tag)
  await vm.capture(tag, frame)
  assert.ok(frame.rgb.includes(color), tag)
}
export function checkProjects(issue) {
  const args = ['-display', 'none', '-qmp', 'stdio', '-monitor', 'none']
  test(
    'CLI + OVMF · a Wi-Fi profile connects HTTP client and fetches JSON with verified HTTPS',
    { timeout: 150000 },
    async (t) => {
      const certs = await issue(t)
      const log = []
      const base = await listen(
        t,
        https.createServer(certs.main, (req, res) => {
          log.push([req.method, req.url, req.headers.accept, req.socket.getProtocol()])
          res.writeHead(200, { 'Content-Type': 'application/json' }).end('{"message":"Connected over HTTPS"}')
        })
      )
      const project = await create(t, 'wifi', 'http-client', certs.ca, (source) =>
        source.replace('http://10.0.2.2:8181', base.replace('http:', 'https:')).replace(
          '</article>',
          `
     <div v-if="network.connected && network.interface==='wifi' && network.ssid==='Beacon'" style="width:28px;height:7px;background:#a4f5c2" />
     <div v-if="reply==='Connected over HTTPS'" style="width:28px;height:7px;background:#a2e8ff" />
     <div v-if="error!=='' || network.error!==''" style="width:28px;height:7px;background:#decade" />
    </article>`
        )
      )
      await fs.writeFile(path.join(project, '.env'), 'WIFI_SSID=Beacon\nWIFI_PASSWORD=test-token!\n', {
        mode: 0o600
      })
      await cli(project, 'network', '--prepare')
      await buildFixture(project, 'wifi')
      const disk = path.join(project, 'disk')
      await fs.copyFile(path.join(project, '.vuefi/WIFI.CFG'), path.join(disk, 'EFI/WIFI.CFG'))
      const vm = await openVM(t, machine(disk, args, 'folder', 'nat'), {
        name: 'client-wifi',
        media: 'folder',
        project,
        background: 0x101927
      })
      await mark(vm, 'client-wifi-ready', 0xa4f5c2)
      assert.deepEqual(log, [])
      await press(vm, 'send')
      await mark(vm, 'client-wifi-reply', 0xa2e8ff)
      assert.deepEqual(log, [['GET', '/status', 'application/json', 'TLSv1.3']])
    }
  )
  test(
    'CLI + OVMF · RNDIS streams and seeks across 4 GiB over verified HTTPS with HDA audio',
    { timeout: 230000 },
    async (t) => {
      const certs = await issue(t)
      const size = 2 ** 32 + 425000
      const source = await fs.open(await makeLargeFilm(await scratch(t), size), 'r')
      t.after(() => source.close())
      const log = []
      const base = await listen(
        t,
        https.createServer(certs.main, async (req, res) => {
          const range = /^bytes=(\d+)-(\d+)$/.exec(req.headers.range)
          if (!range || req.method !== 'GET' || req.url !== '/wide.mp4') return res.writeHead(400).end()
          const start = Number(range[1]),
            end = Math.min(size - 1, Number(range[2]))
          if (start > end || end - start >= 4 * 1024 ** 2) return res.writeHead(416).end()
          log.push([start, end, req.headers['if-range'], req.socket.getProtocol()])
          const data = Buffer.alloc(end - start + 1)
          await source.read(data, 0, data.length, start)
          res.writeHead(206, {
            'Content-Type': 'video/mp4',
            'Content-Range': `bytes ${start}-${end}/${size}`,
            'Content-Length': data.length,
            ETag: '"original"'
          })
          res.end(data)
        })
      )
      const project = await create(t, 'usb', 'streaming', certs.ca, (app) =>
        app
          .replace('http://10.0.2.2:8181/videos', base.replace('http:', 'https:') + '/wide.mp4')
          .replace('<main>', '<main @keydown.e="film.value.seekMs(9000)">')
          .replace(
            '</article>',
            `
     <div v-if="network.connected && network.interface==='usb' && network.ip==='10.0.2.15'" style="width:28px;height:7px;background:#a4f5c2" />
     <div v-if="url!=='' && film.playing && !film.buffering && film.sizeMiB===4096 && film.currentTimeMs>800 && film.currentTimeMs<7000" style="width:28px;height:7px;background:#a2e8ff"/>
     <div v-if="url!=='' && !film.buffering && film.currentTimeMs>=9000 && film.currentFrame>=216" style="width:28px;height:7px;background:#89b169"/>
     <div v-if="(url!=='' && film.error!=='') || network.error!==''" style="width:28px;height:7px;background:#decade"/>
    </article>`
          )
      )
      await cli(project, 'build')
      const image = path.join(project, 'dist/vuefi.iso')
      const vm = await openVM(t, machine(image, args, 'usb', 'nat', 'usb'), {
        name: 'screening-usb',
        media: 'usb',
        project,
        background: 0x161623,
        pointing: 'hda'
      })
      await mark(vm, 'screening-usb-ready', 0xa4f5c2)
      assert.deepEqual(log, [])
      await press(vm, 'play')
      await mark(vm, 'screening-usb-start', 0xa2e8ff)
      await vm.keys('e')
      await mark(vm, 'screening-usb-seek', 0x89b169)
      const sound = await vm.sound()
      let audible = 0
      for (let i = sound.indexOf('data') + 8; i + 3 < sound.length; i += 4)
        if (Math.abs(sound.readInt16LE(i)) > 50 && Math.abs(sound.readInt16LE(i + 2)) > 50) ++audible
      t.diagnostic(JSON.stringify({ log, audible }))
      assert.ok(audible > 5000)
      assert.ok(log.some(([, end]) => end >= 2 ** 32))
      assert.ok(log.every(([, , tag, tls], i) => tls === 'TLSv1.3' && tag === (i ? '"original"' : undefined)))
      assert.ok(log.length < 10)
    }
  )
}
