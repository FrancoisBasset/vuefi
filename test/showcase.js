// Run against the exact release artifact, including the files on its ESP.
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import test from 'node:test'
import { inspectEFI } from '../src/build.js'
import { machine } from '../src/qemu.js'
import { templates } from '../src/scaffold.js'
import { showcase } from '../tools/gallery.js'
import { openVM, waitForFrame } from './ovmf.js'

const apps = [
  ['widgets', 0xe4e9e9],
  ['cinema', 0x0e1625],
  ['audio', 0x101515],
  ['library', 0x10191f],
  ['viewer', 0x191923],
  ['sketch', 0xe8e7df],
  ['lantern', 0x0c1525],
  ['departure', 0x101b32],
  ['pulse', 0x081424],
  ['motion', 0xe6e8ed],
  ['orbits', 0x091428],
  ['editor', 0xe6e5de],
  ['forms', 0xe9eff3],
  ['fieldbook', 0xf5f2e9],
  ['setup', 0x0c1525],
  ['minimal', 0xffffff],
  ['hello', 0xeef4f1],
  ['counter', 0x0c101a],
  ['dashboard', 0x101520],
  ['calculator', 0x171922],
  ['explorer', 0x0b1518],
  ['diagnostics', 0x101520],
  ['game', 0x19172a],
  ['boot', 0x101725],
  ['devices', 0x10232c],
  ['audio-test', 0x131d25],
  ['large-video', 0x121c24],
  ['network', 0x101e29],
  ['wifi', 0x101f26],
  ['http-client', 0x101927],
  ['weather', 0x10233d],
  ['remote-gallery', 0x101e23],
  ['streaming', 0x161623],
  ['radio', 0x171f23],
  ['downloads', 0x102127],
  ['connected-dashboard', 0xf3f4ed],
  ['usb-network', 0xeef3f6],
  ['tailwind', 0xf0f5f4],
  ['tw-wifi', 0x0d1928],
  ['tw-calculator', 0x191629],
  ['tw-explorer', 0xf2f4f8],
  ['tw-boot', 0x11182b],
  ['tw-gallery', 0xf6f1e7],
  ['tw-player', 0x10131b],
  ['router', 0xf5f4ec],
  ['three', 0x0d131b],
  ['studio', 0x10181b],
  ['testcard', 0xe6e5dc]
]
const dist = path.join(showcase, 'dist')
const efi = path.join(dist, 'EFI')
const background = 0x0e1420

test('Showcase · every starter and companion is a native image', async () => {
  assert.deepEqual(apps.map(([name]) => name).sort(), [...templates.keys()].sort())
  for (const name of [...templates.keys(), 'Monitor', 'Signal', 'Cabin', 'Display', 'TwStatus', 'TwColors'])
    inspectEFI(await fs.readFile(path.join(efi, name + '.efi')))
  inspectEFI(await fs.readFile(path.join(efi, 'BOOT', 'BOOTX64.EFI')))
  const files = await fs.readdir(efi)
  assert.ok(
    files.includes('COVE.MP4') &&
      files.includes('AURORA.GIF') &&
      files.includes('ISLE.BMP') &&
      files.includes('TIDE.WAV') &&
      files.some((n) => /^FLIGHT_\w+\.VFM$/.test(n))
  )
})

test('OVMF · start and return from every app on the same USB image', { timeout: 300000 }, async (t) => {
  const vm = machine(
    path.join(dist, 'showcase.iso'),
    [
      '-display',
      'none',
      '-qmp',
      'stdio',
      '-monitor',
      'none',
      '-device',
      'AC97,audiodev=out',
      '-audiodev',
      'none,id=out'
    ],
    'usb'
  )
  const { ui, keys, until, capture, shot } = await openVM(t, vm, {
    name: 'showcase',
    background,
    media: 'usb',
    project: showcase
  })
  await capture('showcase-usb', await waitForFrame(shot, ui))
  for (const [index, [name, color]] of apps.entries()) {
    if (name === 'studio') await keys('f4')
    else if (name === 'testcard') await keys('f5')
    else if (index >= 44) {
      if (index === 44) await keys('f9')
      await keys(String(index - 43))
    } else if (index >= 37) {
      if (index === 37) await keys('f8')
      await keys(String(index - 36))
    } else {
      if (index % 8 === 0) await keys('f' + ((index < 24 ? 1 : 3) + Math.floor(index / 8)))
      await keys(String(1 + (index % 8)))
    }
    const frame = await until((f) => f.rgb[0] === color, 'startup of ' + name)
    await capture('app-' + name, frame)
    await keys('esc')
    await until((f) => f.rgb[0] === background, 'return from ' + name)
    t.diagnostic('Opened and closed ' + name)
  }
})
