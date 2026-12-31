// Boot an actual, newly generated pc-kit. The only network interfaces
// visible to the guest are emulated Virtio and USB RNDIS. Do not start
// a remote demo request or supply a private Wi-Fi profile in this test.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { isoName } from '../src/media/name.js'
import { inspectEFI } from '../src/build.js'
import { machine } from '../src/qemu.js'
import { openVM } from './ovmf.js'

if (!process.argv[2]) throw new Error('Provide a built pc-kit project, e.g. npm run test:pc -- my-stick.')
const project = path.resolve(process.argv[2])
const dist = path.join(project, 'dist')
const efi = path.join(dist, 'EFI')
const modes = ['ethernet', 'wifi', 'usb']
const main = 0x101923

test('PC Kit · all launcher targets are native, with the selected adapter and no credential file', async () => {
  const text = await fs.readFile(path.join(project, 'App.vue'), 'utf8')
  const targets = [...text.matchAll(/uefi\.launch\('\/EFI\/([\w-]+\.efi)'\)/g)].map((m) => m[1]).sort()
  const files = await fs.readdir(efi)
  assert.equal(targets.length, 15)
  const { network: defaults } = JSON.parse(await fs.readFile(path.join(project, 'vuefi.config.json')))
  const intel = defaults.driver === 'intel9560'
  const applications = files.filter((f) => /\.efi$/i.test(f) && f !== 'IWM9560.EFI')
  assert.deepEqual(applications.sort(), targets)
  assert.equal(files.includes('IWM9560.EFI'), intel)
  assert.equal(files.includes('IWM9.UC'), intel)
  if (intel) inspectEFI(await fs.readFile(path.join(efi, 'IWM9560.EFI')), 11)
  assert.ok(!files.some((f) => /^wifi\.cfg$/i.test(f)))
  for (const name of [...targets, 'BOOT/BOOTX64.EFI']) inspectEFI(await fs.readFile(path.join(efi, name)))
  for (const mode of modes) {
    for (const tool of ['http', 'video', 'radio']) {
      const config = path.join(project, 'apps', mode + '-' + tool, 'vuefi.config.json')
      const { network } = JSON.parse(await fs.readFile(config, 'utf8'))
      assert.equal(network.preferredInterface, mode)
      assert.equal(network.driver, mode === 'wifi' && intel ? 'intel9560' : undefined)
      if (mode === 'wifi') assert.equal(network.wifi.password, '${WIFI_PASSWORD}')
      else assert.equal(network.wifi, undefined)
    }
  }
})

test(
  'PC Kit · run all three local tools and four apps for each interface in one boot',
  { timeout: 300000 },
  async (t) => {
    const vm = machine(
      path.join(dist, await isoName(project)),
      ['-display', 'none', '-qmp', 'stdio', '-monitor', 'none'],
      'usb',
      'nat',
      'both'
    )
    const { keys, capture, until, ui } = await openVM(t, vm, {
      project,
      name: 'pc-kit',
      media: 'usb',
      pointing: 'hda',
      foreground: 0xf3f6fa,
      background: main
    })
    async function visit(key, color, tag) {
      await keys(String(key))
      const f = await until((f) => f.rgb[0] === color, 'open ' + tag)
      await capture('pc-' + tag, f)
      await keys('esc')
      await until((f) => f.rgb[0] === main, 'return from ' + tag)
      t.diagnostic('Opened and closed ' + tag)
    }
    await visit(1, 0x10232c, 'devices')
    await visit(2, 0x131d25, 'audio')
    await visit(3, 0x121c24, 'large-video')
    for (const [index, mode] of modes.entries()) {
      await keys('f' + (index + 1))
      const tab = ui.id('mode' + index)
      const page = await until((f) => f.rgb[(tab.y + 8) * f.w + tab.x + 10] === 0x85e5c4, 'select ' + mode)
      await capture('pc-tab-' + mode, page)
      await visit(4, [0x101e29, 0x101f26, 0xeef3f6][index], mode)
      await visit(5, 0x101927, mode + '-http')
      await visit(6, 0x161623, mode + '-video')
      await visit(7, 0x171f23, mode + '-radio')
    }
  }
)
