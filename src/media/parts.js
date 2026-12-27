import fs from 'node:fs/promises'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { extent, fingerprint } from './extent.js'

export const videoLimit = 128 * 1024 ** 3
export const partSize = 1024 ** 3
export const rangeThreshold = 16 * 1024 ** 2
export const isMovie = (ext) => ['mp4', 'm4v', 'mov'].includes(ext)

// VFS is a virtual MP4. Only the logical length, chunk size and part
// count are on disk. Readers derive sibling names from the manifest.
export function manifest(size) {
  if (!Number.isSafeInteger(size) || size <= 0 || size > videoLimit)
    throw new Error('Use a video up to 128 GiB.')
  const header = Buffer.alloc(24)
  header.write('VUEFIFS1')
  header.writeBigUInt64LE(BigInt(size), 8)
  header.writeUInt32LE(partSize, 16)
  header.writeUInt32LE(Math.ceil(size / partSize), 20)
  return header
}
export function partSuffix(i) {
  return 'V' + i.toString(16).padStart(2, '0').toUpperCase()
}
export async function planMovie(file, ext, expected, preview = false, originalName = file) {
  const stat = await fs.stat(file)
  if (stat.size !== expected) throw new Error('Media changed during the build. Retry after saving.')
  if (!stat.size || stat.size > videoLimit) throw new Error('Use a nonempty video up to 128 GiB.')
  const whole = extent(file, stat)
  const split = stat.size > 0xffffffff
  const files = []
  const hash = createHash('sha256')
  if (preview) {
    // The development server issues reads only on the exact file identity.
    // Avoid re-hashing a multi-gigabyte source on every CSS save.
    hash.update(JSON.stringify([file, stat.size, stat.mtimeMs, stat.ino, stat.ctimeMs]))
  } else {
    for (let start = 0; start < stat.size; start += split ? partSize : stat.size) {
      const data = extent(file, stat, start, split ? Math.min(partSize, stat.size - start) : stat.size)
      data.digest = await fingerprint(data)
      hash.update(data.digest)
      files.push(data)
    }
  }
  const digest = hash.digest('hex')
  const stem =
    (path
      .parse(originalName)
      .name.toUpperCase()
      .replace(/[^A-Z0-9_]/g, '_')
      .slice(0, 8) || 'MEDIA') +
    '_' +
    digest.slice(0, 16).toUpperCase()
  const name = stem + '.' + (split ? 'VFS' : ext.toUpperCase())
  const entries =
    !split || preview
      ? [{ name, data: preview ? whole : files[0] }]
      : [
          ...files.map((data, i) => ({ name: stem + '.' + partSuffix(i), data })),
          { name, data: manifest(stat.size) }
        ]
  return { name, digest, entries, whole }
}
