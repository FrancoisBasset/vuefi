import postcss from 'postcss'

// Low-priority defaults, shared by font collection and native code generation.
// Inherited values are supplied by the parent node unless overridden here.
const baseSize = 16
export const defaultFont = `${baseSize}/0`

function defaults(kind, root, tag, type) {
  const fields = root ? { size: baseSize } : {}
  if (kind === 'MEDIA') fields.outline_width = 2
  if (root && kind !== 'MEDIA' && kind !== 'PICTURE' && kind !== 'BUTTON' && kind !== 'INPUT') {
    Object.assign(fields, { px: 8, py: 8, gap: 8 })
  }
  if (/^h[1-6]$/.test(tag))
    Object.assign(fields, { size: [0, 32, 24, 20, 16, 14, 12][Number(tag[1])], bold: 1 })
  if (['b', 'strong', 'dt', 'th', 'caption'].includes(tag)) fields.bold = 1
  if (['em', 'i', 'var', 'dfn', 'address', 'cite'].includes(tag)) fields.italic = 1
  if (['code', 'samp', 'kbd', 'pre'].includes(tag)) fields.mono = 1
  if (tag === 'mark') Object.assign(fields, { bg: 0xffff00, color: 0 })
  if (tag === 'a') Object.assign(fields, { color: 0x0000ee, decoration: 1, outline_width: 1 })
  if (['u', 'ins'].includes(tag)) fields.decoration = 1
  if (['s', 'del'].includes(tag)) fields.decoration = 2
  if (['small', 'sup', 'sub', 'rt', 'figcaption'].includes(tag)) fields.size = tag === 'rt' ? 10 : 13
  if (tag === 'sup' || tag === 'sub') fields.shift = tag === 'sup' ? -4 : 4
  if (['ol', 'ul', 'menu'].includes(tag)) Object.assign(fields, { px: 32, gap: 4 })
  if (['blockquote', 'dd'].includes(tag)) fields.px = 24
  if (tag === 'hr') Object.assign(fields, { height: 1, bg: 0x888888 })
  if (tag === 'kbd')
    Object.assign(fields, {
      px: 4,
      py: 2,
      border: 1,
      radius: 3,
      stroke: 0xaaaaaa,
      bg: 0xf5f5f5,
      color: 0x222222
    })
  if (tag === 'th' || tag === 'td') Object.assign(fields, { px: 6, py: 4 })
  if (tag === 'th' || tag === 'caption' || tag === 'rt') fields.text_align = 1
  if (tag === 'caption') fields.py = 6
  if (kind === 'BUTTON' || kind === 'INPUT' || tag === 'button') {
    const button = kind === 'BUTTON' || tag === 'button'
    Object.assign(fields, {
      px: button ? 10 : 5,
      py: 4,
      bg: button ? 0xefefef : 0xffffff,
      color: 0,
      border: 1,
      stroke: 0x767676,
      outline_width: 2
    })
    if (button) fields.text_align = 1
  }
  if (kind === 'GAUGE')
    Object.assign(fields, {
      color: tag === 'progress' ? 0x2965bd : 0x238044,
      bg: 0xe6e6e6,
      border: 1,
      stroke: 0xb8b8b8,
      radius: 5
    })
  if (tag === 'fieldset' || tag === 'dialog')
    Object.assign(fields, { px: 12, py: 12, gap: 8, border: 1, stroke: 0x767676, bg: 0xffffff, color: 0 })
  if (tag === 'label' && kind === 'BOX') Object.assign(fields, { gap: 6, row: 1, align: 1 })
  if (tag === 'dialog') Object.assign(fields, { max_width: 480 })
  if (tag === 'summary')
    Object.assign(fields, { bg: 0x1000000, px: 20, py: 4, border: 0, text_align: 0, outline_width: 1 })
  if (type === 'radio' || type === 'checkbox')
    Object.assign(fields, { px: 0, py: 0, radius: type === 'radio' ? 64 : 2 })
  if (type === 'range') Object.assign(fields, { px: 0, py: 0, bg: 0x1000000, border: 0 })
  return fields
}

const colors = new Map(
  Object.entries({
    white: 0xffffff,
    black: 0,
    red: 0xff0000,
    green: 0x008000,
    blue: 0x0000ff,
    yellow: 0xffff00,
    gray: 0x808080,
    grey: 0x808080,
    orange: 0xffa500,
    purple: 0x800080
  })
)

