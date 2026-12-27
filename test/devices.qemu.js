import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { machine } from '../src/qemu.js'
import { build } from '../src/build.js'
import { example, scratch } from './support.js'
import { openVM } from './ovmf.js'

for (const network of ['none', 'nat'])
  test(
    'OVMF · only confirmed hardware reports are saved, with driver availability · ' + network,
    async (t) => {
      const project = await scratch(t)
      await fs.copyFile(path.join(example('devices'), 'App.vue'), path.join(project, 'App.vue'))
      const { iso } = await build(project)
      // The only writable medium is this disposable copy of the test ISO.
      const source = path.join(project, 'test-stick.img')
      await fs.copyFile(iso, source)
      const vm = machine(source, ['-display', 'none', '-qmp', 'stdio', '-monitor', 'none'], 'usb', network)
      const stick = vm.args.findIndex((a) => a.endsWith('id=stick'))
      assert.ok(stick > 0)
      vm.args[stick] = vm.args[stick].replace('readonly=on', 'readonly=off')
      const { keys, capture, sound } = await openVM(t, vm, {
        name: 'devices-' + network,
        media: 'usb',
        project,
        pointing: 'hda',
        background: 0x10232c
      })
      await keys('f7')
      await capture('devices-confirm-' + network)
      await keys('f8')
      await capture('devices-probe-' + network)
      // The driver check also cancels the previous confirmation.
      await keys('f7')
      assert.ok(!(await fs.readFile(source)).includes('VUEFI001TXT'))
      await keys('f7', 'f7', 'f7')
      await capture(network === 'none' ? 'devices-written' : 'devices-network-written')
      await sound()
      const disk = await fs.readFile(source)
      for (const name of ['VUEFI001TXT', 'VUEFI002TXT']) assert.ok(disk.includes(name), name)
      assert.ok(!disk.includes('VUEFI003TXT'))
      const start = disk.indexOf('VueFI hardware report')
      assert.ok(start !== -1)
      const report = disk.toString('ascii', start, disk.indexOf(0, start))
      t.diagnostic(report.replaceAll('\r\n', ' · '))
      assert.match(report, /Audio status: Ready/)
      assert.match(report, /UEFI Audio I\/O: absent/)
      assert.match(report, /Wi-Fi 2: absent/)
      assert.match(report, /Supplicant: absent/)
      for (const protocol of ['Simple Network', 'Managed Network Service Binding'])
        assert.ok(report.includes(protocol + (network === 'nat' ? ': present' : ': absent')), protocol)
      assert.doesNotMatch(report, /SSID|MAC address|password|https?:|@/i)
      assert.match(report, /HD Audio 8086:2668 class=040300/)
      assert.match(report, /PCM stereo 16-bit Hz=48000/)
      assert.ok(disk.includes(report, start + report.length))
    }
  )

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
      const finished = await until((f) => !highlighted(f), 'test ends')
      assert.ok(finished.rgb.includes(0x7ee0c1), 'controller reported real progress')
      if (key === 'b') await capture('test-transfer-' + pointing, finished)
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

test('OVMF · a USB speaker is detected but never advertised when isochronous I/O is unavailable', async (t) => {
  const source = (await fs.readFile(path.join(example('audio-test'), 'App.vue'), 'utf8')).replace(
    '</article>',
    `
 <div v-if="!sound.available && sound.status === 'No PCI audio controller' && sound.testTransferMs === -1 && sound.usbStatus === 'USB audio needs isochronous I/O'" style="width:60px;height:7px;background:#b87e21" />
 </article>`
  )
  const project = await scratch(t, source)
  const { iso } = await build(project)
  const vm = machine(iso, ['-display', 'none', '-qmp', 'stdio', '-monitor', 'none'], 'usb')
  vm.args.push('-audiodev', 'none,id=silent', '-device', 'usb-audio,audiodev=silent,id=headset')
  const { screen, keys, shot, capture, command, until } = await openVM(t, vm, {
    name: 'usb-audio',
    media: 'usb',
    project,
    background: 0x131d25
  })
  const detected = (f) => f.rgb.includes(0xb87e21)
  assert.ok(detected(screen), 'USB Audio was not diagnosed')
  await keys('f5')
  await capture('usb-audio-repeat', await shot())
  assert.ok(detected(await shot()))
  await command('device_del', { id: 'headset' })
  await keys('f5')
  await capture('usb-removed', await until((f) => !detected(f), 'headset removal'))
})
