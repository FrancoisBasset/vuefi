import fs from 'node:fs/promises'
import path from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import { machine } from '../src/qemu.js'
import { build } from '../src/build.js'
import { scratch } from './support.js'
import { makeLongMovie, makeLargeFilm } from './large-film.js'
import { openVM } from './ovmf.js'
import { setTimeout as delay } from 'node:timers/promises'

test(
  'OVMF · cross the 4 GiB boundary on a FAT32 USB image and its optical view',
  { timeout: 300000 },
  async (t) => {
    const project = await scratch(t)
    const size = 2 ** 32 + 425000
    await makeLargeFilm(project, size)
    const { iso, assets, isoBytes } = await build(project)
    assert.ok(isoBytes > size)
    assert.equal(assets.length, 6)
    assert.ok(assets.at(-1).endsWith('.VFS'))
    assert.equal((await fs.stat(assets[4])).size, 425000)
    for (const media of ['usb', 'cdrom']) {
      await t.test(media, async (t) => {
        const vm = machine(iso, ['-display', 'none', '-qmp', 'stdio', '-monitor', 'none'], media)
        const { ui, keys, until, capture, sound, screen } = await openVM(t, vm, {
          name: 'large',
          background: 0x102336,
          media,
          project,
          pointing: 'hda'
        })
        assert.ok(!screen.rgb.includes(0xfa3121))
        assert.equal(ui.id('info').text, '0 / 288 · 12000 ms')
        await keys('s')
        const later = await until(({ rgb }) => rgb.includes(0xeecc45), 'frame 216 after the boundary')
        await capture('large-seek-' + media, later)
        await keys('a')
        await until(({ rgb }) => rgb.includes(0x61d9af), 'frame 24 before the boundary')
        await keys('b')
        await until(({ rgb }) => rgb.includes(0x4087f9), 'playing both tracks')
        await delay(800)
        const wav = await sound()
        let nonzero = 0
        for (let i = wav.indexOf('data') + 8; i + 3 < wav.length; i += 4)
          if (Math.abs(wav.readInt16LE(i)) > 30) nonzero++
        assert.ok(nonzero > 5000, 'AAC produced audible PCM samples')
      })
    }
  }
)

test(
  'OVMF · jump to the isolated test tone at 1:05:00 and the last picture after two hours',
  { timeout: 150000 },
  async (t) => {
    const project = await scratch(t)
    await makeLongMovie(project)
    const { iso } = await build(project)
    const vm = machine(iso, ['-display', 'none', '-qmp', 'stdio', '-monitor', 'none'], 'usb')
    const { keys, until, capture, sound } = await openVM(t, vm, {
      name: 'two-hours',
      background: 0x102336,
      media: 'usb',
      project,
      pointing: 'hda'
    })
    await keys('s')
    const tone = await until(({ rgb }) => rgb.includes(0xeecc45), 'seek to 1:05:00')
    await capture('two-hours-tone', tone)
    await delay(1200)
    await keys('e')
    const final = await until(({ rgb }) => rgb.includes(0x61d9af), 'end of video')
    await capture('two-hours-end', final)
    const { measuredTone } = await import('./film.js')
    const wav = await sound()
    const hz = measuredTone(wav)
    t.diagnostic('Tone after 3900 seconds · ' + hz.toFixed(2) + ' Hz')
    assert.ok(Math.abs(hz - 600) < 4)
  }
)
