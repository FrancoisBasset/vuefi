// Convert Tailwind's declarations after custom-property resolution. Reuse
// VueFI's ordinary validators for every field that can reach the renderer.
import postcss from 'postcss'
import { declaration } from '../declarations.js'
import { dimensionExpression } from '../lengths.js'

const transition = /^transition-(property|duration|timing-function|delay)$/
const grouped = ['--vf-property', '--vf-duration', '--vf-timing-function', '--vf-delay']
export const localProperties = grouped
export function utilityValues(nodes, fail) {
  const values = []
  let timed = false
  for (const node of nodes) {
    if (node.type === 'comment') continue
    if (node.type !== 'decl') fail('Expected a CSS declaration.')
    const { prop, value, important } = node
    const raw =
      prop === 'background-image'
        ? value.replace('var(--tw-gradient-stops)', 'var(--tw-gradient-stops, transparent, transparent)')
        : value
    if (prop === '-webkit-user-select' || prop === '-webkit-backdrop-filter') continue
    const time = transition.exec(prop)
    if (time) {
      // Collect all four independently cascaded longhands. A responsive
      // duration may change while the affected fields stay constant.
      values.push({ prop: '--vf-' + time[1], raw, important, custom: true, utility: true, fail })
      timed = true
    } else
      values.push({
        prop,
        raw,
        important,
        composed: prop === 'transform' && raw.includes('var(--tw-skew'),
        custom: prop.startsWith('--'),
        utility: true,
        fail
      })
  }
  if (timed)
    values.push({
      prop: 'transition',
      raw: 'var(--vf-property, all)|var(--vf-duration, 0s)|var(--vf-timing-function, ease)|var(--vf-delay, 0s)',
      important: nodes.some((n) => n.important),
      utility: true,
      combined: true,
      fail
    })
  return values
}

// Parse only balanced CSS math, never evaluate candidate strings as code.
// Mixed lengths (e.g. 50% - 1rem) continue through the layout engine.
function arithmetic(raw, fail) {
  let out = '',
    start = 0
  for (;;) {
    const pos = raw.indexOf('calc(', start)
    if (pos < 0) return out + raw.slice(start)
    out += raw.slice(start, pos)
    let end = pos + 5,
      depth = 1
    while (depth && end < raw.length) {
      if (raw[end] === '(') depth++
      if (raw[end] === ')') depth--
      end++
    }
    const expression = raw.slice(pos, end)
    const result = dimensionExpression(expression, fail, true)
    if (typeof result === 'number') out += Number(result.toFixed(6))
    else if (result.type === 'calc') {
      const { px, em, vw, vh, percent } = result
      const nonzero = [
        ['px', px / 100000],
        ['em', em / 100000],
        ['vw', vw / 1000],
        ['vh', vh / 1000],
        ['%', percent / 100]
      ].filter(([, n]) => n)
      out += !nonzero.length ? '0px' : nonzero.length === 1 ? nonzero[0][1] + nonzero[0][0] : expression
    } else out += expression
    start = end
  }
}

function logical(prop, raw, fail) {
  const radius = /^border-(start|end)-(start|end)-radius$/.exec(prop)
  if (radius)
    return declaration(
      'border-' +
        (radius[1] === 'start' ? 'top' : 'bottom') +
        '-' +
        (radius[2] === 'start' ? 'left' : 'right') +
        '-radius',
      raw,
      fail
    )
  const match =
    /^(padding|margin|inset|border)-(inline|block)(?:-(start|end))?(-(?:width|color|style))?$/.exec(prop)
  if (!match) return null
  const [, prefix, axis, side, suffix = ''] = match
  const sides = axis === 'inline' ? ['left', 'right'] : ['top', 'bottom']
  const values = postcss.list.space(raw)
  if (values.length > (side ? 1 : 2)) fail('Use one length or a start and end value for ' + prop + '.')
  const fields = {}
  for (const [i, edge] of sides.entries()) {
    if (side && side !== ['start', 'end'][i]) continue
    Object.assign(
      fields,
      declaration((prefix === 'inset' ? '' : prefix + '-') + edge + suffix, values[i] ?? values[0], fail)
    )
  }
  return fields
}

