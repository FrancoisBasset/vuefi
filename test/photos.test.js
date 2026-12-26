import fs from 'node:fs/promises'
import path from 'node:path'
import { createHash } from 'node:crypto'
import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from '../src/build.js'
import { simulate, scratch, root } from './support.js'
import { makePhotos } from './photos.js'

test('photo decoders, notices and runtime storage are optional', async (t) => {
  const dir = await scratch(t, '<template><main>Quiet</main></template>')
  const vendor = path.join(root, 'runtime', 'vendor')
  const license = await fs.readFile(path.join(vendor, 'LICENSE-MIT'))
  const code = await fs.readFile(path.join(vendor, 'wuffs-v0.4.c'))
  assert.equal(
    createHash('sha256').update(code).digest('hex'),
    '5b2475dcc2488cace29dc9e62d94b509c2176b8a5e0529387c8c4d369784ad6b'
  )
  const basic = await build(dir, { write: false, iso: false })
  assert.equal(basic.data.includes(license), false)
  assert.equal(basic.data.includes(Buffer.from('Invalid or unsupported PNG', 'utf16le')), false)
  const { png, jpeg } = await makePhotos(dir)
  for (const image of [png, jpeg]) assert.ok(image.length > 131072)
  const { iso, data, assets } = await build(dir)
  assert.ok(data.includes(license))
  assert.equal(assets.length, 6)
  const disk = await fs.readFile(iso)
  for (const bytes of [jpeg, png, Buffer.from('CHART.JPEG;1'), Buffer.from('CHART.JPEG', 'utf16le')])
    assert.ok(disk.includes(bytes))
})

test('native PNG and JPEG stream across window boundaries and recover after errors', async (t) => {
  const dir = await scratch(t)
  const { data: chart } = await makePhotos(dir)
  const { data } = await build(dir, { preview: true })
  assert.deepEqual(WebAssembly.Module.imports(await WebAssembly.compile(data)), [])
  const ui = await simulate(data, 800, 600)
  const status = (text) => assert.ok(ui.find(text), ui.texts().join(' '))
  const { x, y } = ui.id('photo')
  const color = (i, j) => ui.rgb[(y + j) * 800 + x + i] & 0xffffff
  function checkChart() {
    for (let j = 0; j < chart.height; j++)
      for (let i = 0; i < chart.width; i++) {
        const expected = chart.data.readUInt32BE((j * chart.width + i) * 4)
        assert.equal(color(i, j), expected & 255 ? expected >>> 8 : 0x224466)
      }
  }
  status('OK / 1 / 0 / 432 x 252')
  checkChart()
  ui.click('chart.jpeg')
  status('OK / 2 / 0 / 432 x 252')
  for (const [index, c] of [0xdc3028, 0x159631, 0x1122dd, 0].entries()) {
    const actual = color(96 * index + 24, 24)
    for (const shift of [0, 8, 16]) assert.ok(Math.abs(((actual >> shift) & 255) - ((c >> shift) & 255)) <= 4)
  }
  let failures = 0
  for (const [file, message] of [
    ['bad.png', 'Invalid or unsupported PNG'],
    ['bad.jpg', 'Invalid or unsupported JPEG'],
    ['large.png', 'Image dimensions too large'],
    ['wrong.png', 'Invalid or unsupported PNG']
  ]) {
    ui.click(file)
    status(`${message} / 2 / ${++failures} / 0 x 0`)
    assert.equal(color(14, 14), 0x224466)
    ui.click(file)
    status(`${message} / 2 / ${failures} / 0 x 0`)
  }
  ui.click('chart.png')
  checkChart()
  ui.click('Show or hide')
  ui.click('Show or hide')
  status('OK / 4 / 4 / 432 x 252')
  checkChart()
})
