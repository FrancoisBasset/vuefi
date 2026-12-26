// MathML is presentation markup. Expressions and text still go through the
// ordinary typed compiler, including interpolation, conditions and events.
import { parseColor } from './colors.js'
const layout = new Map(
  Object.entries({
    math: 'ROW',
    mrow: 'ROW',
    mstyle: 'ROW',
    semantics: 'ROW',
    msqrt: 'SQRT',
    mroot: 'ROOT',
    mfrac: 'FRACTION',
    msub: 'SUB',
    msup: 'SUP',
    msubsup: 'BOTH',
    mover: 'OVER',
    munder: 'UNDER',
    munderover: 'LIMITS'
  })
)
const tokens = ['mi', 'mn', 'mo', 'ms', 'mtext']
const arity = new Map([
  ['mroot', 2],
  ['mfrac', 2],
  ['msub', 2],
  ['msup', 2],
  ['msubsup', 3],
  ['mover', 2],
  ['munder', 2],
  ['munderover', 3]
])
const table = new Map([
  ['mtable', 'table'],
  ['mtr', 'tr'],
  ['mtd', 'td']
])
const prop = (el, name) => el.props.find((p) => p.type === 6 && p.name === name)
export function mathTree(ctx, el, level = 0, depth = 0) {
  const { source } = ctx,
    tag = el.tag
  const error = (message) => source.fail(el, message)
  const token = tokens.includes(tag)
  if (depth > 30 || (!token && !layout.has(tag) && !table.has(tag)))
    error(`Unsupported MathML <${tag}>. Use presentation elements.`)
  let children = el.children.filter((c) => c.type !== 3 && (token || c.type !== 2 || c.content.trim()))
  if (tag === 'semantics') {
    if (children.length < 1 || children.slice(1).some((c) => !['annotation'].includes(c.tag)))
      error('Use one expression followed by plain annotations.')
    children = children.slice(0, 1)
  }
  if (
    arity.has(tag) &&
    (children.length !== arity.get(tag) ||
      children.some((c) => c.props?.some((p) => ['for', 'if', 'else-if', 'else'].includes(p.name))))
  )
    error(`<${tag}> requires ${arity.get(tag)} stable children.`)
  if (token && children.some((c) => c.type === 1)) error('Use text or interpolations inside a MathML token.')
  if (!token && children.some((c) => c.type !== 1)) error('Place raw math text inside mi, mn, mo or mtext.')
  if (!token)
    children = children.map((c, i) =>
      mathTree(ctx, c, level + Number(i > 0 && arity.has(tag) && tag !== 'mfrac'), depth + 1)
    )
  if (tag === 'ms') {
    const quote = { type: 2, content: '"', loc: el.loc }
    children = [quote, ...children, quote]
  }
  const styles = {}
  if (tag === 'math') styles.size = 18
  if (tag === 'mo') styles.px = 3
  if (level > 0) styles.size = level === 1 ? 13 : 10
  const variant = prop(el, 'mathvariant')?.value?.content ?? (tag === 'mi' ? 'italic' : null)
  if (variant) {
    if (!['normal', 'italic', 'bold', 'bold-italic', 'monospace'].includes(variant))
      error('Use a normal, italic, bold, bold-italic or monospace math variant.')
    styles.italic = Number(variant.includes('italic'))
    styles.bold = Number(variant.includes('bold'))
    styles.mono = Number(variant === 'monospace')
  }
  for (const name of ['mathcolor', 'mathbackground']) {
    const value = prop(el, name)?.value?.content
    if (value) styles[name === 'mathcolor' ? 'color' : 'bg'] = parseColor(value, error) & 0xffffff
  }
  const props = el.props.filter(
    (p) => p.type !== 6 || !['mathvariant', 'mathcolor', 'mathbackground'].includes(p.name)
  )
  if (table.has(tag)) return { ...el, props, children, tag: table.get(tag) }
  return { ...el, children, props, formula: { styles, mode: layout.get(tag), token } }
}
export function formula(ctx, el, a, node) {
  const { source, build } = ctx
  const mode = el.formula.mode
  if (mode) build.view.push(`${node}->math=MATH_${mode};`)
  if (el.tag === 'math') {
    a.literal('xmlns')
    const display = a.literal('display', 'inline')
    if (!['block', 'inline'].includes(display)) source.fail(el, 'Choose block or inline math.')
    if (display === 'block') build.view.push(`${node}->s.text_align=CENTER;`)
    const alt = a.get('alttext')
    if (alt) build.view.push(`${node}->aria=${alt};`)
  }
}
