// Color constants use AARRGGBB. Host parsing keeps CSS syntax and
// floating-point conversions out of the application's string parser.
const named = new Map(
  Object.entries({
    transparent: 0,
    black: 0x000000,
    white: 0xffffff,
    silver: 0xc0c0c0,
    gray: 0x808080,
    maroon: 0x800000,
    red: 0xff0000,
    purple: 0x800080,
    fuchsia: 0xff00ff,
    green: 0x008000,
    lime: 0x00ff00,
    olive: 0x808000,
    yellow: 0xffff00,
    navy: 0x000080,
    blue: 0x0000ff,
    teal: 0x008080,
    aqua: 0x00ffff,
    cyan: 0x00ffff,
    magenta: 0xff00ff,
    orange: 0xffa500,
    coral: 0xff7f50,
    tomato: 0xff6347,
    indigo: 0x4b0082,
    violet: 0xee82ee,
    pink: 0xffc0cb,
    gold: 0xffd700,
    salmon: 0xfa8072,
    brown: 0xa52a2a,
    khaki: 0xf0e68c,
    beige: 0xf5f5dc,
    ivory: 0xfffff0,
    crimson: 0xdc143c,
    turquoise: 0x40e0d0,
    steelblue: 0x4682b4,
    skyblue: 0x87ceeb,
    royalblue: 0x4169e1,
    dodgerblue: 0x1e90ff,
    cornflowerblue: 0x6495ed,
    midnightblue: 0x191970,
    slateblue: 0x6a5acd,
    slategray: 0x708090,
    lightgray: 0xd3d3d3,
    darkgray: 0xa9a9a9,
    darkblue: 0x00008b,
    darkgreen: 0x006400,
    darkred: 0x8b0000,
    whitesmoke: 0xf5f5f5,
    aliceblue: 0xf0f8ff,
    lightblue: 0xadd8e6,
    lightgreen: 0x90ee90,
    rebeccapurple: 0x663399,
    hotpink: 0xff69b4,
    seagreen: 0x2e8b57,
    orchid: 0xda70d6
  })
)
// OKLCH is the native format of the Tailwind v4 palette. Use Ottosson's
// inverse OKLab transform (https://bottosson.github.io/posts/oklab/) and
// clip each linear channel to the sRGB gamut before 8-bit encoding.
function oklch(light, chroma, hue) {
  const a = chroma * Math.cos(hue),
    b = chroma * Math.sin(hue)
  const l = (light + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const m = (light - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const s = (light - 0.0894841775 * a - 1.291485548 * b) ** 3
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s
  ].map((c) => {
    const clipped = Math.min(1, Math.max(0, c))
    return Math.round(255 * (clipped <= 0.0031308 ? 12.92 * clipped : 1.055 * clipped ** (1 / 2.4) - 0.055))
  })
}
export function parseColor(raw, fail, depth = 0) {
  const value = raw.trim().toLowerCase().replace(/grey$/, 'gray')
  const invalid = () =>
    fail(`Invalid color "${raw}". Use a named color, hex, rgb(), rgba(), hsl(), hsla() or oklch().`)
  if (value === 'transparent') return 0
  if (named.has(value)) return 0xff000000 + named.get(value)
  if (/^#(?:[a-f0-9]{3,4}|[a-f0-9]{6}|[a-f0-9]{8})$/.test(value)) {
    const hex = value.length <= 5 ? value.slice(1).replace(/./g, '$&$&') : value.slice(1)
    return parseInt((hex.slice(6) || 'ff') + hex.slice(0, 6), 16)
  }
  // Mixing with transparent only changes premultiplied opacity.
  const mix = /^color-mix\(in (?:srgb|oklab),\s*(.+)\s+([\d.]+)%,\s*transparent\)$/.exec(value)
  if (mix) {
    const ratio = Number(mix[2]) / 100
    if (depth > 6 || !Number.isFinite(ratio) || ratio > 1) invalid()
    const ink = parseColor(mix[1], fail, depth + 1)
    return Math.round((ink >>> 24) * ratio) * 0x1000000 + (ink & 0xffffff)
  }
  const m = /^(rgba?|hsla?|oklch)\(([^()]+)\)$/.exec(value)
  if (!m) invalid()
  const parts = m[2].trim().split(/\s*[,\/]\s*|\s+/)
  if (parts.length < 3 || parts.length > 4) invalid()
  function number(s, limit, unit = '') {
    if (unit && !s.endsWith(unit)) invalid()
    const n = unit ? s.slice(0, -unit.length) : s
    if (!/^-?(?:\d+(?:\.\d*)?|\.\d+)$/.test(n) || !Number.isFinite(Number(n))) invalid()
    if (limit && (Number(n) < 0 || Number(n) > limit)) invalid()
    return Number(n)
  }
  const percent = (s) => number(s, 100, '%') / 100
  const alpha = parts[3] ?? '1'
  const a = Math.round(255 * (alpha.endsWith('%') ? percent(alpha) : number(alpha, 1)))
  let rgb
  if (m[1] === 'oklch') {
    const light = parts[0].endsWith('%') ? percent(parts[0]) : number(parts[0], 1)
    const chroma = parts[1].endsWith('%') ? percent(parts[1]) * 0.4 : number(parts[1], 1)
    // Tailwind expresses achromatic swatches as "0 none". A missing
    // hue has value zero when converting a single color to sRGB.
    const hue = parts[2] === 'none' ? 0 : number(parts[2].replace(/deg$/, ''))
    rgb = oklch(light, chroma, ((hue % 360) * Math.PI) / 180)
  } else if (m[1].startsWith('rgb'))
    rgb = parts
      .slice(0, 3)
      .map((s) => (s.endsWith('%') ? Math.round(percent(s) * 255) : Math.round(number(s, 255))))
  else {
    const h = (((number(parts[0].replace(/deg$/, '')) % 360) + 360) % 360) / 30
    const s = percent(parts[1]),
      l = percent(parts[2]),
      a = s * Math.min(l, 1 - l)
    rgb = [0, 8, 4].map((n) => {
      const k = (n + h) % 12
      return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))))
    })
  }
  return (a * 0x1000000 + rgb[0] * 65536 + rgb[1] * 256 + rgb[2]) >>> 0
}
export const colorLiteral = (value, fail) => '0x' + parseColor(value, fail).toString(16) + 'u'
