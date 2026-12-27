import fs from 'node:fs/promises'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { PreviewMediaCache } from './media-cache.js'

// One object per preview process. After a compatible edit a new data object
// is compiled and linked with the original code. No binary patching or
// evaluation of source expressions in the browser is required.
export class PreviewCache {
  media = new PreviewMediaCache()
  #decoder
  #signature
  #object
  #closed = false
  signature(program, header, flags, external) {
    const hash = createHash('sha256')
    function feed(data) {
      hash.update(String(Buffer.byteLength(data)) + ':').update(data)
    }
    feed(JSON.stringify(flags))
    feed(program.body)
    feed(program.stateLayout || '')
    feed(header)
    // The header can also #embed files. Identify the source bytes and
    // conversion profile even if the resulting frame offsets are unchanged.
    for (const media of program.clips.values()) feed(media.direct ? media.digest : media.previewAsset.key)
    for (const name of program.attachments.keys()) feed(external.get(name).data)
    return hash.digest('hex')
  }
  get decoder() {
    return this.#decoder
  }
  set decoder(entry) {
    if (!this.#closed) this.#decoder = entry
  }
  get bytes() {
    return (this.#object?.bytes ?? 0) + (this.decoder?.data.length ?? 0)
  }
  async reuse(key, dir) {
    const object = this.#object
    if (!object || this.#signature !== key) return false
    const file = await fs.open(path.join(dir, 'app.o'), 'wx')
    try {
      await file.truncate(object.size)
      for (const { offset, data } of object.blocks) {
        let written = 0
        while (written < data.length) {
          const { bytesWritten } = await file.write(data, written, data.length - written, offset + written)
          if (!bytesWritten) throw new Error('Could not restore the preview object.')
          written += bytesWritten
        }
      }
      return true
    } finally {
      await file.close()
    }
  }

  async remember(key, dir) {
    const file = path.join(dir, 'app.o')
    const { size } = await fs.stat(file)
    if (size > 512 * 1024 * 1024) return
    // Wasm object files can contain large zero-filled framebuffer, stream
    // and decoder buffers. Keep only the non-empty spans, with no reference
    // to the original backing buffer after this pass.
    const blocks = []
    let bytes = 0,
      offset = 0
    const block = 64 * 1024
    const empty = Buffer.alloc(block)
    const input = await fs.open(file, 'r')
    try {
      const buffer = Buffer.allocUnsafe(1024 * 1024)
      while (offset < size) {
        const { bytesRead } = await input.read(buffer, 0, Math.min(buffer.length, size - offset), offset)
        if (!bytesRead || this.#closed) return
        let start = -1
        for (let i = 0; i < bytesRead; i += block) {
          const chunk = buffer.subarray(i, Math.min(i + block, bytesRead))
          const blank = chunk.equals(empty.subarray(0, chunk.length))
          if (!blank && start < 0) start = i
          if (start >= 0 && (blank || i + block >= bytesRead)) {
            const end = blank ? i : bytesRead
            bytes += end - start
            if (bytes > 64 * 1024 * 1024) return
            blocks.push({ offset: offset + start, data: Buffer.from(buffer.subarray(start, end)) })
            start = -1
          }
        }
        offset += bytesRead
      }
    } finally {
      await input.close()
    }
    if (this.#closed) return
    this.#signature = key
    this.#object = { size, bytes, blocks }
  }
  close() {
    this.#closed = true
    this.#decoder = undefined
    this.#signature = this.#object = undefined
    this.media.close()
  }
}
