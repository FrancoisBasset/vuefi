// ISO 9660 / Joliet for browsing, El Torito for optical boot, and an MBR
// EFI system partition for a raw USB write. All three views share one FAT.
import { createHash } from 'node:crypto'
import { writeAt, writeExtent } from './extent.js'
import { attachmentName } from './attachments.js'
import { blockSize, sectorsPerBlock, makeVolume } from './fat.js'

const catalog = 20
const start = 512 // 1 MiB, in 2048-byte ISO blocks
const time = [100, 1, 1, 0, 0, 0, 0] // 2000-01-01 UTC

function both16(buffer, offset, value) {
  buffer.writeUInt16LE(value, offset)
  buffer.writeUInt16BE(value, offset + 2)
}
function both32(buffer, offset, value) {
  buffer.writeUInt32LE(value, offset)
  buffer.writeUInt32BE(value, offset + 4)
}
function descriptor(image, block, type) {
  const buffer = image.subarray(block * blockSize, (block + 1) * blockSize)
  buffer[0] = type
  buffer.write('CD001', 1)
  buffer[6] = 1
  return buffer
}

function bootRecords({ image, blocks, fat32, files }) {
  const sectors = (blocks - start) * sectorsPerBlock
  const lba = start * sectorsPerBlock
  const hash = createHash('sha256').update(image.subarray(start * blockSize))
  if (blocks * blockSize > image.length) {
    for (const { data } of files) hash.update(Buffer.isBuffer(data) ? data : data.digest)
  }
  const id = hash.digest()
  id.copy(image, 440, 0, 4)
  const offset = start * blockSize + (fat32 ? 67 : 39)
  id.copy(image, offset, 4, 8)
  if (fat32) id.copy(image, offset + 6 * 512, 4, 8)
  // The MBR contains no legacy boot code. UEFI identifies the ESP by type EF.
  const chs = (sector) => {
    const cylinder = Math.floor(sector / (63 * 255))
    if (cylinder > 1023) return [254, 255, 255]
    return [Math.floor(sector / 63) % 255, ((sector % 63) + 1) | ((cylinder >>> 2) & 0xc0), cylinder & 255]
  }
  image.set([0, ...chs(lba), 0xef, ...chs(lba + sectors - 1)], 446)
  image.writeUInt32LE(lba, 454)
  image.writeUInt32LE(sectors, 458)
  image.set([0x55, 0xaa], 510)

  const record = descriptor(image, 17, 0)
  record.write('EL TORITO SPECIFICATION', 7)
  record.writeUInt32LE(catalog, 71)
  const boot = image.subarray(catalog * blockSize, (catalog + 1) * blockSize)
  boot.set([1, 0xef]) // validation entry, EFI platform
  boot.write('VUEFI', 4)
  boot.set([0x55, 0xaa], 30)
  let sum = 0
  for (let i = 0; i < 32; i += 2) sum += boot.readUInt16LE(i)
  boot.writeUInt16LE(-sum & 0xffff, 28)
  boot[32] = 0x88 // bootable, no emulation
  // UEFI 13.3.2.1: zero means "through the end of the medium" for an
  // image too large for El Torito's 16-bit count of 512-byte sectors.
  boot.writeUInt16LE(sectors <= 0xffff ? sectors : 0, 38)
  boot.writeUInt32LE(start, 40)
}

function directoryRecord(target, pos, node, id) {
  const size = 33 + id.length + (id.length % 2 === 0 ? 1 : 0)
  target[pos] = size
  both32(target, pos + 2, node.block)
  both32(target, pos + 10, node.size)
  target.set(time, pos + 18)
  target[pos + 25] = node.directory ? 2 : 0
  both16(target, pos + 28, 1)
  target[pos + 32] = id.length
  id.copy(target, pos + 33)
}

