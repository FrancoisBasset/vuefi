// A live preview belongs to one project and one running server. Keep only
// completed conversions, never source buffers or compiler contexts. An EFI
// build starts fresh even if the development server is still open.
import { createHash } from 'node:crypto'
import fs from 'node:fs'

function digest(file) {
  const fd = fs.openSync(file, 'r')
  try {
    const { size, mtimeMs, ctimeMs, ino, dev } = fs.fstatSync(fd)
    if (size > 16 * 1024 ** 2) return JSON.stringify([size, mtimeMs, ctimeMs, ino, dev])
    const block = Buffer.allocUnsafe(Math.min(size, 262144))
    const hash = createHash('sha256')
    let remaining = size
    while (remaining > 0) {
      const n = fs.readSync(fd, block, 0, Math.min(remaining, block.length), null)
      if (!n) throw new Error('Media changed during the build. Retry after saving.')
      hash.update(block.subarray(0, n))
      remaining -= n
    }
    return hash.digest('hex')
  } finally {
    fs.closeSync(fd)
  }
}

export class PreviewMediaCache {
  #entries = new Map()
  #bytes = 0
  hits = 0
  #limit
  #closed = false
  constructor(limit = 96 * 1024 * 1024) {
    this.#limit = limit
  }
  get bytes() {
    return this.#bytes
  }

  probe(file, video, options = {}, identify) {
    const hash = digest(file)
    const key = JSON.stringify([
      file,
      hash,
      video,
      options.quality,
      options.fps,
      options.compression,
      process.env.VUEFI_FFMPEG,
      process.env.VUEFI_FFPROBE
    ])
    const info = this.#entries.get(key)?.info ?? identify(file, video, options)
    return { ...info, previewAsset: { key, hash, info } }
  }

  lookup(asset) {
    if (!asset) return
    const saved = this.#entries.get(asset.key)
    if (!saved) return
    this.#entries.delete(asset.key)
    this.#entries.set(asset.key, saved)
    this.hits++
    return saved.clip
  }

  remember(file, asset, clip) {
    if (!asset || this.#closed) return
    const { key, hash, info } = asset
    const size = clip.data.length + 8 * clip.offsets.length
    if (size > this.#limit || this.#entries.has(key)) return
    // FFmpeg reads independently, possibly while an editor is saving.
    if (digest(file) !== hash) throw new Error('Media changed during the build. Retry after saving.')
    while (this.#entries.size >= 64 || this.#bytes + size > this.#limit) {
      const oldest = this.#entries.keys().next().value
      this.#bytes -= this.#entries.get(oldest).size
      this.#entries.delete(oldest)
    }
    this.#bytes += size
    this.#entries.set(key, { size, info, clip })
  }

  close() {
    this.#closed = true
    this.#entries.clear()
    this.#bytes = 0
  }
}
