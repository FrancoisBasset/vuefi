import { attributes } from './attributes.js'
import { truth } from './expressions.js'
import { isOutlet } from './router/records.js'
import { routeTransition } from './router/views.js'

// A transitioning child stays alive until the last leave frame. The
// native tree can therefore finish the animation while its neighbors
// keep stable identities. No snapshot of the component is required.
export function transitionChild(ctx, el, parent, fonts, depth, render) {
  const { source, build } = ctx
  const children = el.children.filter((c) => c.type !== 3 && (c.type !== 2 || c.content.trim()))
  const child = children[0]
  if (children.length === 1 && isOutlet(child?.tag))
    return routeTransition(ctx, el, child, parent, fonts, depth, render)
  if (
    !parent ||
    ctx.loop ||
    children.length !== 1 ||
    child.type !== 1 ||
    ctx.imports.has(child.tag) ||
    ['template', 'Transition', 'transition', 'slot'].includes(child.tag)
  )
    source.fail(el, 'Place one native element in <Transition>, outside v-for, inside a stable root.')
  const guards = child.props.filter(
    (p) => p.type === 7 && ['if', 'show', 'else', 'else-if', 'for'].includes(p.name)
  )
  const guard = guards[0]
  if (guards.length !== 1 || !['if', 'show'].includes(guard.name) || guard.modifiers.length || guard.arg)
    source.fail(child, 'Use v-if or v-show on the single child of <Transition>.')
  const a = attributes(ctx, el)
  const name = a.literal('name', 'v')
  const appear = a.get('appear', 'boolean', 0)
  const duration = a.get('duration', 'number', 200)
  a.finish()
  if (!/^[a-zA-Z_][\w-]*$/.test(name)) source.fail(el, 'Use a simple transition name.')
  const id = build.id('gate')
  const visible = truth(ctx, source.expr(guard.exp))
  build.features.add('ANIMATION')
  build.features.add('MOTION')
  build.globals.push(`static Presence ${id};`)
  build.view.push(`if(action<0)presence(&${id},${visible},${appear},${duration});
    if(${id}.show||${id}.active){`)
  const names = new Map()
  for (const [phase, when] of [
    ['enter', id + '.show'],
    ['leave', '!' + id + '.show']
  ]) {
    const active = `(${id}.active&&${when})`
    names.set(name + '-' + phase + '-active', active)
    names.set(name + '-' + phase + '-from', `(${active}&&${id}.first)`)
    names.set(name + '-' + phase + '-to', `(${active}&&!${id}.first)`)
  }
  render(
    ctx,
    { ...child, props: child.props.filter((p) => p !== guard), transition: { names, id } },
    parent,
    fonts,
    depth + 1
  )
  build.view.push('}')
}