function transform(prop, raw, fail) {
  const keys = {
    scale: ['sx', 'sy'],
    translate: ['tx', 'ty', 'tx_percent', 'ty_percent'],
    rotate: ['rotation']
  }
  if (prop === 'scale') raw = raw.replace(/(-?[\d.]+)%/g, (_, n) => String(Number(n) / 100))
  const fields = declaration('transform', raw === 'none' ? 'none' : prop + '(' + raw + ')', fail)
  return Object.fromEntries(keys[prop].map((k) => [k, fields[k]]))
}

function transitions(raw, fail) {
  const parts = raw.split('|')
  if (parts.length !== 4) fail('Use a transition property, time and easing.')
  const [props, times, curves, delays] = parts.map((s) => postcss.list.comma(s))
  if (props[0] === 'none') return { transition: 0 }
  const items = new Map()
  for (const [i, name] of props.entries()) {
    // Official grouped utilities also list browser-only properties. Keep
    // the native interpolators in CSS order, once per group of fields.
    const group = /^(translate|scale|rotate)$/.test(name) ? 'transform' : name
    if (
      props.length > 1 &&
      /^(?:outline-color|text-decoration-color|fill|stroke|--tw-gradient-\w+|box-shadow|-webkit-backdrop-filter|backdrop-filter|display|content-visibility|overlay|pointer-events)$/.test(
        group
      )
    )
      continue
    items.set(
      group,
      [group, times[i % times.length], curves[i % curves.length], delays[i % delays.length]].join(' ')
    )
  }
  if (!items.size) fail('This transition has no native interpolator.')
  return declaration('transition', [...items.values()].join(', '), fail)
}

export function utilityFields({ prop, raw, combined, composed, fail }) {
  let value = raw.trim()
  if (combined) return transitions(value, fail)
  if (/^(?:content|font-family)$/.test(prop) || /^url\(/i.test(value)) return declaration(prop, value, fail)
  if (prop.includes('radius') && value === 'calc(infinity * 1px)') value = '50%'
  // A repeated end span is discarded by the grid placement conflict rules.
  if (prop === 'grid-column' || prop === 'grid-row') value = value.replace(/^(span \d+) \/ \1$/, '$1')
  value = value.replace(/calc\((-?[\d.]+)(deg|rad|turn) \* -1\)/g, (_, n, u) => String(-Number(n)) + u)
  if (prop === 'transform') value = value.replace(/^translateZ\(0\)\s*/i, '') || 'none'
  value = arithmetic(value.replace(/(\d)[dls](v[hw])\b/g, '$1$2'), fail)
  if (/^(?:translate|scale|rotate|transform|grid-template-(?:columns|rows))$/.test(prop)) {
    value = value.replace(/(-?[\d.]+)rem\b/g, (_, n) => Number(n) * 16 + 'px')
    if (/^(?:translate|scale|rotate)$/.test(prop)) return transform(prop, value, fail)
  }
  // Only strip the interpolation space from the gradient header. A stop
  // may itself contain color-mix(in srgb, …), including the very first one.
  if (prop === 'background-image')
    value = value.replace(
      /^((?:linear|radial|conic)-gradient\()([^(),]* )?in (?:oklab|srgb),\s*/,
      (_, fn, position) => (position ? fn + position.trim() + ', ' : fn)
    )
  if ((prop === 'filter' || prop === 'backdrop-filter') && !value) value = 'none'
  if (composed) {
    const { skew_x, skew_y, rotation } = declaration('transform', value, fail)
    return { skew_x, skew_y, ...(rotation ? { rotation } : {}) }
  }
  if (prop === 'letter-spacing' && value === 'normal') value = '0'
  return logical(prop, value, fail) ?? declaration(prop, value, fail)
}