function declaration(prop, raw, fail) {
  const value = raw.trim().toLowerCase()
  function invalid(expected) {
    fail(`Invalid ${prop} value "${raw}". Expected ${expected}.`)
  }
  function color() {
    if (colors.has(value)) return colors.get(value)
    if (value === 'transparent' && prop.startsWith('background')) return 0x1000000
    if (/^#[0-9a-f]{6}$/.test(value)) return Number.parseInt(value.slice(1), 16)
    if (/^#[0-9a-f]{3}$/.test(value)) return Number.parseInt(value.slice(1).replace(/./g, '$&$&'), 16)
    invalid('#rgb, #rrggbb or a supported color name')
  }
  function px(text = value, max = 4096, min = 0) {
    if (!/^(?:\d+px|0)$/.test(text)) invalid('whole pixels, for example 12px')
    const n = parseInt(text)
    if (n < min || n > max) invalid(`${min}..${max}px`)
    return n
  }
  function oneOf(values) {
    if (!Object.hasOwn(values, value)) invalid(Object.keys(values).join(' / '))
    return values[value]
  }
  const align = { start: 0, 'flex-start': 0, center: 1, end: 2, 'flex-end': 2 }
  switch (prop) {
    case 'background':
    case 'background-color':
      return { bg: color() }
    case 'color':
      return { color: color() }
    case 'border-color':
      return { stroke: color() }
    case 'outline-color':
      return { outline_color: color() }
    case 'outline-width':
      return { outline_width: px(value, 16) }
    case 'border-width':
      return { border: px(value, 16) }
    case 'border-radius':
      return { radius: px(value, 512) }
    case 'gap':
      return { gap: px() }
    case 'letter-spacing':
      return { spacing: px(value, 24) }
    case 'font-size':
      return { size: px(value, 96, 10) }
    case 'font-family':
      return { mono: oneOf({ monospace: 1, 'sans-serif': 0, inter: 0, 'system-ui': 0 }) }
    case 'font-style':
      return { italic: oneOf({ normal: 0, italic: 1, oblique: 1 }) }
    case 'text-decoration':
    case 'text-decoration-line':
      return { decoration: oneOf({ none: 0, underline: 1, 'line-through': 2, overline: 3 }) }
    case 'white-space':
      return { preserve: oneOf({ normal: 0, 'pre-wrap': 1, pre: 2, nowrap: 3 }) }
    case 'line-height':
      return { line_height: px(value, 512, 1) }
    case 'font-weight':
      return { bold: oneOf({ normal: 0, 400: 0, bold: 1, 700: 1 }) }
    case 'padding': {
      const parts = value.split(/\s+/)
      if (parts.length > 2) invalid('one or two pixel values')
      return { py: px(parts[0]), px: px(parts[1] ?? parts[0]) }
    }
    case 'width':
    case 'height': {
      if (/^(?:[1-9]\d?|100)%$/.test(value)) return { [prop]: -parseInt(value) }
      return { [prop]: value === 'auto' ? 0 : px(value, 8192, 1) }
    }
    case 'max-width':
      return { max_width: px(value, 8192, 1) }
    case 'display':
      return { layout: oneOf({ flex: 1, block: 1, inline: 2, 'inline-block': 2 }) }
    case 'flex':
    case 'flex-grow':
      if (!/^[0-9]$/.test(value)) invalid('a weight from 0 to 9')
      return { grow: Number(value) }
    case 'flex-direction':
      return { layout: 1, row: oneOf({ row: 1, column: 0 }) }
    case 'align-items':
      return { align: oneOf({ ...align, stretch: 3 }) }
    case 'justify-content':
      return { justify: oneOf({ ...align, 'space-between': 4 }) }
    case 'text-align':
      return { text_align: oneOf({ left: 0, center: 1, right: 2 }) }
    default:
      fail(`Unsupported CSS property "${prop}". See docs/syntax.md for native layout options.`)
  }
}

export function parseStyles(source) {
  const { style, fail } = source
  if (!style) return []
  function at(pos) {
    return {
      line: style.start.line + pos.line - 1,
      column: pos.column + (pos.line === 1 ? style.start.column - 1 : 0)
    }
  }
  let css
  try {
    css = postcss.parse(style.source, { from: undefined })
  } catch (e) {
    fail(at(e), e.reason)
  }
  const rules = []
  for (const rule of css.nodes) {
    if (rule.type === 'comment') continue
    if (rule.type !== 'rule') fail(at(rule.source.start), 'Only native style rules are supported.')
    const fields = {}
    for (const d of rule.nodes) {
      if (d.type === 'comment') continue
      const error = (message) => fail(at(d.source.start), message)
      if (d.type !== 'decl' || d.important) error('Nested rules and !important are unsupported.')
      Object.assign(fields, declaration(d.prop, d.value, error))
    }
    for (const selector of rule.selectors) {
      if (!/^(?:\.[A-Za-z_][\w-]*|[a-z][a-z0-9]*)$/.test(selector))
        fail(at(rule.source.start), 'Use a single tag or .class selector.')
      rules.push({ selector, fields })
    }
  }
  return rules.sort((a, b) => Number(a.selector.startsWith('.')) - Number(b.selector.startsWith('.')))
}

export function styleFor(rules, tag, classes, kind, root, type) {
  const names = new Set(
    classes
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .map((s) => '.' + s)
  )
  const fields = {}
  for (const { selector, fields: values } of rules)
    if (selector === tag || names.has(selector)) Object.assign(fields, values)
  if (kind === 'BUTTON' && fields.bg === undefined) fields.hover_bg = 0xe4e4e4
  return { ...defaults(kind, root, tag, type), ...fields }
}
