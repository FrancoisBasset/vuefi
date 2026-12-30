// A file extent represents a byte range backed by disk. Builders and
// packagers share the description, never an in-memory copy of a film.
import fs from 'node:fs/promises'
import { createHash } from 'node:crypto'

const page = 1024 * 1024
const zero = Buffer.alloc(page)
const changed = () => new Error('Media changed during the build. Retry after saving.')

export async function writeAt(output, data, at) {
  let total = 0
  while (total < data.length) {
    const { bytesWritten } = await output.write(data, total, data.length - total, at + total)
    if (!bytesWritten) throw new Error('Short write while building media.')
    total += bytesWritten
  }
}

// Zero runs are intentionally left as sparse holes on new files. A write
// to removable media still reproduces all bytes, including those zeros.
async function scan(range, accept) {
  const { file, start, length, original } = range
  const input = await fs.open(file, 'r')
  const verify = async () => {
    const stat = await input.stat()
    if (
      stat.size !== original.size ||
      stat.mtimeMs !== original.mtimeMs ||
      stat.ino !== original.ino ||
      stat.dev !== original.dev
    )
      throw changed()
  }
  try {
    await verify()
    const buffer = Buffer.allocUnsafe(Math.min(length, page))
    for (let offset = 0; offset < length;) {
      const n = Math.min(buffer.length, length - offset)
      const { bytesRead } = await input.read(buffer, 0, n, start + offset)
      if (!bytesRead) throw changed()
      await accept(buffer.subarray(0, bytesRead), offset)
      offset += bytesRead
    }
    await verify()
  } finally {
    await input.close()
  }
}

export function extent(file, original, start = 0, length = original.size) {
  if (
    !original.isFile() ||
    !Number.isSafeInteger(start) ||
    !Number.isSafeInteger(length) ||
    start < 0 ||
    length <= 0 ||
    length > original.size - start
  )
    throw new Error('Invalid media extent.')
  return { file, original, start, length }
}
export async function fingerprint(data) {
  const hash = createHash('sha256')
  if (Buffer.isBuffer(data)) hash.update(data)
  else
    await scan(data, (chunk) => {
      hash.update(chunk)
    })
  return hash.digest('hex')
}
export function sameData(a, b) {
  if (Buffer.isBuffer(a) || Buffer.isBuffer(b)) return Buffer.isBuffer(a) && Buffer.isBuffer(b) && a.equals(b)
  if (a.length !== b.length || a.start !== b.start) return false
  if (a.digest && b.digest) return a.digest === b.digest
  return (
    a.file === b.file &&
    ['dev', 'ino', 'size', 'mtimeMs', 'ctimeMs'].every((key) => a.original[key] === b.original[key])
  )
}

export async function writeExtent(output, data, at) {
  if (Buffer.isBuffer(data)) return writeAt(output, data, at)
  const hash = data.digest ? createHash('sha256') : null
  await scan(data, async (chunk, offset) => {
    hash?.update(chunk)
    if (!chunk.equals(zero.subarray(0, chunk.length))) await writeAt(output, chunk, at + offset)
  })
  if (hash && hash.digest('hex') !== data.digest) throw changed()
}

export async function writePayload(file, data, mode = 0o666) {
  if (Buffer.isBuffer(data)) return fs.writeFile(file, data, { flag: 'wx', mode })
  const out = await fs.open(file, 'wx', mode)
  try {
    await out.truncate(data.length)
    if (data.write) await data.write(out)
    else await writeExtent(out, data, 0)
  } finally {
    await out.close()
  }
}
