// Selectors are matched against template ancestry on the build host.
// Only reactive class tests and interaction states survive as native code.
import postcss from 'postcss'
import { attributeId } from './dataset.js'
import { stringify } from './strings.js'
import { expr, expect, truth } from './expressions.js'

const states = [
  'hover',
  'focus',
  'focus-visible',
  'focus-within',
  'active',
  'disabled',
  'enabled',
  'checked',
  'invalid',
  'valid',
  'required',
  'optional',
  'read-only',
  'read-write',
  'placeholder-shown',
  'in-range',
  'out-of-range',
  'first-child',
  'last-child',
  'only-child',
  'first-of-type',
  'last-of-type',
  'only-of-type',
  'root',
  'empty',
  'open'
]
const and = (a, b) => (a === '0' || b === '0' ? '0' : a === '1' ? b : b === '1' ? a : `((${a})&&(${b}))`)
const or = (a, b) => (a === '1' || b === '1' ? '1' : a === '0' ? b : b === '0' ? a : `((${a})||(${b}))`)
const not = (a) => (a === '0' ? '1' : a === '1' ? '0' : `(!(${a}))`)

function nth(value, invalid) {
  const s = value?.replace(/\s+/g, '').toLowerCase() || ''
  if (s === 'odd') return [2, 1]
  if (s === 'even') return [2, 0]
  if (/^[+-]?\d{1,5}$/.test(s)) return [0, Number(s)]
  const m = /^([+-]?\d{0,5})n([+-]\d{1,5})?$/.exec(s)
  if (!m) invalid()
  return [m[1] === '-' ? -1 : m[1] === '+' || !m[1] ? 1 : Number(m[1]), Number(m[2] || 0)]
}

// A compound selector can contain nested :is(), :not() and :where().
// Parse only balanced lists. Restrict nesting and selector length before
// constructing boolean expressions for the generated source.
function pseudo(rest, invalid) {
  const start = /^:([\w-]+)/.exec(rest)
  if (!start) invalid()
  const name = start[1],
    at = start[0].length
  if (rest[at] !== '(') return { size: at, name }
  let depth = 1,
    quote = ''
  for (let i = at + 1; i < rest.length; i++) {
    const c = rest[i]
    if (quote) {
      if (c === quote) quote = ''
    } else if (c === '"' || c === "'") quote = c
    else if (c === '(') depth++
    else if (c === ')' && --depth === 0) return { size: i + 1, name, arg: rest.slice(at + 1, i) }
  }
  invalid()
}

