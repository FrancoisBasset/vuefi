import postcss from 'postcss'
import { keyframes } from './motion.js'
import { typeface } from './typefaces.js'
import { declaration } from './declarations.js'
import { registerSelector } from './selectors.js'
import { mediaQuery } from './images.js'

// Low-priority defaults, shared by font collection and native code generation.
// Inherited values are supplied by the parent node unless overridden here.
const baseSize = 16
export const defaultFont = `${baseSize}/0`

export function defaults(kind, root, tag, type) {
  const fields = root ? { size: baseSize } : {}
  if (kind === 'MEDIA') Object.assign(fields, { outline_width: 2, fit: 1 })
  if (root && kind !== 'MEDIA' && kind !== 'PICTURE' && kind !== 'BUTTON' && kind !== 'INPUT') {
    Object.assign(fields, { px: 8, py: 8, gap: 8 })
  }
  if (/^h[1-6]$/.test(tag))
    Object.assign(fields, { size: [0, 32, 24, 20, 16, 14, 12][Number(tag[1])], bold: 1 })
  if (['b', 'strong', 'dt', 'th', 'caption'].includes(tag)) fields.bold = 1
  if (['em', 'i', 'var', 'dfn', 'address', 'cite'].includes(tag)) fields.italic = 1
  if (['code', 'samp', 'kbd', 'pre'].includes(tag)) fields.mono = 1
  if (tag === 'pre') fields.preserve = 2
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
export function declarations(nodes, error, generated = false) {
  const values = []
  for (const d of nodes) {
    if (d.type === 'comment') continue
    const fail = (m) => error(d, m)
    if (d.type !== 'decl') fail('Use one CSS declaration per property.')
    if (d.prop === 'content' && !generated) fail('Use content only with ::before or ::after.')
    const custom = d.prop.startsWith('--')
    const fields = custom || d.value.includes('var(') ? null : declaration(d.prop, d.value, fail)
    values.push({ prop: d.prop, raw: d.value, important: d.important, fields, custom, fail })
  }
  return values
}
export function inlineStyles(value, fail) {
  let rules
  try {
    rules = postcss.parse('x{' + value + '}', { from: undefined }).nodes
  } catch (e) {
    fail(e.reason)
  }
  if (rules.length !== 1 || rules[0].type !== 'rule') fail('Use declarations inside a style attribute.')
  return declarations(rules[0].nodes, (_, m) => fail(m))
}
export function readStyles(source) {
  const { style, fail } = source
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
  return { css, fail, at }
}
export function parseStyles({ css, fail, at }, component, build) {
  const rules = []
  function visit(nodes, query) {
    for (const rule of nodes) {
      if (rule.type === 'comment') continue
      const error = (message) => fail(at(rule.source.start), message)
      if (
        rule.type === 'atrule' &&
        ['theme', 'source', 'utility', 'custom-variant', 'import'].includes(rule.name)
      )
        error(
          'Enable tailwind in vuefi.config.json to use Tailwind directives. External CSS imports are not supported.'
        )
      if (rule.type === 'atrule' && rule.name === 'keyframes' && rule.nodes) {
        if (query) error('Declare @keyframes outside @media.')
        keyframes(component, rule, declarations, error)
        continue
      }
      if (rule.type === 'atrule' && rule.name === 'font-face' && rule.nodes) {
        if (query) error('Declare @font-face outside @media.')
        typeface(build, component, rule, at(rule.source.start), error)
        continue
      }
      if (rule.type === 'atrule' && rule.name === 'media' && rule.nodes) {
        const test = mediaQuery(rule.params, error)
        visit(rule.nodes, query ? `((${query})&&(${test}))` : test)
        continue
      }
      if (rule.type !== 'rule') error('Use CSS selectors or @media rules.')
      const selectors = rule.selectors.map((name) => registerSelector(name, component, build, error))
      // @apply can itself introduce variants. Keep the surrounding declarations
      // on either side of the insertion in the author's original order.
      let group = []
      function flush() {
        if (!group.length) return
        const values = declarations(
          group,
          (d, m) => fail(at(d.source.start), m),
          selectors.every((s) => s.generated)
        )
        for (const selector of selectors) rules.push({ ...selector, values, query })
        group = []
      }
      for (const d of rule.nodes) {
        if (d.type === 'atrule' && d.name === 'apply' && !d.applied)
          error('Enable tailwind in vuefi.config.json to use @apply.')
        if (!d.applied) group.push(d)
        else {
          flush()
          for (const applied of d.applied)
            rules.push({
              ...applied,
              query: query && applied.query ? `((${query})&&(${applied.query}))` : query || applied.query
            })
        }
      }
      flush()
      if (rules.length > 4096) error('Use at most 4096 CSS selectors per sheet.')
    }
  }
  visit(css.nodes)
  return rules
}
