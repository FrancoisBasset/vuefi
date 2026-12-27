// Native document elements. A box owns layout and propagation. Simple runs
// use the same compact text nodes as interpolations and form labels.
import { defaultFont } from './styles.js'

const words = (s) => s.split(' ')
const inline = words(
  'a abbr b bdi bdo cite code data del dfn em i ins kbd mark q rp rt ruby s samp small span strong sub sup time u var'
)
const blocks = words(
  'address article aside blockquote dd div dl dt figcaption figure footer header hgroup main menu nav noscript ol search section ul'
)
const headings = words('h1 h2 h3 h4 h5 h6')
const flow = new Set([
  ...inline,
  ...headings,
  ...words('p pre figcaption blockquote summary button li td th dt dd address output legend caption')
])
const roles = {
  ol: 'ORDERED',
  ul: 'LIST',
  menu: 'LIST',
  li: 'ITEM',
  br: 'BREAK',
  wbr: 'SOFT_BREAK',
  ruby: 'RUBY',
  rt: 'ANNOTATION',
  table: 'TABLE',
  thead: 'ROWS',
  tfoot: 'ROWS',
  tbody: 'ROWS',
  tr: 'ROW',
  td: 'CELL',
  th: 'CELL',
  caption: 'CAPTION',
  col: 'COL',
  colgroup: 'COLUMNS'
}
export const documentTags = [
  ...blocks.map((tag) => [tag, 'BOX']),
  ...[...inline, ...headings, ...words('p pre caption th td li')].map((tag) => [tag, 'LABEL']),
  ...words('ruby br wbr hr table tbody tfoot thead tr col colgroup').map((tag) => [tag, 'BOX'])
]
export function inlineFlow(el, children) {
  // Keep the existing vertical layout for a div containing several spans.
  // Text mixed with elements starts an inline formatting context.
  return flow.has(el.tag) || children.some((c) => c.type === 5 || (c.type === 2 && c.content.trim()))
}
function index(source, at, text, allowed) {
  if (!allowed.includes(text)) source.fail(at, 'Expected ' + allowed.join(', ') + '.')
  return allowed.indexOf(text)
}
export function semantics(ctx, el, a, node, kind, isFlow) {
  const { build, source } = ctx,
    tag = el.tag
  const set = (field, code) => build.view.push(`${node}->${field}=${code};`)
  const children = {
    table: ['caption', 'col', 'colgroup', 'thead', 'tbody', 'tfoot', 'tr'],
    thead: ['tr'],
    tbody: ['tr'],
    tfoot: ['tr'],
    tr: ['th', 'td'],
    colgroup: ['col']
  }
  if (Object.hasOwn(children, tag)) {
    for (const c of el.children) {
      if (c.type === 3 || (c.type === 2 && !c.content.trim())) continue
      if (!children[tag].includes(c.tag) && !ctx.imports.has(c.tag) && !['template', 'slot'].includes(c.tag))
        source.fail(c, 'Inside <' + tag + '> use ' + children[tag].join(', ') + '.')
    }
  }
  if (Object.hasOwn(roles, tag)) set('role', 'ROLE_' + roles[tag])
  if (isFlow && !el.choice) build.features.add('PARAGRAPHS')
  if (inline.includes(tag) && !['ruby', 'rt', 'rp'].includes(tag) && !el.choice) set('phrasing', 1)
  if (isFlow && tag !== 'ruby')
    build.view.push(`if(!${node}->s.layout&&!${node}->s.oriented)${node}->s.layout=LAY_INLINE;`)
  if (tag === 'rp') set('hidden', 1)
  const dir = a.literal('dir', tag === 'bdi' ? 'auto' : null)
  if (tag === 'bdo' && !['ltr', 'rtl'].includes(dir))
    source.fail(el, 'Specify dir="rtl" or dir="ltr" on <bdo>.')
  if (dir !== null) {
    build.features.add('DIRECTION')
    const kind = index(source, el, dir, ['auto', 'ltr', 'rtl'])
    set(
      'direction',
      tag === 'bdo' ? ['', 'FORCE_LTR', 'FORCE_RTL'][kind] : ['AUTO_DIR', 'LEFT_DIR', 'RIGHT_DIR'][kind]
    )
  }
  const lang = a.get('lang')
  if (lang) set('lang', lang)
  if (tag === 'a' || tag === 'area') {
    const href = a.literal('href')
    if (href) {
      if (/^#[\w.:-]*$/.test(href)) set('target', source.literal(href.slice(1), el))
      else if (/^\/(?:[\w -]+\/)*[\w .-]+\.efi$/i.test(href) && href.length <= 255) {
        build.features.add('STORAGE')
        set('value', source.literal(href.replaceAll('/', '\\'), el))
      } else source.fail(el, 'Use a local #id or an absolute .efi path on the application volume.')
      set('role', 'ROLE_LINK')
      set('interactive', 1)
    }
  }
  if (['blockquote', 'q', 'del', 'ins'].includes(tag)) {
    const cite = a.get('cite')
    if (cite) set('target', cite)
  }
  if (['time', 'del', 'ins', 'data'].includes(tag)) {
    const value = a.get(tag === 'data' ? 'value' : 'datetime')
    if (value) set('value', value)
  }
  if (tag === 'ul' || tag === 'ol' || tag === 'menu') {
    for (const c of ' •.abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-')
      build.fonts.get(defaultFont).add(c)
    if (tag === 'ol') {
      set('list.format', index(source, el, a.literal('type', '1'), ['1', 'a', 'A', 'i', 'I']))
      set('list.reversed', a.get('reversed', 'boolean', 0))
      if (a.find('start')) {
        set('list.custom', 1)
        set('list.number', a.get('start', 'number'))
      }
    }
  }
  if (tag === 'li' && a.find('value')) {
    set('list.custom', 1)
    set('list.number', a.get('value', 'number'))
  }
  const spans =
    tag === 'th' || tag === 'td'
      ? ['colspan', 'rowspan']
      : tag === 'col' || tag === 'colgroup'
        ? ['span']
        : []
  for (const name of spans) {
    const p = a.take(name)
    if (!p) continue
    const limit = name === 'rowspan' ? 512 : 64
    const v = a.value(p, 'number')
    const minimum = name === 'rowspan' ? 0 : 1
    if (p.type === 6 && (Number(v) < minimum || Number(v) > limit))
      source.fail(p, `Use a ${name} between ${minimum} and ${limit}.`)
    set(name === 'rowspan' ? 'cell.rows' : 'cell.cols', v)
  }
  if (tag === 'th') {
    const scope = a.literal('scope')
    if (scope)
      set('aria_role', source.literal(['row', 'rowgroup'].includes(scope) ? 'rowheader' : 'columnheader', el))
    if (scope) index(source, el, scope, ['row', 'rowgroup', 'col', 'colgroup'])
  }
  if (['td', 'th'].includes(tag)) {
    const names = a.get('headers')
    if (names) set('target', names)
  }
  if (['table', 'td', 'th', 'col', 'colgroup'].includes(tag)) {
    const width = a.get('width', 'number')
    if (width) build.view.push(`if(!${node}->s.width)${node}->s.width=clamp(${width},1,8192);`)
  }
  if (tag === 'table') {
    build.features.add('TABLES')
    build.features.add('INTRINSIC')
    const v = a.get('border', 'number')
    if (v) set('cell.border', `clamp(${v},0,16)`)
  }
  if (['br', 'hr', 'wbr', 'col'].includes(tag) && el.children.length)
    source.fail(el, `<${tag}> cannot contain children.`)
}
