import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import { machine } from '../src/qemu.js'
import { example, scratch } from './support.js'
import { openVM } from './ovmf.js'
import { buildFixture } from './firmware-fixture.js'

for (const pointing of ['ich9', 'hda'])
  test(
    'OVMF · audio output with the external AudioDxe driver already active · ' + pointing,
    { timeout: 100000 },
    async (t) => {
      const bytes = await fs.readFile(process.argv[2])
      assert.equal(
        createHash('sha256').update(bytes).digest('hex'),
        'bda19da04ac380cde3e1a2c0e09a3edef21fde876cb2018f1214c0a0efc53418',
        'Use the x64 AudioDxe.efi from OpenCorePkg 1.0.8 RELEASE'
      )
      const source = (await fs.readFile(path.join(example('audio-test'), 'App.vue'), 'utf8'))
        .replace(
          '<script setup>',
          '<script setup>\nconst track=ref(null)\nconst wav=ref("\\\\EFI\\\\TEST.WAV")'
        )
        .replace('<main', '<main @keydown.t="track.value.play()" @keydown.s="track.value.stop()"')
        .replace(
          '</article>',
          `
 <audio ref="track" :file="wav" formats="wav" loop />
 <div v-if="uefi.audioDevice==='UEFI Audio I/O'" style="width:48px;height:7px;background:#a4f5c2"/>
 <div v-if="sound.testing" style="width:48px;height:7px;background:#dc0231"/>
 </article>`
        )
      const project = await scratch(t, source)
      await fs.writeFile(
        path.join(project, 'driver.h'),
        'static const u8 driver_bytes[]={' + bytes.join(',') + '};'
      )
      await buildFixture(project, 'audioio')
      await fs.copyFile(
        path.join(example('testcard'), 'tone.wav'),
        path.join(project, 'disk', 'EFI', 'TEST.WAV')
      )
      const args = ['-display', 'none', '-qmp', 'stdio', '-monitor', 'none']
      const vm = machine(path.join(project, 'disk'), args, 'folder')
      const { screen, keys, until, capture, sound } = await openVM(t, vm, {
        name: 'audioio-' + pointing,
        background: 0x131d25,
        media: 'folder',
        project,
        pointing
      })
      assert.ok(screen.rgb.includes(0xa4f5c2), 'UEFI Audio I/O provider was not selected')
      for (const key of ['l', 'r', 'b']) {
        await keys(key)
        const frame = await until((f) => f.rgb.includes(0xdc0231), 'test starts')
        await capture('audioio-' + pointing + '-' + key, frame)
        assert.ok(frame.rgb.includes(0xa4f5c2), 'driver failure during playback')
        await until((f) => !f.rgb.includes(0xdc0231), 'test ends')
        if (key === 'r') await keys('f5')
      }
      await keys('t')
      await delay(4850)
      await keys('s')
      const wav = await sound()
      if (process.env.VUEFI_CAPTURE_DIR)
        await fs.writeFile(path.join(process.env.VUEFI_CAPTURE_DIR, 'audioio-' + pointing + '.wav'), wav)
      const counts = [0, 0, 0, 0]
      for (let i = wav.indexOf('data') + 8; i + 3 < wav.length; i += 4) {
        const l = Math.abs(wav.readInt16LE(i)) > 30,
          r = Math.abs(wav.readInt16LE(i + 2)) > 30
        counts[Number(l) + Number(r) * 2]++
      }
      t.diagnostic('Left / right / stereo frames · ' + counts.slice(1).join(' / '))
      for (const frames of counts.slice(1, 3)) assert.ok(frames > 22000, 'expected at least 450 ms of signal')
      assert.ok(counts[3] > 214000, 'expected test signal and sustained stereo across handoffs')
    }
  )
