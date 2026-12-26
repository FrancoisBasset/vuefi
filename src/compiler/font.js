import { symbols, greek, sign } from './symbols.js'
import { createRequire } from 'node:module'
import opentype from 'opentype.js'

const require = createRequire(import.meta.url)
const faces = new Map()
const cache = new Map()
const extra = 'ŒœŸ€‘’“”–—…•→←↑↓−' + greek + symbols
export const alphabet = Array.from({ length: 224 }, (_, i) => String.fromCharCode(i + 32)).join('') + extra
export const supported = (char) => alphabet.includes(char) && !/[\x7f-\x9f]/.test(char)

export function bytes(data) {
  return '"' + Buffer.from(data).toString('hex').replace(/../g, '\\x$&') + '"'
}

function face(bold, subset = 'latin') {
  const key = subset + bold
  if (!faces.has(key)) {
    const file = '@fontsource/inter/files/inter-' + subset + '-' + (bold ? 700 : 400) + '-normal.woff'
    faces.set(key, opentype.loadSync(require.resolve(file)))
  }
  return faces.get(key)
}

// Flatten the quadratic outlines once on the host. The EFI only blits coverage.
function edges(commands) {
  const lines = []
  let x, y, sx, sy
  function line(a, b) {
    if (y !== b) lines.push({ x, y, a, b })
    x = a
    y = b
  }
  for (const c of commands) {
    if (c.type === 'M') {
      x = sx = c.x
      y = sy = c.y
    } else if (c.type === 'L') line(c.x, c.y)
    else if (c.type === 'Z') line(sx, sy)
    else if (c.type === 'Q') {
      const px = x,
        py = y
      for (let i = 1; i <= 8; ++i) {
        const t = i / 8,
          s = 1 - t
        line(s * s * px + 2 * s * t * c.x1 + t * t * c.x, s * s * py + 2 * s * t * c.y1 + t * t * c.y)
      }
    } else throw new Error('Unsupported glyph outline ' + c.type)
  }
  return lines
}

function raster(glyph, size, offset, advance, horizontal) {
  const path = glyph.getPath(0, 0, size)
  if (horizontal) {
    // Inter's Latin webfont has vertical arrows only. Rotate around the ink center.
    const b = path.getBoundingBox()
    const cx = (b.x1 + b.x2) / 2,
      cy = (b.y1 + b.y2) / 2
    for (const point of path.commands) {
      for (const [x, y] of [
        ['x', 'y'],
        ['x1', 'y1']
      ]) {
        if (x in point) [point[x], point[y]] = [cx - point[y] + cy, cy + point[x] - cx]
      }
    }
  }
  const { x1, x2, y1, y2 } = path.getBoundingBox()
  const x = Math.floor(x1),
    y = Math.floor(y1)
  const w = Math.ceil(x2) - x,
    h = Math.ceil(y2) - y
  const lines = edges(path.commands)
  const values = new Float32Array(w * h)
  const samples = 4
  for (let row = 0; row < h; row++) {
    for (let j = 0; j < samples; j++) {
      const scan = row + y + (j + 0.5) / samples
      const hits = []
      for (const seg of lines) {
        if (seg.y > scan === seg.b > scan) continue
        hits.push([seg.x - x + ((seg.a - seg.x) * (scan - seg.y)) / (seg.b - seg.y), seg.b > seg.y ? 1 : -1])
      }
      hits.sort((a, b) => a[0] - b[0])
      let winding = 0,
        left
      for (const [right, sign] of hits) {
        if (winding === 0) left = right
        winding += sign
        if (winding !== 0) continue
        for (let k = Math.max(0, Math.floor(left)); k < Math.min(w, right); k++) {
          values[row * w + k] += Math.min(k + 1, right) - Math.max(k, left)
        }
      }
    }
  }
  return {
    metrics: [offset, x, y, w, h, advance],
    data: Buffer.from(values.map((v) => Math.round((v * 255) / samples)))
  }
}

function atlas(size, bold, chars) {
  const id = 'f' + size + '_' + bold
  const key = id + [...chars].sort().join('')
  if (cache.has(key)) return cache.get(key)
  const data = [],
    glyphs = []
  let offset = 0
  for (const char of alphabet) {
    if (!chars.has(char) && char !== '?') {
      glyphs.push('{0}')
      continue
    }
    if (symbols.includes(char)) {
      const result = sign(char, size, bold, offset)
      data.push(result.data)
      offset += result.data.length
      glyphs.push('{' + result.metrics.join(',') + '}')
      continue
    }
    const font = face(bold, greek.includes(char) ? 'greek' : char === 'Ÿ' ? 'latin-ext' : 'latin')
    const mapped = char === '→' ? '↑' : char === '←' ? '↓' : char
    const glyph = font.charToGlyph(font.charToGlyphIndex(mapped) ? mapped : '?')
    const advance = Math.round((glyph.advanceWidth * size) / font.unitsPerEm)
    const result = raster(glyph, size, offset, advance, mapped !== char)
    data.push(result.data)
    offset += result.data.length
    glyphs.push('{' + result.metrics.join(',') + '}')
  }
  const result = {
    table:
      'static const Glyph ' +
      id +
      '[] = {' +
      glyphs.join(',') +
      '};\n' +
      'static const u8 ' +
      id +
      '_alpha[] = ' +
      bytes(Buffer.concat(data)) +
      ';\n',
    ref: '{' + [size, bold, id, id + '_alpha'].join(',') + '}'
  }
  if (cache.size >= 24) cache.delete(cache.keys().next().value)
  cache.set(key, result)
  return result
}

export function fonts(pairs) {
  const all = [...pairs].map(([key, chars]) => atlas(...key.split('/').map(Number), chars))
  return (
    'static const u16 extra_chars[] = {' +
    [...extra].map((c) => c.charCodeAt(0)).join(',') +
    '};\n' +
    all.map((a) => a.table).join('') +
    'static const Font fonts[] = {' +
    all.map((a) => a.ref).join(',') +
    '};\n'
  )
}
