// Static display lists. Relative units are resolved against the element and
// screen at paint time. Only numeric lengths, colors and flags reach C.
import postcss from 'postcss'
import { parseColor } from './colors.js'

const units = ['px', 'em', 'vw', 'vh']
function length(value, limit, signed, fail) {
  const match = /^(-?(?:\d+(?:\.\d+)?|\.\d+))(px|rem|em|vw|vh)$/.exec(value === '0' ? '0px' : value)
  if (!match) fail('Use px, rem, em, vw or vh lengths in a shadow.')
  const unit = Math.max(0, units.indexOf(match[2]))
  const scale = match[2] === 'rem' ? 16 : [1, 1000, 100, 100][unit]
  const n = Math.round(Number(match[1]) * scale)
  if ((!signed && n < 0) || Math.abs(n) > [limit, 256000, 10000, 10000][unit])
    fail(
      'Keep shadow offsets within ±512px, spread within ±128px and blur within ' +
        (signed ? 128 : limit) +
        'px.'
    )
  return [n, unit]
}

export function shadows(value, text, fail) {
  if (value === 'none') return 0
  const layers = postcss.list.comma(value)
  if (!layers.length || layers.length > 12) fail('Use one to twelve shadows.')
  const items = []
  let inset = 0,
    pad = 0
  // CSS paints the first shadow on top.
  for (const layer of layers.reverse()) {
    let inner = false,
      color
    const dims = []
    for (const word of postcss.list.space(layer)) {
      if (word === 'inset' && !text && !inner) inner = true
      else if (/^-?[.\d]/.test(word)) dims.push(word)
      else if (color === undefined) color = word
      else fail('Use one color per shadow.')
    }
    if (dims.length < 2 || dims.length > (text ? 3 : 4))
      fail(
        text
          ? 'Use x y [blur] color for text-shadow.'
          : 'Use [inset] x y [blur [spread]] color for box-shadow.'
      )
    const current = !color || color === 'currentcolor'
    const ink = current ? 0 : parseColor(color, fail)
    const limits = [512, 512, text ? 16 : 128, 128]
    const lengths = limits.map((limit, i) => length(dims[i] ?? '0', limit, i !== 2, fail))
    if (!current && !(ink >>> 24)) continue
    if (inner) inset = 1
    else {
      const [x, y, b, r] = lengths.map(([v, u], i) => (u ? limits[i] : v))
      pad = Math.max(pad, Math.abs(x) + b + r, Math.abs(y) + b + r)
    }
    items.push({ lengths, inner: Number(inner), current: Number(current), ink })
  }
  return items.length ? { type: 'shadows', items, hasInset: inset, pad } : 0
}

export function shadowAsset(id, { items, hasInset, pad }) {
  const entries = items.map(({ lengths, inner, current, ink }) => {
    const args = lengths.map(([v, u]) => '{' + v + ',' + u + '}').join(',')
    return '{' + args + ',' + inner + ',' + current + ',' + ink + 'u}'
  })
  return (
    'static const Shadow ' +
    id +
    '_items[]={' +
    entries.join(',') +
    '}; static const ShadowList ' +
    id +
    '={' +
    [items.length, hasInset, pad, id + '_items'].join(',') +
    '};'
  )
}
