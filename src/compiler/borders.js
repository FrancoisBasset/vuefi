// Only allow validated sides in generated field names. Negative edge
// values mean "use the common field", including while animating it.
const sides = ['top', 'right', 'bottom', 'left']
const kinds = { solid: 0, none: 1, hidden: 5, dashed: 2, dotted: 3, double: 4 }
const widths = { thin: 1, medium: 3, thick: 5 }

export function edgeIndex(prop) {
  return sides.indexOf(prop.split('-')[1])
}
export function borderDeclaration(prop, value, px, parts, color, invalid) {
  const m = /^border(?:-(top|right|bottom|left))?(?:-(style|width|color))?$/.exec(prop)
  if (!m) return null
  const side = sides.indexOf(m[1])
  const entries = parts(value, /\s/)
  function width(s) {
    return Object.hasOwn(widths, s) ? widths[s] : px(s, 32)
  }
  function field(axis, name, data) {
    return { [axis < 0 ? name : `edge[${axis}].${name}`]: data }
  }
  function single(axis, type, s) {
    if (type === 'width') return field(axis, 'border', width(s))
    if (type === 'style') {
      if (!Object.hasOwn(kinds, s)) invalid('solid, dashed, dotted, double, hidden or none')
      return field(axis, 'pattern', kinds[s])
    }
    const ink = color('stroke', s)
    return { ...field(axis, 'stroke', ink.stroke), ...field(axis, 'stroke_alpha', ink.stroke_alpha) }
  }
  if (m[2]) {
    if (entries.length === 1) return single(side, m[2], entries[0])
    if (side !== -1 || !entries.length || entries.length > 4)
      invalid('one value per side, in top-right-bottom-left order')
    const [a, b = a, c = a, d = b] = entries
    return Object.assign({}, ...[a, b, c, d].map((s, i) => single(i, m[2], s)))
  }
  if (!entries.length || entries.length > 3)
    invalid('a width, style and optional color, for example 2px dashed #345')
  let size, mode, ink
  for (const s of entries) {
    if (Object.hasOwn(kinds, s)) {
      if (mode) invalid('one border style')
      mode = s
    } else if (Object.hasOwn(widths, s) || /^[.\d]/.test(s)) {
      if (size) invalid('one border width')
      size = s
    } else {
      if (ink) invalid('one border color')
      ink = s
    }
  }
  return {
    ...single(side, 'width', size ?? (mode === 'none' || mode === 'hidden' ? '0' : 'medium')),
    ...single(side, 'style', mode ?? 'solid'),
    ...(ink ? single(side, 'color', ink) : {})
  }
}

// A later shorthand clears preceding side declarations even when the rules
// ended up in separate conditional layers. Other fields remain inherited.
export function resetEdges(fields, active) {
  let result = fields
  for (const name of Object.keys(fields)) {
    if (name.startsWith('edge[')) active.add(name)
    else if (['border', 'stroke', 'stroke_alpha', 'pattern'].includes(name)) {
      for (const field of active) {
        if (!field.endsWith('.' + name)) continue
        if (result === fields) result = { ...fields }
        result[field] = -1
      }
    }
  }
  return result
}
