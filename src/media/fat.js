// Each FAT16 cluster spans one, two or four ISO blocks. Contiguous allocations let
// both filesystems point at exactly the same bytes, including companion apps.
export const blockSize = 2048
export const sectorsPerBlock = 4
const sectorSize = blockSize / sectorsPerBlock
const rootEntries = 512
const rootBlocks = (rootEntries * 32) / blockSize
const label = 'VUEFI      '
const date = (20 << 9) | (1 << 5) | 1 // 2000-01-01, independent of host time
const directory = 0x10
const archive = 0x20

function entry(name, attr, cluster, length = 0) {
  const record = Buffer.alloc(32)
  record.write(name.padEnd(11), 'ascii')
  record[11] = attr
  for (const offset of [16, 18, 24]) record.writeUInt16LE(date, offset)
  record.writeUInt16LE(cluster, 26)
  record.writeUInt32LE(length, 28)
  return record
}

// VFAT stores 13 UTF-16 code units per record, in reverse record order,
// immediately before the short entry. VueFI accepts ASCII app names only.
function longName(name, short) {
  let checksum = 0
  for (const byte of short.subarray(0, 11)) checksum = (((checksum & 1) << 7) + (checksum >> 1) + byte) & 255
  const records = []
  for (let i = 0; i < name.length; i += 13) {
    const record = Buffer.alloc(32)
    record[0] = 1 + i / 13
    record[11] = 0x0f
    record[13] = checksum
    let pos = i
    for (const offset of [1, 3, 5, 7, 9, 14, 16, 18, 20, 22, 24, 28, 30]) {
      record.writeUInt16LE(pos === name.length ? 0 : name.charCodeAt(pos) || 0xffff, offset)
      pos++
    }
    records.unshift(record)
  }
  records[0][0] |= 0x40
  return records
}

function geometry(files, slots) {
  // Raise cluster size only once the image would otherwise have too
  // many FAT16 entries. Directories and file extents use the same unit.
  for (const stride of [1, 2, 4]) {
    const clusterBytes = blockSize * stride
    const dirClusters = Math.ceil((slots * 32) / clusterBytes)
    const needed = files.reduce((n, f) => n + Math.ceil(f.data.length / clusterBytes), dirClusters + 1)
    for (let mib = 9 * stride; mib <= 128 * stride; mib++) {
      const blocks = mib * 512
      const fatBlocks = Math.ceil(((blocks / stride) * 2) / blockSize)
      const firstData = 1 + 2 * fatBlocks + rootBlocks
      if (needed * stride <= blocks - firstData) return { blocks, fatBlocks, firstData, stride, dirClusters }
    }
  }
  throw new Error(
    'The EFI files and media exceed the 512 MiB FAT16 volume. Reduce assets or build with --no-iso.'
  )
}

function writeBpb(volume, start, fatBlocks, stride) {
  const sectors = volume.length / sectorSize
  volume.set([0xeb, 0x3c, 0x90])
  volume.write('VUEFI   ', 3, 'ascii')
  volume.writeUInt16LE(sectorSize, 11)
  volume[13] = sectorsPerBlock * stride
  volume.writeUInt16LE(sectorsPerBlock, 14) // reserved sectors
  volume[16] = 2 // FAT copies
  volume.writeUInt16LE(rootEntries, 17)
  if (sectors < 65536) volume.writeUInt16LE(sectors, 19)
  else volume.writeUInt32LE(sectors, 32)
  volume[21] = 0xf8
  volume.writeUInt16LE(fatBlocks * sectorsPerBlock, 22)
  volume.writeUInt16LE(63, 24) // sectors per track
  volume.writeUInt16LE(255, 26) // heads
  volume.writeUInt32LE(start * sectorsPerBlock, 28)
  volume[36] = 0x80
  volume[38] = 0x29
  volume.write(label + 'FAT16   ', 43, 'ascii')
  volume.set([0x55, 0xaa], 510)
}

// Leave space for the ISO metadata before the partition. Only the files
// linked in this build are included, never arbitrary contents of dist/.
export function makeVolume(start, main, children) {
  const files = [{ name: 'BOOTX64.EFI', data: main }, ...children]
  // The EFI directory starts with ".", ".." and "BOOT". Reserve its complete
  // cluster chain before assigning locations to the files it describes.
  const slots = children.reduce((n, file) => n + 1 + Math.ceil(file.name.length / 13), 3)
  if (slots > 65536) throw new Error('Too many applications for the FAT directory. Build with --no-iso.')
  const { blocks, fatBlocks, firstData, stride, dirClusters } = geometry(files, slots)
  const image = Buffer.alloc((start + blocks) * blockSize)
  const volume = image.subarray(start * blockSize)
  writeBpb(volume, start, fatBlocks, stride)
  const fat = volume.subarray(blockSize, (1 + fatBlocks) * blockSize)
  fat.set([0xf8, 0xff, 0xff, 0xff])
  let next = 2
  function allocate(count) {
    const cluster = next
    const block = start + firstData + (cluster - 2) * stride
    next += count
    for (let c = cluster; c < next; c++) fat.writeUInt16LE(c + 1 === next ? 0xffff : c + 1, c * 2)
    return { cluster, block, offset: block * blockSize }
  }

  const efi = allocate(dirClusters)
  const boot = allocate(1)
  entry(label, 0x08, 0).copy(volume, (firstData - rootBlocks) * blockSize)
  entry('EFI', directory, efi.cluster).copy(volume, (firstData - rootBlocks) * blockSize + 32)
  const entries = [
    entry('.', directory, efi.cluster),
    entry('..', directory, 0),
    entry('BOOT', directory, boot.cluster)
  ]
  const extents = files.map(({ name, data }, i) => {
    const { cluster, block, offset } = allocate(Math.ceil(data.length / (stride * blockSize)))
    data.copy(image, offset)
    if (i === 0) {
      Buffer.concat([
        entry('.', directory, boot.cluster),
        entry('..', directory, efi.cluster),
        entry('BOOTX64 EFI', archive, cluster, data.length)
      ]).copy(image, boot.offset)
    } else {
      // "~" is outside the app-name grammar, so generated aliases cannot
      // collide with valid 8.3 names or with a different companion's alias.
      const dot = name.lastIndexOf('.')
      const ext = name.slice(dot + 1).toUpperCase()
      const alias = dot <= 8 && ext.length <= 3 ? name.slice(0, dot).toUpperCase() : 'VF~' + i
      const short = entry(alias.padEnd(8) + ext.slice(0, 3), archive, cluster, data.length)
      entries.push(...longName(name, short), short)
    }
    return { name, block, size: data.length }
  })
  Buffer.concat(entries).copy(image, efi.offset)
  fat.copy(volume, (1 + fatBlocks) * blockSize)
  return { image, extents }
}