export function selector(raw, fail, depth = 0, insideHas = false, aliases) {
  const invalid = () => {
    const display = aliases
      ? raw.replace(/\.(tw\d+)\b/g, (token, key) => (aliases.has(key) ? '.' + aliases.get(key) : token))
      : raw
    fail(`Unsupported selector "${display}". Use a tag, #id, .class, native states, a descendant, >, + or ~.`)
  }
  const terms = []
  let score = 0,
    rest = raw.trim(),
    relation = '',
    generated
  if (!rest || rest.length > 1024 || depth > 5) invalid()
  while (rest) {
    const tests = []
    const first = /^(\*|[A-Za-z][\w-]*)/.exec(rest)
    if (first) {
      if (first[1] !== '*') {
        score++
        tests.push({ kind: 'tag', name: first[1] })
      }
      rest = rest.slice(first[0].length)
    }
    while (rest && !/^[\s>+~]/.test(rest)) {
      let m
      if ((m = /^([.#])([a-zA-Z_][\w-]*)/.exec(rest))) {
        score += m[1] === '#' ? 10000 : 100
        if (m[1] === '#') tests.push({ kind: 'id', name: m[2] })
        else tests.push({ kind: 'class', name: aliases?.get(m[2]) ?? m[2] })
      } else if (rest.startsWith(':')) {
        if (depth === 0 && (rest === '::before' || rest === '::after')) {
          generated = rest.slice(2)
          score++
          rest = ''
          break
        }
        const { size, name, arg } = pseudo(rest, invalid)
        if (['is', 'not', 'where'].includes(name)) {
          if (!arg || /,\s*$/.test(arg)) invalid()
          const parts = postcss.list.comma(arg).map((t) => selector(t, fail, depth + 1, insideHas, aliases))
          if (
            !parts.length ||
            parts.some((p) =>
              !aliases ? p.terms.length !== 1 : p.terms.some((t) => t.relation === '+' || t.relation === '~')
            )
          )
            invalid()
          if (name !== 'where') score += Math.max(...parts.map((p) => p.score))
          tests.push({
            kind: 'any',
            negate: name === 'not',
            parts: parts.map((p) =>
              p.terms.length === 1 ? p.terms[0] : { tests: [{ kind: 'ancestry', terms: p.terms }] }
            )
          })
        } else if (name === 'has') {
          if (insideHas) fail('A :has() selector cannot appear inside another :has().')
          if (!arg || /,\s*$/.test(arg)) invalid()
          const parts = postcss.list.comma(arg).map((t) => {
            const lead = /^([>+~])\s*/.exec(t)
            const rule = selector(lead ? t.slice(lead[0].length) : t, fail, depth + 1, true, aliases)
            rule.terms[0].relation = lead ? lead[1] : ' '
            return rule
          })
          if (!parts.length) invalid()
          score += Math.max(...parts.map((p) => p.score))
          tests.push({ kind: 'has', paths: parts.map((p) => p.terms) })
        } else if (/^nth-(?:last-)?(?:child|of-type)$/.test(name)) {
          tests.push({ kind: 'state', name, arg: nth(arg, invalid) })
          score += 100
        } else {
          if (!states.includes(name) || arg !== undefined) invalid()
          tests.push({ kind: 'state', name })
          score += 100
        }
        rest = rest.slice(size)
        continue
      } else if (
        (m = /^\[\s*([\w-]+)\s*(?:([~|^$*]?=)\s*(?:"([^"]*)"|'([^']*)'|([\w-]+))(?:\s+([is]))?\s*)?\]/.exec(
          rest
        ))
      ) {
        score += 100
        tests.push({ kind: 'attr', name: m[1], op: m[2], value: m[3] ?? m[4] ?? m[5], fold: m[6] === 'i' })
      } else invalid()
      rest = rest.slice(m[0].length)
    }
    if (!first && !tests.length && !generated) invalid()
    terms.push({ tests, relation })
    if (terms.length > 12) invalid()
    if (!rest) break
    rest = rest.trimStart()
    const direct = /^[>+~]/.test(rest)
    relation = direct ? rest[0] : ' '
    if (direct) rest = rest.slice(1).trimStart()
    if (!rest) invalid()
  }
  return { terms, score, generated }
}

// Each step of a relative path gets one consecutive bit. Its suffix, if
// any, is the next bit. The completed tree can then propagate all paths
// in parallel from right to left without re-evaluating the template.
const bits = (n) => `0x${n.toString(16)}ULL`
const walk = new Map([
  [' ', 'DESCENDANT'],
  ['>', 'CHILD'],
  ['+', 'ADJACENT'],
  ['~', 'LATER']
])
export function relationFlags(build) {
  if (!build.relations) return []
  return [...Object.entries(build.relations.masks)].map(
    ([name, value]) => `#define CSS_PATH_${name} ${bits(value)}`
  )
}
function registerRelations(terms, component, build, fail) {
  for (const term of terms)
    for (const test of term.tests) {
      if (test.kind === 'ancestry') registerRelations(test.terms, component, build, fail)
      if (test.kind === 'any') registerRelations(test.parts, component, build, fail)
      if (test.kind !== 'has') continue
      build.features.add('PSEUDO')
      build.features.add('RELATIONS')
      const paths = (component.paths ??= new Map())
      const layout = (build.relations ??= {
        count: 0,
        masks: { DESCENDANT: 0n, CHILD: 0n, ADJACENT: 0n, LATER: 0n, END: 0n }
      })
      let starts = 0n
      for (const path of test.paths) {
        const key = JSON.stringify(path)
        if (!paths.has(key)) {
          if (layout.count + path.length > 64)
            fail('Use at most 64 distinct :has() selector steps across the application.')
          paths.set(key, { path, start: layout.count })
          for (const part of path) {
            layout.masks[walk.get(part.relation)] |= 1n << BigInt(layout.count++)
          }
          layout.masks.END |= 1n << BigInt(layout.count - 1)
        }
        starts |= 1n << BigInt(paths.get(key).start)
      }
      test.mask = bits(starts)
    }
}

// Sibling selectors need history across loops and conditional branches.
// Retain a bit for each distinct prefix on the parent. Its children can
// then query the previous sibling or any previous sibling in O(1).
export function registerSelector(raw, component, build, fail, aliases) {
  const rule = selector(raw, fail, 0, false, aliases)
  registerRelations(rule.terms, component, build, fail)
  for (const [i, term] of rule.terms.entries()) {
    if (term.relation !== '+' && term.relation !== '~') continue
    const prefix = rule.terms.slice(0, i)
    const key = JSON.stringify(prefix)
    const prefixes = (component.prefixes ??= new Map())
    if (!prefixes.has(key)) {
      if (build.siblingBits >= 64) fail('Use at most 64 distinct sibling prefixes across the application.')
      build.features.add('SIBLINGS')
      prefixes.set(key, { prefix, bit: build.siblingBits++ })
    }
    term.bit = prefixes.get(key).bit
  }
  return rule
}

export function recordSelectors(desc) {
  const { ctx, el, node } = desc
  const tag = el.styleTag || el.tag
  const names = ctx.build.elementTypes
  if (!names.has(tag)) names.set(tag, names.size + 1)
  ctx.build.view.push(`tree_tag(${node},${el.implicit ? 0 : names.get(tag)});`)
  if (el.implicit) return
  if (ctx.source.paths) {
    const checks = new Map()
    for (const { path, start } of ctx.source.paths.values()) {
      for (const [i, part] of path.entries()) {
        const test = matchPart(part, desc)
        if (test !== '0') checks.set(test, (checks.get(test) || 0n) | (1n << BigInt(start + i)))
      }
    }
    for (const [when, mask] of checks) ctx.build.view.push(`if(${when}) ${node}->witness|=${bits(mask)};`)
  }
  if (!ctx.source.prefixes) return
  for (const { prefix, bit } of ctx.source.prefixes.values()) {
    const condition = matchSelector(prefix, desc)
    if (condition !== '0') ctx.build.view.push(`if(${condition})${node}->sibling_bits|=(1ULL<<${bit});`)
  }
}

export function classBindings(ctx, props) {
  const names = new Map(),
    values = []
  function add(name, condition) {
    for (const word of name.trim().split(/\s+/).filter(Boolean))
      names.set(word, or(names.get(word) || '0', condition))
  }
  function visit(n, condition) {
    if (n.type === 'StringLiteral') add(n.value, condition)
    else if (n.type === 'ArrayExpression') {
      for (const item of n.elements) {
        if (!item) ctx.source.fail(n, 'Omit empty class entries.')
        visit(item, condition)
      }
    } else if (n.type === 'ConditionalExpression') {
      const active = truth(ctx, n.test)
      visit(n.consequent, and(condition, active))
      visit(n.alternate, and(condition, not(active)))
    } else if (n.type === 'LogicalExpression' && n.operator === '&&')
      visit(n.right, and(condition, truth(ctx, n.left)))
    else if (n.type === 'ObjectExpression') {
      for (const p of n.properties) {
        if (p.type !== 'ObjectProperty' || p.computed) ctx.source.fail(p, 'Use literal class names.')
        const key = p.key.name ?? p.key.value
        if (typeof key !== 'string') ctx.source.fail(p, 'Use literal class names.')
        add(key, and(condition, truth(ctx, p.value)))
      }
    } else if (n.type !== 'NullLiteral' && !(n.type === 'BooleanLiteral' && !n.value)) {
      const obj = expr(ctx, n)
      if (obj.record) {
        for (const [key, value] of obj.fields) add(key, and(condition, truth(ctx, n, value)))
      } else values.push({ value: expect(ctx, n, obj, 'string'), condition })
    }
  }
  for (const p of props) {
    if (p.type === 6) add(p.value?.content || '', '1')
    else visit(ctx.source.expr(p.exp), '1')
  }
  return (name) =>
    values.reduce(
      (test, { value, condition }) =>
        or(test, and(condition, `has_class(${value},${ctx.source.literal(name, ctx.source.template)})`)),
      names.get(name) || '0'
    )
}

export function descriptor(ctx, el, node, classes) {
  const own = classBindings(ctx, classes)
  const match = !ctx.cssParent && ctx.forwardClass ? (name) => or(own(name), ctx.forwardClass(name)) : own
  // Root utilities can see the host's theme and group state. Keep local
  // selectors scoped to their original component.
  const host = ctx.cssParent ?? ctx.styleHost
  const variables = new Map(host?.variables ?? ctx.build.theme)
  // Tailwind registers properties such as --tw-scale-x with inherits:false.
  // A child needs its own initial values, even when its parent is transformed.
  if (ctx.build.properties)
    for (const [name, value] of ctx.build.properties) {
      if (value) variables.set(name, value)
      else variables.delete(name)
    }
  const reduced = ctx.build.motionQuery ? or(match('motion-reduce'), host?.reduced ?? '0') : '0'
  const dark = ctx.build.dark ? or(match('dark'), host?.dark ?? '0') : '0'
  return {
    ctx,
    el,
    node,
    parent: ctx.cssParent,
    host,
    matchClass: (name) =>
      or(match(name), el.transition?.names.get(name) ?? el.routeClasses?.get(name) ?? '0'),
    variables,
    dark,
    reduced
  }
}
function attributeMatch(item, desc) {
  const { name, op, value, fold } = item,
    { ctx, el, node } = desc
  const attr = (el.optionAttrs || el.props).find((p) =>
    p.type === 6 ? p.name === name : p.name === 'bind' && p.arg?.content === name
  )
  if (!op && name === 'open') return test({ kind: 'state', name }, desc)
  if (!attr) return '0'
  if (
    !op &&
    attr.type === 7 &&
    ['disabled', 'checked', 'required', 'readonly', 'hidden', 'autofocus', 'multiple', 'selected'].includes(
      name
    )
  )
    return expect(ctx, attr, expr(ctx, ctx.source.expr(attr.exp)), 'boolean')
  if (!op) return '1'
  if (op === '~=' && name === 'class' && !fold) return desc.matchClass(value)
  if (attr.type === 6) {
    const norm = (s) => (fold ? s.replace(/[A-Z]/g, (c) => c.toLowerCase()) : s)
    const text = norm(attr.value?.content ?? ''),
      q = norm(value)
    if (!q && op !== '=') return '0'
    const matched =
      op === '='
        ? text === q
        : op === '|='
          ? text === q || text.startsWith(q + '-')
          : op === '~='
            ? text.split(/\s+/).includes(q)
            : op === '^='
              ? text.startsWith(q)
              : op === '$='
                ? text.endsWith(q)
                : text.includes(q)
    return matched ? '1' : '0'
  }
  let code
  if (name.startsWith('data-')) code = `data_read(${node}->key,${attributeId(ctx, attr, name)})`
  else if (['id', 'title', 'name', 'aria-label', 'role'].includes(name)) {
    const field = name === 'aria-label' ? 'aria' : name === 'role' ? 'aria_role' : name
    code = `${node}->${field}`
  } else {
    if (name === 'class') ctx.source.fail(attr, 'Use .class or [class~="word"] with a reactive class list.')
    const v = expr(ctx, ctx.source.expr(attr.exp))
    code = stringify(ctx, attr, v)
  }
  const which = ['=', '~=', '|=', '^=', '$=', '*='].indexOf(op)
  return `css_attribute(${code},${ctx.source.literal(value, attr)},${which},${Number(fold)})`
}
function test(item, desc) {
  const { kind, name } = item,
    { el, node, ctx } = desc
  if (kind === 'any') {
    const condition = item.parts.reduce((last, p) => or(last, matchPart(p, desc)), '0')
    return item.negate ? not(condition) : condition
  }
  if (kind === 'ancestry') return matchSelector(item.terms, desc, true)
  if (kind === 'has') return `(css_previous(${node}).related&${item.mask})`
  if (kind === 'tag') return (el.styleTag || el.tag) === name ? '1' : '0'
  if (kind === 'class') return desc.matchClass(name)
  if (kind === 'id') {
    const attr = el.props.find((p) => p.name === 'id' || (p.name === 'bind' && p.arg?.content === 'id'))
    if (!attr) return '0'
    if (attr.type === 6) return attr.value?.content === name ? '1' : '0'
    return `equal(${node}->id,${ctx.source.literal(name, attr)})`
  }
  if (kind === 'attr') return attributeMatch(item, desc)
  if (name === 'root') return desc.parent ? '0' : '1'
  if (name === 'enabled' || name === 'disabled') {
    const disabled = `${node}->disabled`
    if (
      !['input', 'button', 'fieldset', 'option', 'optgroup', 'select', 'textarea'].includes(
        el.styleTag || el.tag
      ) &&
      !el.props.some((p) => p.name === 'disabled' || p.arg?.content === 'disabled')
    )
      return '0'
    return name === 'enabled' ? not(disabled) : disabled
  }
  if (name === 'read-only') return not(test({ kind: 'state', name: 'read-write' }, desc))
  ctx.build.features.add('PSEUDO')
  if (name.endsWith('-child') || name.endsWith('-of-type')) ctx.build.features.add('STRUCTURAL')
  if (name.startsWith('nth-')) {
    return `css_nth(${node},${item.arg.join(',')},${Number(name.includes('last-'))},${Number(name.endsWith('-of-type'))})`
  }
  return `css_match(${node},CSS_${name.replaceAll('-', '_').toUpperCase()})`
}
function matchPart(part, desc) {
  let check = '1'
  for (const t of part.tests) {
    check = and(check, test(t, desc))
    if (check === '0') break
  }
  return check
}
export function matchSelector(terms, desc, utility = false) {
  let budget = 512
  function match(i, element) {
    if (--budget < 0) desc.ctx.source.fail(desc.el, 'Use a simpler selector chain.')
    if (!element) return '0'
    const check = matchPart(terms[i], element)
    if (check === '0' || !i) return check
    if (terms[i].bit !== undefined)
      return and(check, `css_sibling(${element.node},${terms[i].bit},${Number(terms[i].relation === '+')})`)
    let any = '0'
    for (
      let parent = utility ? element.host : element.parent;
      parent;
      parent = utility ? parent.host : parent.parent
    ) {
      any = or(any, match(i - 1, parent))
      if (terms[i].relation === '>' || any === '1') break
    }
    return and(check, any)
  }
  return match(terms.length - 1, desc)
}