function writeTree({ image, extents, blocks }, firstBlock, joliet) {
  const encode = (name) => (joliet ? Buffer.from(name, 'utf16le').swap16() : Buffer.from(name, 'ascii'))
  const zero = Buffer.of(0)
  const root = { directory: true, id: zero, parent: 1 }
  const efi = { directory: true, id: encode('EFI'), parent: 1 }
  const boot = { directory: true, id: encode('BOOT'), parent: 2 }
  const dirs = [root, efi, boot]
  const [main, ...apps] = extents.map((file, i) => {
    // Level 2 identifiers are uppercase and limited to 31 bytes. Joliet
    // and VFAT preserve every original filename, including long app names.
    const upper = file.name.toUpperCase()
    const base =
      upper === 'WIFI.CFG' ||
      attachmentName.test(upper) ||
      /^[A-Z0-9_]{1,25}\.(EFI|VFS|V[0-7][A-F0-9]|UC|TXT|TGZ)$/.test(upper)
        ? upper
        : '_VF' + i + '.EFI'
    return { ...file, id: encode(joliet ? file.name : base + ';1') }
  })
  root.children = [efi]
  efi.children = [boot, ...apps].sort((a, b) => Buffer.compare(a.id, b.id))
  boot.children = [main]

  // First assign extents. A record must never straddle a logical block.
  let next = firstBlock + 2 // little- and big-endian path tables
  for (const dir of dirs) {
    dir.block = next
    dir.records = [
      { node: dir, id: zero },
      { node: dirs[dir.parent - 1], id: Buffer.of(1) },
      ...dir.children.map((node) => ({ node, id: node.id }))
    ]
    let pos = 0
    for (const record of dir.records) {
      const length = (34 + record.id.length) & ~1
      if ((pos % blockSize) + length > blockSize) pos = Math.ceil(pos / blockSize) * blockSize
      record.offset = pos
      pos += length
    }
    dir.size = Math.ceil(pos / blockSize) * blockSize
    next += dir.size / blockSize
  }
  if (next > start) throw new Error('Too many files for the ISO directory. Build with --no-iso.')

  let pathSize = 0
  for (const dir of dirs) {
    for (const { offset, node, id } of dir.records)
      directoryRecord(image, dir.block * blockSize + offset, node, id)
    for (const [index, order] of ['LE', 'BE'].entries()) {
      const pos = (firstBlock + index) * blockSize + pathSize
      image[pos] = dir.id.length
      image['writeUInt32' + order](dir.block, pos + 2)
      image['writeUInt16' + order](dir.parent, pos + 6)
      dir.id.copy(image, pos + 8)
    }
    pathSize += 8 + dir.id.length + (dir.id.length % 2)
  }

  const volume = joliet ? descriptor(image, 18, 2) : descriptor(image, 16, 1)
  volume.fill(encode(' '), 8, 72)
  encode('VUEFI').copy(volume, 40)
  both32(volume, 80, blocks)
  if (joliet) volume.write('%/E', 88)
  both16(volume, 120, 1)
  both16(volume, 124, 1)
  both16(volume, 128, blockSize)
  both32(volume, 132, pathSize)
  volume.writeUInt32LE(firstBlock, 140)
  volume.writeUInt32BE(firstBlock + 1, 148)
  directoryRecord(volume, 156, root, zero)
  volume.fill(encode(' '), 190, 813)
  encode('VUEFI').copy(volume, 574)
  for (const pos of [813, 830, 847, 864])
    volume.write(pos === 847 ? '0000000000000000' : '2000010100000000', pos)
  volume[881] = 1
  return next
}

function format(volume) {
  bootRecords(volume)
  const next = writeTree(volume, catalog + 1, false)
  writeTree(volume, next, true)
  descriptor(volume.image, 19, 255)
  return volume.image
}

// In-memory utility for small fixtures. Project builds use the incremental
// writer for disk-backed assets and whenever contents exceed 32 MiB.
export function createISO(main, children = []) {
  return format(makeVolume(start, main, children))
}
export function planISO(main, children = []) {
  if (
    children.every((f) => Buffer.isBuffer(f.data)) &&
    children.reduce((n, f) => n + f.data.length, main.length) <= 32 * 1024 ** 2
  )
    return createISO(main, children)
  const layout = makeVolume(start, main, children, true)
  const header = format(layout)
  return {
    length: layout.blocks * blockSize,
    async write(output) {
      await writeAt(output, header, 0)
      for (const [index, file] of layout.files.entries())
        await writeExtent(output, file.data, layout.extents[index].block * blockSize)
    }
  }
}
