// Delimit the baseline JPEG packets that FFmpeg writes to image2pipe.
// Markers inside APP and COM payloads are ordinary data. A read may split
// any header, length, byte-stuffed scan or EOI across several chunks.
// emit() gets a view that is valid only for the duration of the callback.
export function jpegFrames(limit, emit) {
  const storage = Buffer.allocUnsafe(limit)
  let used = 0,
    pos = 0,
    scanning = false
  function invalid() {
    throw new Error('Invalid baseline JPEG stream from FFmpeg.')
  }
  function consume() {
    let start = 0
    while (pos < used) {
      if (scanning) {
        const marker = storage.subarray(0, used).indexOf(255, pos)
        pos = marker < 0 ? used : marker
        if (pos === used) break
      }
      if (storage[pos] !== 255) invalid()
      let next = pos + 1
      while (next < used && storage[next] === 255) next++
      if (next === used) break
      const code = storage[next++]
      if (pos === start) {
        if (code !== 0xd8 || next !== start + 2) invalid()
      } else if (scanning) {
        if (code === 0xd9) {
          emit(storage.subarray(start, next))
          start = next
          scanning = false
        } else if (code !== 0 && (code < 0xd0 || code > 0xd7)) invalid()
      } else {
        if (code === 0 || (code >= 0xd0 && code <= 0xd9)) invalid()
        if (next + 2 > used) break
        const n = storage.readUInt16BE(next)
        if (n < 2) invalid()
        if (next + n > used) break
        next += n
        scanning = code === 0xda
      }
      pos = next
    }
    if (start) {
      storage.copyWithin(0, start, used)
      pos -= start
      used -= start
    }
  }
  return {
    write(chunk) {
      for (let p = 0; p < chunk.length;) {
        const n = Math.min(storage.length - used, chunk.length - p)
        if (!n) throw new Error('JPEG frame exceeds the VueFI packet limit.')
        chunk.copy(storage, used, p, p + n)
        p += n
        used += n
        consume()
      }
    },
    end() {
      if (used) throw new Error('Truncated JPEG frame from FFmpeg.')
    }
  }
}
