import { symbols, greek, sign } from './symbols.js'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import opentype from 'opentype.js'

const require = createRequire(import.meta.url)
const faces = new Map()
const cache = new Map()
const extra = 'ŒœŸ€‘’“”–—…•→←↑↓−' + greek + symbols
export const alphabet = Array.from({ length: 224 }, (_, i) => String.fromCharCode(i + 32)).join('') + extra
const symbolsFonts = ['emoji', 'symbols', 'math', 'braille']
const extended = [
  'latin-ext',
  'cyrillic',
  'cyrillic-ext',
  'greek',
  'greek-ext',
  'vietnamese',
  'latin',
  ...symbolsFonts
]
const lookup = new Map()
function nativeSubset(char) {
  if (!lookup.has(char)) {
    const subset = extended.find((name) => face(0, name).charToGlyphIndex(char))
    lookup.set(char, subset)
  }
  return lookup.get(char)
}
function customFace(families, char, bold) {
  for (const entry of families) {
    const typeface = entry.fonts[bold] ?? entry.fonts[1 - bold]
    if (typeface?.charToGlyphIndex(char)) return typeface
  }
}
export function supported(char, build) {
  if (
    !char ||
    char.length !== (char.codePointAt(0) > 0xffff ? 2 : 1) ||
    /[\x00-\x1f\x7f-\x9f\ud800-\udfff\u200d\u{e0000}-\u{e007f}\p{Emoji_Modifier}\p{Regional_Indicator}]/u.test(
      char
    )
  )
    return false
  if (alphabet.includes(char)) return true
  if (
    !nativeSubset(char) &&
    !customFace(build?.families || [], char, 0) &&
    !customFace(build?.families || [], char, 1)
  )
    return false
  if (build) {
    build.extraGlyphs.add(char)
    if (build.extraGlyphs.size > 2048) throw new Error('Use at most 2048 extra glyphs per app.')
  }
  return true
}

export function bytes(data) {
  return '"' + Buffer.from(data).toString('hex').replace(/../g, '\\x$&') + '"'
}

function face(bold, subset = 'latin') {
  if (symbolsFonts.includes(subset)) {
    if (!faces.has(subset)) {
      const file = fileURLToPath(new URL('./fonts/' + subset + '.woff', import.meta.url))
      faces.set(subset, opentype.loadSync(file))
    }
    return faces.get(subset)
  }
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
    } else if (c.type === 'C') {
      const px = x,
        py = y
      for (let i = 1; i <= 12; i++) {
        const t = i / 12,
          s = 1 - t
        line(
          px * s * s * s + 3 * c.x1 * s * s * t + 3 * c.x2 * s * t * t + c.x * t * t * t,
          py * s * s * s + 3 * c.y1 * s * s * t + 3 * c.y2 * s * t * t + c.y * t * t * t
        )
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
  if (
    ![x, y, w, h, advance].every(Number.isFinite) ||
    w * h > 512 * 512 ||
    Math.max(Math.abs(x), Math.abs(y), Math.abs(advance), w, h) > 8192 ||
    path.commands.length > 8192
  )
    throw new Error('Font outline exceeds the native glyph budget.')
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

function atlas(size, bold, family, chars, extendedChars, families, order) {
  const id = 'f' + size + '_' + bold + '_' + family
  const key = id + ':' + extendedChars + ':' + [...chars].sort().join('')
  const reusable = !families.length
  if (reusable && cache.has(key)) return cache.get(key)
  const custom = families[family - 1]?.fonts
  const primary = custom?.[bold] ?? custom?.[1 - bold]
  const data = [],
    glyphs = []
  let offset = 0
  for (const char of order) {
    if (!chars.has(char) && char !== '?' && !extendedChars.includes(char)) {
      glyphs.push('{0}')
      continue
    }
    const own = primary?.charToGlyphIndex(char) ? primary : undefined
    if (!own && symbols.includes(char)) {
      const result = sign(char, size, bold, offset)
      data.push(result.data)
      offset += result.data.length
      glyphs.push('{' + result.metrics.join(',') + '}')
      continue
    }
    const mapped = own ? char : char === '→' ? '↑' : char === '←' ? '↓' : char
    const subset = greek.includes(char)
      ? 'greek'
      : char === 'Ÿ'
        ? 'latin-ext'
        : !alphabet.includes(char)
          ? nativeSubset(char)
          : 'latin'
    let font = own ?? (subset ? face(bold, subset) : null)
    if (!font?.charToGlyphIndex(mapped))
      font = customFace(families, char, bold) ?? customFace(families, char, 1 - bold) ?? face(bold)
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
    ref: '{' + [size, bold, family, id, id + '_alpha'].join(',') + '}',
    bytes: offset
  }
  if (cache.size >= 24) cache.delete(cache.keys().next().value)
  if (reusable) cache.set(key, result)
  return result
}

// Only classify characters available in the app. Each entry describes a
// letter, a decimal digit, or a neutral character for the simple run layout.
function directionTable(order) {
  const values = Array.from(order, (c) =>
    /\p{Decimal_Number}/u.test(c)
      ? 3
      : !/\p{Letter}/u.test(c)
        ? 0
        : /[\p{Script=Hebrew}\p{Script=Arabic}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}\p{Script=Samaritan}\p{Script=Mandaic}]/u.test(
              c
            )
          ? 2
          : 1
  )
  return `static const u8 char_directions[]={${values.join(',')}};\n`
}
export function fonts(pairs, { families = [], extraGlyphs = [], features } = {}) {
  const extendedChars = [...extraGlyphs].sort().join('')
  // Keep the Latin-1 block directly addressable. Beyond it, binary search
  // the same code-point order in every size, weight and direction table.
  const points = [...new Set(extra + extendedChars)].map((c) => c.codePointAt(0)).sort((a, b) => a - b)
  const order = alphabet.slice(0, 224) + String.fromCodePoint(...points)
  let budget = 0
  const all = [...pairs].map(([key, chars]) => {
    const [size, bold, family = 0] = key.split('/').map(Number)
    const compiled = atlas(size, bold, family, chars, extendedChars, families, order)
    budget += compiled.bytes
    if (budget > 16 * 1024 * 1024)
      throw new Error('Use fewer glyphs or sizes. The font mask budget is 16 MiB.')
    return compiled
  })
  return (
    'static const ' +
    (points.at(-1) > 65535 ? 'u32' : 'u16') +
    ' extra_chars[] = {' +
    points.join(',') +
    '};\n' +
    (features?.has('DIRECTION') ? directionTable(order) : '') +
    all.map((a) => a.table).join('') +
    'static const Font fonts[] = {' +
    all.map((a) => a.ref).join(',') +
    '};\n'
  )
}
