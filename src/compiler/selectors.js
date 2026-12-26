// Selectors are matched against template ancestry on the build host.
// Only reactive class tests and interaction states survive as native code.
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
  'first-child',
  'last-child',
  'only-child',
  'nth-child',
  'root',
  'empty',
  'open'
]
const and = (a, b) => (a === '0' || b === '0' ? '0' : a === '1' ? b : b === '1' ? a : `((${a})&&(${b}))`)
const or = (a, b) => (a === '1' || b === '1' ? '1' : a === '0' ? b : b === '0' ? a : `((${a})||(${b}))`)
const not = (a) => (a === '0' ? '1' : a === '1' ? '0' : `(!(${a}))`)

export function selector(raw, fail) {
  const invalid = () =>
    fail(`Unsupported selector "${raw}". Use tag, #id, .class, native states, a descendant or >.`)
  const terms = []
  let score = 0,
    rest = raw.trim(),
    direct = false
  if (!rest || rest.length > 1024) invalid()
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
    while (rest && !/^[\s>]/.test(rest)) {
      let m
      if ((m = /^([.#])([a-zA-Z_][\w-]*)/.exec(rest))) {
        score += m[1] === '#' ? 10000 : 100
        tests.push({ kind: m[1] === '#' ? 'id' : 'class', name: m[2] })
      } else if ((m = /^:([\w-]+)(?:\(([^()]*)\))?/.exec(rest))) {
        if (m[1] === 'not' && !/^[:.#]?[\w-]+$/.test(m[2] || '')) invalid()
        if (m[1] === 'not') {
          const child = selector(m[2], fail)
          score += child.score
          tests.push({ kind: 'not', part: child.terms[0] })
        } else {
          if (
            !states.includes(m[1]) ||
            (m[1] === 'nth-child' && !/^(odd|even|[1-9]\d{0,2})$/.test(m[2])) ||
            (m[1] !== 'nth-child' && m[2] !== undefined)
          )
            invalid()
          tests.push({ kind: 'state', name: m[1], arg: m[2] })
          score += 100
        }
      } else if ((m = /^\[([\w-]+)(?:=(?:"([^"]*)"|'([^']*)'|([\w-]+)))?\]/.exec(rest))) {
        score += 100
        tests.push({ kind: 'attr', name: m[1], value: m[2] ?? m[3] ?? m[4] })
      } else invalid()
      rest = rest.slice(m[0].length)
    }
    if (!first && !tests.length) invalid()
    terms.push({ tests, direct })
    if (terms.length > 12) invalid()
    if (!rest) break
    rest = rest.trimStart()
    direct = rest.startsWith('>')
    if (direct) rest = rest.slice(1).trimStart()
    if (!rest) invalid()
  }
  return { terms, score }
}

function classBindings(ctx, props) {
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
  const match = classBindings(ctx, classes)
  return {
    ctx,
    el,
    node,
    parent: ctx.cssParent,
    matchClass: (name) => or(match(name), el.transition?.names.get(name) ?? '0'),
    variables: new Map(ctx.cssParent?.variables)
  }
}
function test(item, desc) {
  const { kind, name } = item,
    { el, node, ctx } = desc
  if (kind === 'not') return not(matchPart(item.part, desc))
  if (kind === 'tag') return (el.styleTag || el.tag) === name ? '1' : '0'
  if (kind === 'class') return desc.matchClass(name)
  if (kind === 'id') {
    const attr = el.props.find((p) => p.name === 'id' || (p.name === 'bind' && p.arg?.content === 'id'))
    if (!attr) return '0'
    if (attr.type === 6) return attr.value?.content === name ? '1' : '0'
    return `equal(${node}->id,${ctx.source.literal(name, attr)})`
  }
  if (kind === 'attr') {
    const prop = el.props.find((p) => p.type === 6 && p.name === name)
    if (prop) return item.value === undefined || prop.value?.content === item.value ? '1' : '0'
    if (item.value === undefined && ['disabled', 'checked', 'required', 'open'].includes(name))
      return test({ kind: 'state', name }, desc)
    return '0'
  }
  if (name === 'root') return desc.parent ? '0' : '1'
  if (name === 'empty') return el.children.some((c) => c.type !== 3) ? '0' : '1'
  if (name === 'enabled' || name === 'optional' || name === 'valid' || name === 'read-write')
    return not(
      test(
        {
          kind: 'state',
          name: { enabled: 'disabled', optional: 'required', valid: 'invalid', 'read-write': 'read-only' }[
            name
          ]
        },
        desc
      )
    )
  if (name === 'disabled') return `${node}->disabled`
  if (name === 'nth-child') {
    const n = `css_index(${node})`
    ctx.build.features.add('PSEUDO')
    return item.arg === 'odd'
      ? `(${n}&1)`
      : item.arg === 'even'
        ? `(!(${n}&1))`
        : `(${n}==${Number(item.arg)})`
  }
  ctx.build.features.add('PSEUDO')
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
export function matchSelector(terms, desc) {
  let budget = 512
  function match(i, element) {
    if (--budget < 0) desc.ctx.source.fail(desc.el, 'Use a simpler selector chain.')
    if (!element) return '0'
    const check = matchPart(terms[i], element)
    if (check === '0' || !i) return check
    let any = '0'
    for (let parent = element.parent; parent; parent = parent.parent) {
      any = or(any, match(i - 1, parent))
      if (terms[i].direct || any === '1') break
    }
    return and(check, any)
  }
  return match(terms.length - 1, desc)
}
