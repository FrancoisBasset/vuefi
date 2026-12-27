import test from 'node:test'
import fs from 'node:fs/promises'
import path from 'node:path'
import { randomBytes } from 'node:crypto'
import http from 'node:http'
import assert from 'node:assert/strict'
import { example, scratch } from './support.js'
import { listen, press } from './net-fixture.js'
import { machine } from '../src/qemu.js'
import { build } from '../src/build.js'
import { openVM } from './ovmf.js'

test(
  'OVMF · confirmation, cancelled writes and two distinct files on a disposable FAT volume',
  { timeout: 140000 },
  async (t) => {
    const log = [],
      files = [randomBytes(1024 * 1024 + 53), randomBytes(1024 * 1024 + 71)]
    let round = 0
    const base = await listen(
      t,
      http.createServer((req, res) => {
        log.push(req.method)
        const data = files[round === 2 ? 1 : 0]
        res.writeHead(200, {
          'Content-Length': data.length,
          'Content-Type': 'application/octet-stream',
          ETag: '"file' + round + '"'
        })
        if (req.method === 'HEAD') return res.end()
        if (!round) return res.write(data.subarray(0, 125000))
        res.end(data)
      })
    )
    const source = (await fs.readFile(path.join(example('downloads'), 'App.vue'), 'utf8'))
      .replace('http://10.0.2.2:8181/cove.mp4', base + '/file')
      .replace(
        '</article>',
        `
      <div v-if="transfer.ready" style="background:#457c8a;width:40px;height:7px"/>
      <div v-if="transfer.active && transfer.receivedKiB>0" style="background:#f56377;width:40px;height:7px"/>
      <div v-if="transfer.status==='cancelled'" style="background:#6e53c3;width:40px;height:7px"/>
    </article>`
      )
    const project = await scratch(t, source)
    await fs.writeFile(
      path.join(project, 'vuefi.config.json'),
      JSON.stringify({
        network: {
          timeout: 20000,
          dhcp: false,
          ip: '10.0.2.35',
          netmask: '255.255.255.0',
          gateway: '10.0.2.2',
          dns: '10.0.2.3'
        }
      })
    )
    const { iso } = await build(project)
    const copy = path.join(project, 'temporary.img')
    await fs.copyFile(iso, copy)
    const vm = machine(copy, ['-display', 'none', '-qmp', 'stdio', '-monitor', 'none'], 'usb', 'nat')
    const stick = vm.args.findIndex((a) => a.endsWith('id=stick'))
    assert.ok(stick > 0)
    vm.args[stick] = vm.args[stick].replace('readonly=on', 'readonly=off')
    const view = await openVM(t, vm, {
      name: 'downloads',
      background: 0x102127,
      media: 'usb',
      pointing: 'hda',
      project
    })
    async function check(color, name) {
      try {
        return await view.until((f) => f.rgb.includes(color), name)
      } catch (e) {
        t.diagnostic(JSON.stringify(log))
        await view.capture('downloads-failed')
        throw e
      }
    }
    for (round = 0; round < 3; round++) {
      await press(view, 'inspect')
      await check(0x457c8a, 'metadata')
      await view.keys('f7')
      const confirm = await check(0xffcf80, 'confirmation')
      if (!round) await view.capture('downloads-confirm', confirm)
      assert.equal(log.at(-1), 'HEAD', 'GET starts only after confirmation')
      await view.keys('f7')
      if (!round) {
        await check(0xf56377, 'partial file')
        await press(view, 'stop')
        await check(0x6e53c3, 'cancelled')
      } else await view.capture('downloads-saved', await check(0x95f7be, 'file saved'))
    }
    await view.sound()
    assert.deepEqual(log, ['HEAD', 'GET', 'HEAD', 'GET', 'HEAD', 'GET'])
    const disk = await fs.readFile(copy)
    for (const name of ['VFD00001BIN', 'VFD00002BIN']) assert.ok(disk.includes(name), name)
    assert.ok(!disk.includes('VFD00003BIN'))
    assert.ok(!disk.includes('VFD00001TMP'))
    for (const payload of files) assert.ok(disk.includes(payload), 'all bytes of the downloaded file')
  }
)
