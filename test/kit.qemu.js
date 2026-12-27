// Boot the downloadable ISO and then the standalone EFI in an empty
// volume. Only the expected preview is rebuilt from the checkout.
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import test from 'node:test'
import { inspectEFI } from '../src/build.js'
import { machine } from '../src/qemu.js'
import { openVM } from './ovmf.js'
import { example, scratch } from './support.js'
import { testStudio, testSignal, testSilent } from './players.js'

if (process.argv.length !== 3) throw new Error('Use npm run test:kit -- ./kit')
const dir = path.resolve(process.argv[2])
for (const name of ['testcard', 'studio', 'devices', 'audio-test']) {
  for (const media of ['cdrom', 'folder']) {
    const title = name + (media === 'folder' ? '.efi' : '.iso')
    test('Boot the exported ' + title, { timeout: 150000 }, async (t) => {
      const efi = await fs.readFile(path.join(dir, name + '.efi'))
      inspectEFI(efi)
      let target
      if (media === 'folder') {
        target = await scratch(t)
        const boot = path.join(target, 'EFI', 'BOOT')
        await fs.mkdir(boot, { recursive: true })
        await fs.writeFile(path.join(boot, 'BOOTX64.EFI'), efi)
      } else {
        target = path.join(dir, title)
        assert.ok((await fs.readFile(target)).includes(efi), 'Standalone and ISO payloads must agree')
      }
      const studio = name === 'studio'
      const silent = !studio && media === 'folder'
      const vm = machine(target, ['-display', 'none', '-qmp', 'stdio', '-monitor', 'none'], media)
      const app = await openVM(t, vm, {
        name: 'kit-' + name,
        project: example(name),
        background: { studio: 0x10181b, testcard: 0xe6e5dc, devices: 0x10232c, 'audio-test': 0x131d25 }[name],
        media,
        pointing: silent ? 'tablet' : 'hda'
      })
      if (name === 'devices') await app.keys('f5', 'right', 'left')
      else if (name === 'audio-test') {
        await app.keys('b')
        if (!silent)
          await app.until(({ rgb }) => rgb.reduce((n, c) => n + (c === 0x9de5d1), 0) > 30000, 'stereo tone')
      } else if (studio) await testStudio(app)
      else if (silent) await testSilent(app)
      else await testSignal(t, app)
    })
  }
}
