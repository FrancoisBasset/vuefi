import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import test from 'node:test'
import { exportKit } from './kit.js'
import { scratch } from './support.js'

test('the kit preserves the tested bytes and records a stable manifest without overwriting a previous build', async (t) => {
  const dir = path.join(await scratch(t), 'startup files')
  const entries = { 'sound.efi': Buffer.from('abc'), 'README.md': Buffer.alloc(0) }
  await exportKit(dir, entries)
  assert.deepEqual(await fs.readFile(path.join(dir, 'sound.efi')), entries['sound.efi'])
  const manifest = path.join(dir, 'SHA256SUMS')
  const text = await fs.readFile(manifest, 'utf8')
  assert.equal(
    text,
    'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855  README.md\n' +
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad  sound.efi\n'
  )
  await assert.rejects(exportKit(dir, { 'sound.efi': Buffer.alloc(1) }), { code: 'EEXIST' })
  assert.equal(await fs.readFile(manifest, 'utf8'), text)
  assert.deepEqual(await fs.readFile(path.join(dir, 'sound.efi')), entries['sound.efi'])
})

test('kit file names stay inside the new output directory', async (t) => {
  const dir = path.join(await scratch(t), 'kit')
  for (const name of ['../dir', 'foo/bar', 'foo\\bar', 'SHA256SUMS', 'a\nb'])
    await assert.rejects(exportKit(dir, { [name]: 'invalid' }), /Invalid kit file name/)
  await assert.rejects(fs.stat(dir), { code: 'ENOENT' })
})
