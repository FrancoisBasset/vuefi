import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { createISO } from '../src/media/iso.js'
import { isoName } from '../src/media/name.js'
import { build } from '../src/build.js'
import { scratch } from './support.js'
import { efiFiles } from './iso.js'

// Inspect disk structures from their on-disk pointers, without importing
// layout constants or helpers from the writer.
function partition(image) {
  assert.equal(image.readUInt16LE(510), 0xaa55)
  assert.equal(image[450], 0xef)
  const start = image.readUInt32LE(454)
  const sectors = image.readUInt32LE(458)
  assert.equal(start * 512 + sectors * 512, image.length)
  const pvd = 16 * 2048
  assert.equal(image.toString('ascii', pvd + 1, pvd + 6), 'CD001')
  assert.equal(image.readUInt32LE(pvd + 80), image.length / 2048)
  assert.equal(image.readUInt32BE(pvd + 84), image.length / 2048)
  const record = pvd + 2048
  assert.equal(image.toString('ascii', record + 7, record + 30), 'EL TORITO SPECIFICATION')
  const catalog = image.readUInt32LE(record + 71) * 2048
  let sum = 0
  for (let i = 0; i < 32; i += 2) sum += image.readUInt16LE(catalog + i)
  assert.equal(sum & 0xffff, 0)
  assert.equal(image.readUInt16LE(catalog), 0xef01)
  assert.equal(image.readUInt16LE(catalog + 30), 0xaa55)
  assert.equal(image.readUInt16LE(catalog + 32), 0x88)
  assert.equal(image.readUInt16LE(catalog + 38), sectors > 65535 ? 0 : sectors)
  assert.equal(image.readUInt32LE(catalog + 40) * 2048, start * 512)
  const fat = image.subarray(start * 512)
  assert.equal(fat.readUInt16LE(510), 0xaa55)
  assert.equal(fat.readUInt16LE(11), 512)
  assert.equal(fat.readUInt32LE(28), start)
  assert.equal(fat.readUInt16LE(19) || fat.readUInt32LE(32), sectors)
  assert.equal(fat[16], 2)
  const first = fat.readUInt16LE(14) * 512
  const size = fat.readUInt16LE(22) * 512
  assert.ok(fat.subarray(first, first + size).equals(fat.subarray(first + size, first + 2 * size)))
  const data = first + 2 * size + fat.readUInt16LE(17) * 32
  const count = (fat.length - data) / (fat[13] * 512)
  assert.ok(count >= 4085 && count < 65525 && (count + 2) * 2 <= size)
  return fat
}

test('ISO names follow the project, without using package metadata as a path', async (t) => {
  const dir = await scratch(t)
  const file = path.join(dir, 'package.json')
  const fallback = path.basename(dir) + '.iso'
  assert.equal(await isoName(dir), fallback)
  for (const [name, expected] of [
    ['pokemon', 'pokemon.iso'],
    ['@studio/hello-world', 'hello-world.iso'],
    ['Écran 1', 'Écran 1.iso'],
    ['../private/overwritten', fallback],
    ['/tmp/path', fallback],
    ['x\\y', fallback],
    ['.hidden', fallback],
    ['CON', fallback],
    ['x'.repeat(220), fallback],
    [false, fallback]
  ]) {
    await fs.writeFile(file, JSON.stringify({ name }))
    assert.equal(await isoName(dir), expected)
  }
  await fs.writeFile(file, 'not JSON')
  assert.equal(await isoName(dir), fallback)
  if (process.platform !== 'win32') {
    await fs.rename(file, path.join(dir, 'unrelated'))
    await fs.writeFile(path.join(dir, 'unrelated'), '{"name":"unrelated"}')
    await fs.symlink('unrelated', file)
    assert.equal(await isoName(dir), fallback)
  }
})

test('one USB / El Torito partition, two ISO views, multi-block directories and long names', () => {
  const main = Buffer.alloc(4539, 0xab)
  const children = Array.from({ length: 95 }, (_, i) => ({
    name: 'App-' + String(i).padStart(44, '0') + '.efi',
    data: Buffer.alloc(1700 + 51 * i, i)
  }))
  const image = createISO(main, children)
  const fat = partition(image)
  assert.ok(fat.includes(main))
  const primary = efiFiles(image, false)
  assert.ok(primary.get('BOOT').get('BOOTX64.EFI;1').equals(main))
  assert.equal(primary.size, children.length + 1)
  const joliet = efiFiles(image)
  assert.ok(joliet.get('BOOT').get('BOOTX64.EFI').equals(main))
  for (const { name, data } of children) assert.ok(joliet.get(name).equals(data), name)
  assert.ok(createISO(main, children).equals(image))
})

test('large volumes use the UEFI end-of-medium convention without truncating the FAT', () => {
  const data = Buffer.alloc(1024 * 1024, 0x5a)
  const children = Array.from({ length: 128 }, (_, i) => ({ name: 'Child' + i + '.efi', data }))
  const image = createISO(data, children.slice(0, 31))
  assert.ok(partition(image).length > 65535 * 512)
  assert.throws(() => createISO(data, Array(512).fill(children[0])), /512 MiB.*--no-iso/)
})

test('an ISO contains only this build, never stale EFI files or other contents of dist', async (t) => {
  const dir = await scratch(t, '<template><p>Hello</p></template>')
  const iso = path.join(dir, 'dist', path.basename(dir) + '.iso')
  await build(dir, { write: false })
  await build(dir, { preview: true })
  await assert.rejects(fs.stat(path.join(dir, 'dist')), { code: 'ENOENT' })
  const first = await build(dir)
  assert.equal(first.iso, iso)
  const image = await fs.readFile(iso)
  assert.equal(first.isoBytes, image.length)
  partition(image)
  const loose = path.join(dir, 'dist/EFI/Old.efi')
  await fs.writeFile(loose, 'private data')
  await fs.writeFile(path.join(dir, 'dist/notes.txt'), 'private notes')
  await build(dir)
  assert.ok(image.equals(await fs.readFile(iso)))
  assert.equal(await fs.readFile(loose, 'utf8'), 'private data')
})
