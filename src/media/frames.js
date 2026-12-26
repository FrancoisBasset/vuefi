// The same RGB565 samples feed both encoders. Key frames are completely
// independent. Patches retain unchanged pixels in the shared frame buffer.
function pixels565(rgb, colors = new Uint16Array(rgb.length / 3)) {
  for (let i = 0, p = 0; i < colors.length; i++, p += 3)
    colors[i] = ((rgb[p] & 248) << 8) | ((rgb[p + 1] & 252) << 3) | (rgb[p + 2] >> 3)
  return colors
}

// Nonzero lengths are literal or solid runs. VFM2 assigns the two
// reserved zero-length codes to a distance copy and a temporal skip.
// A reference always consumes enough pixels to cover its instruction.
function packFrame(colors, previous, out, table) {
  if (table) table.fill(-1)
  let pos = 0,
    start = 0,
    i = 0
  const count = colors.length
  function word(value) {
    out.writeUInt16LE(value, pos)
    pos += 2
  }
  function flush() {
    if (i === start) return
    word(i - start)
    while (start < i) word(colors[start++])
  }
  while (i < count) {
    if (previous && previous[i] === colors[i]) {
      let hold = 1
      while (hold < 65535 && i + hold < count && previous[i + hold] === colors[i + hold]) hold++
      if (hold >= 6) {
        flush()
        word(32768)
        word(hold)
        start = i += hold
        continue
      }
    }
    // Index the most recent occurrence of four neighboring colors.
    // Always verify the match. A hash collision only affects file size.
    let copy = 0,
      distance = 0
    if (table && i + 3 < count) {
      const h =
        (Math.imul((colors[i] << 16) | colors[i + 1], 0x9e3779b1) ^
          Math.imul((colors[i + 2] << 16) | colors[i + 3], 0x85ebca77)) >>>
        16
      const old = table[h]
      table[h] = i
      if (old >= 0 && i - old < 65536) {
        distance = i - old
        while (copy < 65535 && i + copy < count && colors[i + copy] === colors[old + copy]) copy++
      }
    }
    let n = 1
    while (n < 32767 && i + n < count && colors[i + n] === colors[i]) n++
    if (copy >= 5 && copy > n + 1) {
      flush()
      word(0)
      word(distance)
      word(copy)
      start = i += copy
    } else if (n >= 3) {
      flush()
      word(0x8000 | n)
      word(colors[i])
      start = i += n
    } else {
      ++i
      if (i - start === 32767) flush()
    }
  }
  flush()
  return out.subarray(0, pos)
}

export function encodeFrame(rgb) {
  return Buffer.from(packFrame(pixels565(rgb), null, Buffer.allocUnsafe(rgb.length + 8), null))
}

export const maxChain = 8
export const frameTypes = { plain: 0, spatial: 1, temporal: 2 }

export function frameEncoder(count, legacy = false) {
  const frames = [new Uint16Array(count), new Uint16Array(count)]
  const bytes = frames.map((c) => Buffer.from(c.buffer))
  const plain = Buffer.allocUnsafe(count * 3 + 8)
  const full = legacy ? null : Buffer.allocUnsafe(count * 3 + 8)
  const patch = legacy ? null : Buffer.allocUnsafe(count * 3 + 8)
  const table = legacy ? null : new Int32Array(65536)
  let current = 0,
    depth = 0,
    any = false
  return (rgb) => {
    if (rgb.length !== count * 3) throw new Error('Incomplete video frame.')
    const colors = pixels565(rgb, frames[current]),
      prev = frames[1 - current]
    if (any && bytes[0].equals(bytes[1])) return null
    let data = packFrame(colors, null, plain, null)
    let type = frameTypes.plain
    // On mostly solid images the fast native fill costs less than
    // expanding a dictionary. Prefer it below 1/512 of the RGB565 size.
    if (!legacy && data.length > Math.max(64, count / 256)) {
      const intra = packFrame(colors, null, full, table)
      if (intra.length * 100 < data.length * 98) {
        data = intra
        type = frameTypes.spatial
      }
      // Reserve temporal prediction for substantial wins. Repeated
      // identical frames reuse their index and never deepen the chain.
      if (any && depth < maxChain) {
        const diff = packFrame(colors, prev, patch, table)
        if (diff.length * 4 < data.length * 3) {
          data = diff
          type = frameTypes.temporal
        }
      }
    }
    any = true
    current = 1 - current
    depth = type === frameTypes.temporal ? depth + 1 : 0
    return { data: Buffer.from(data), type }
  }
}
