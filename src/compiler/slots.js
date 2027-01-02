// Slots expand in the caller's lexical scope, including the caller's loop
// aliases and handlers. Only explicitly passed slot props cross the boundary.
import { expr, str, scalar } from './expressions.js'
import { attributes } from './attributes.js'

const meaningful = (c) => c.type !== 3 && (c.type !== 2 || c.content.trim())
export function contentNodes(children, spaces = false) {
  const list = []
  let run = []
  function flush() {
    if (run.some(meaningful) || (spaces && run.length))
      list.push({ type: 1, tag: 'span', props: [], children: run, loc: run[0].loc, implicit: true })
    run = []
  }
  for (const c of children) {
    if (c.type === 3) continue
    if (c.type === 1) {
      flush()
      list.push(c)
    } else run.push(c)
  }
  flush()
  return list
}
export function collectSlots(ctx, el) {
  const slots = new Map(),
    rest = []
  function add(name, children, p, at) {
    if (slots.has(name)) ctx.source.fail(at, 'Duplicate slot ' + name + '.')
    if (p && ((p.arg && !p.arg.isStatic) || p.modifiers.length)) ctx.source.fail(p, 'Use a static slot name.')
    slots.set(name, { ctx, children: contentNodes(children), scope: p?.exp?.content, at, used: false })
  }
  for (const child of el.children) {
    const p = child.tag === 'template' && child.props.find((p) => p.type === 7 && p.name === 'slot')
    if (p) {
      if (child.props.length !== 1) ctx.source.fail(child, 'Place conditions inside the slot template.')
      add(p.arg?.content || 'default', child.children, p, child)
    } else if (meaningful(child)) rest.push(child)
  }
  const direct = el.props.find((p) => p.type === 7 && p.name === 'slot')
  if (rest.length || direct) add(direct?.arg?.content || 'default', rest, direct, el)
  return slots
}
export function projectSlot(ctx, el, parent, fonts, depth, siblings) {
  const a = attributes(ctx, el),
    name = a.literal('name', 'default')
  const fields = new Map()
  for (const p of a.rest) {
    const key = p.type === 6 ? p.name : p.arg?.content
    if (!key || (p.type === 7 && (p.name !== 'bind' || !p.arg.isStatic || p.modifiers.length)))
      ctx.source.fail(p, 'Use named scalar slot props.')
    const v = p.type === 6 ? str(a.value(p, 'string')) : expr(ctx, ctx.source.expr(p.exp))
    if (!scalar(v)) ctx.source.fail(p, 'Use scalar slot props.')
    fields.set(key, v)
  }
  const slot = ctx.slots?.get(name)
  if (slot?.render) {
    if (slot.used || fields.size || ctx.loop)
      ctx.source.fail(el, 'Project the routed page once with <slot /> outside v-for.')
    slot.used = true
    return slot.render(ctx, parent, fonts, depth + 1)
  }
  if (!slot) return siblings(ctx, contentNodes(el.children), parent, fonts, depth + 1)
  slot.used = true
  const vars = new Map(slot.ctx.vars)
  if (slot.scope) {
    const declarator = slot.scope.trim()
    if (/^[a-zA-Z_$][\w$]*$/.test(declarator)) vars.set(declarator, { type: 'props', fields })
    else if (/^\{[^{}]*\}$/.test(declarator)) {
      for (const field of declarator
        .slice(1, -1)
        .split(',')
        .map((p) => p.trim())
        .filter(Boolean)) {
        if (!fields.has(field)) slot.ctx.source.fail(slot.at, `Unknown slot prop "${field}".`)
        vars.set(field, fields.get(field))
      }
    } else slot.ctx.source.fail(slot.at, 'Use a name or simple destructuring for slot props.')
  }
  siblings({ ...slot.ctx, vars, loop: ctx.loop || slot.ctx.loop }, slot.children, parent, fonts, depth + 1)
}
