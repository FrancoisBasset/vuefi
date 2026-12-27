import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { machine } from '../src/qemu.js'
import { build } from '../src/build.js'
import { example, scratch } from './support.js'
import { openVM } from './ovmf.js'

test('OVMF · hardware report is written only on confirmation and never replaces an existing report', async (t) => {
  const project = await scratch(t)
  await fs.copyFile(path.join(example('devices'), 'App.vue'), path.join(project, 'App.vue'))
  const { iso } = await build(project)
  // The only writable medium is this disposable copy of the test ISO.
  const source = path.join(project, 'test-stick.img')
  await fs.copyFile(iso, source)
  const vm = machine(source, ['-display', 'none', '-qmp', 'stdio', '-monitor', 'none'], 'usb')
  const stick = vm.args.findIndex((a) => a.endsWith('id=stick'))
  assert.ok(stick > 0)
  vm.args[stick] = vm.args[stick].replace('readonly=on', 'readonly=off')
  const { keys, capture, sound } = await openVM(t, vm, {
    name: 'devices',
    media: 'usb',
    project,
    pointing: 'hda',
    background: 0x10232c
  })
  await keys('f7')
  await capture('devices-confirm')
  assert.ok(!(await fs.readFile(source)).includes('VUEFI001TXT'))
  await keys('f7', 'f7', 'f7')
  await capture('devices-written')
  await sound()
  const disk = await fs.readFile(source)
  for (const name of ['VUEFI001TXT', 'VUEFI002TXT']) assert.ok(disk.includes(name), name)
  assert.ok(!disk.includes('VUEFI003TXT'))
  const start = disk.indexOf('VueFI hardware report')
  assert.ok(start !== -1)
  const report = disk.toString('ascii', start, disk.indexOf(0, start))
  assert.match(report, /HD Audio 8086:2668 class=040300/)
  assert.match(report, /PCM stereo 16-bit Hz=48000/)
  assert.ok(disk.includes(report, start + report.length))
})

for (const pointing of ['hda', 'audio'])
  test('OVMF · sound check routes the test tone to each channel through ' + pointing, async (t) => {
    const project = await scratch(t)
    await fs.copyFile(path.join(example('audio-test'), 'App.vue'), path.join(project, 'App.vue'))
    const { iso } = await build(project)
    const vm = machine(iso, ['-display', 'none', '-qmp', 'stdio', '-monitor', 'none'], 'usb')
    const { keys, capture, sound, until } = await openVM(t, vm, {
      name: 'audio-test-' + pointing,
      media: 'usb',
      project,
      pointing,
      background: 0x131d25
    })
    const highlighted = ({ rgb }) => {
      let count = 0
      for (const c of rgb) if (c === 0x9de5d1) count++
      return count > 18000
    }
    for (const key of ['l', 'r', 'b']) {
      await keys(key)
      const frame = await until(highlighted, 'test starts')
      if (key === 'l') await capture('test-left-' + pointing, frame)
      await until((f) => !highlighted(f), 'test ends')
      if (key === 'r') await keys('f5')
    }
    const wav = await sound()
    const counts = [0, 0, 0, 0]
    for (let i = wav.indexOf('data') + 8; i + 3 < wav.length; i += 4) {
      const l = Math.abs(wav.readInt16LE(i)) > 50,
        r = Math.abs(wav.readInt16LE(i + 2)) > 50
      counts[Number(l) + Number(r) * 2]++
    }
    t.diagnostic('Left / right / stereo frames · ' + counts.slice(1).join(' / '))
    for (const frames of counts.slice(1)) assert.ok(frames > 10000, 'expected at least 200 ms of signal')
  })
