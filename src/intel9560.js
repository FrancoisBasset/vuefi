// The application and the optional driver are separate UEFI images. Only
// public UEFI headers are shared. Never collect files from the user's project.
import { createHash } from 'node:crypto'
import fs from 'node:fs/promises'
import { gzipSync } from 'node:zlib'
import { buildDriver, sources, shared } from '../drivers/iwm9560/build.mjs'

const root = new URL('../', import.meta.url)
const folder = 'drivers/iwm9560/'
const firmware = folder + 'firmware/'
const digest = '9a0c5d938646942f9798e6212579c25771e4bb44301cd409b82abe361ca2c3e0'
const read = (file) => fs.readFile(new URL(file, root))

// Deterministic ustar of regular files from an explicit package manifest.
// Includes the exact source and standalone build script for the GPL driver.
async function bundle() {
  const blocks = []
  for (const name of [...shared, ...sources.map((file) => folder + file)].sort()) {
    if (!/^[a-zA-Z0-9._/-]{1,99}$/.test(name) || name.includes('..') || name.startsWith('/'))
      throw new Error('Invalid Intel 9560 source manifest.')
    const data = await read(name)
    const header = Buffer.alloc(512)
    const number = (offset, width, n) => header.write(n.toString(8).padStart(width - 1, '0'), offset)
    header.write(name)
    number(100, 8, 0o644)
    number(108, 8, 0)
    number(116, 8, 0)
    number(124, 12, data.length)
    number(136, 12, 0)
    header.fill(32, 148, 156)
    header[156] = 48
    header.write('ustar', 257)
    header.write('00', 263)
    number(
      148,
      7,
      header.reduce((a, b) => a + b, 0)
    )
    header[154] = 0
    blocks.push(header, data, Buffer.alloc((512 - (data.length % 512)) % 512))
  }
  return gzipSync(Buffer.concat([...blocks, Buffer.alloc(1024)]))
}
export async function intelFiles(tools) {
  const data = await read(firmware + 'iwlwifi-9000-pu-b0-jf-b0-46.ucode')
  if (createHash('sha256').update(data).digest('hex') !== digest)
    throw new Error('Unexpected Intel 9560 firmware. Reinstall VueFI from a trusted source.')
  const notices = await Promise.all(
    ['README.md', 'ORIGINS.md', 'OPENBSD', 'hostap/LICENSE', 'COPYING'].map((file) => read(folder + file))
  )
  return [
    { name: 'IWM9560.EFI', data: await buildDriver(tools) },
    { name: 'IWM9.UC', data },
    { name: 'INTEL.TXT', data: await read(firmware + 'LICENCE.iwlwifi_firmware') },
    { name: 'IWMSRC.TGZ', data: await bundle() },
    { name: 'IWMINFO.TXT', data: Buffer.from([...notices, await read('LICENSE')].join('\n\n')) }
  ]
}
