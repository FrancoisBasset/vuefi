import assert from 'node:assert/strict'

// Read ISO directories independently from the writer. Both directory trees
// refer to the same file contents as the removable FAT partition.
export function efiFiles(image, joliet = true) {
  return entries(image, (joliet ? 18 : 16) * 2048 + 156, joliet).get('EFI')
}

function entries(image, record, joliet) {
  const start = image.readUInt32LE(record + 2) * 2048
  const end = start + image.readUInt32LE(record + 10)
  const contents = new Map()
  for (let pos = start; pos < end;) {
    const length = image[pos]
    if (!length) {
      pos += 2048 - (pos % 2048)
      continue
    }
    assert.ok(length >= 34 && (pos % 2048) + length <= 2048)
    if (image[pos + 32] > 1) {
      const id = image.subarray(pos + 33, pos + 33 + image[pos + 32])
      const name = joliet ? Buffer.from(id).swap16().toString('utf16le') : id.toString('ascii')
      const lba = image.readUInt32LE(pos + 2)
      const size = image.readUInt32LE(pos + 10)
      assert.equal(image.readUInt32BE(pos + 6), lba)
      assert.equal(image.readUInt32BE(pos + 14), size)
      assert.ok(!contents.has(name))
      contents.set(
        name,
        image[pos + 25] & 2 ? entries(image, pos, joliet) : image.subarray(lba * 2048, lba * 2048 + size)
      )
    }
    pos += length
  }
  return contents
}
