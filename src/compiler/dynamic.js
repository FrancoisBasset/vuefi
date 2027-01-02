import { expr, truth, expect } from './expressions.js'
import { attrName } from './attributes.js'

// Expand object syntax before tag-specific validation. Each property still
// passes the same attribute/event/type checks as its longhand counterpart.
export function spreadBindings(ctx, el) {
  const spread = (p) => p.type === 7 && !p.arg && ['bind', 'on'].includes(p.name)
  if (!el.props.some(spread)) return el
  const { source } = ctx
  const seen = new Set(),
    props = []
  function append(p) {
    const key = p.type === 6 ? 'bind:' + p.name : p.arg?.isStatic ? p.name + ':' + p.arg.content : null
    if (key && seen.has(key) && !['bind:class', 'bind:style'].includes(key))
      source.fail(p, 'Duplicate binding ' + key + '.')
    if (key) seen.add(key)
    props.push(p)
  }
  for (const p of el.props) {
    if (!spread(p)) {
      append(p)
      continue
    }
    if (p.modifiers.length) source.fail(p, 'Use an unmodified v-bind or v-on with an object.')
    const obj = source.expr(p.exp)
    function add(name, value) {
      if (typeof name !== 'string' || !/^[a-zA-Z_][\w:-]*$/.test(name))
        source.fail(p, 'Use a static property name in a binding.')
      append({
        ...p,
        rawName: 'v-' + p.name + ':' + name,
        arg: { content: name, isStatic: true, loc: p.loc },
        exp: { ...p.exp, content: '[binding]', ast: value }
      })
    }
    if (obj.type === 'ObjectExpression') {
      for (const field of obj.properties) {
        if (field.type !== 'ObjectProperty' || field.computed)
          source.fail(field, 'Use named properties in a binding.')
        add(field.key.name ?? field.key.value, field.value)
      }
    } else if (p.name === 'bind') {
      const value = expr(ctx, obj)
      if (value.type !== 'props') source.fail(obj, 'Use an object with named fields in v-bind.')
      for (const key of value.fields.keys()) add(key, fieldNode(obj, key))
    } else source.fail(p, 'Use v-on="{ click: handler }".')
  }
  return { ...el, props }
}
export function fieldNode(obj, key) {
  return {
    type: 'MemberExpression',
    object: obj,
    computed: true,
    property: { type: 'StringLiteral', value: key, loc: obj.loc },
    loc: obj.loc
  }
}

// All choices are compiled. Only the active instance subscribes to frames,
// timers and effects. Re-entering a dynamic branch reinitializes its state.
export function branch(ctx, render, routeScope) {
  const { build } = ctx
  const before = Object.fromEntries(
    ['view', 'init', 'watchInit', 'mount', 'unmount', 'tick', 'watch', 'frame', 'netEvents'].map((k) => [
      k,
      build[k].length
    ])
  )
  const outer = build.routeScope
  if (routeScope) build.routeScope = routeScope
  render()
  build.routeScope = outer
  const take = (k) => build[k].splice(before[k]).join('\n')
  const init = take('init') + take('watchInit'),
    mount = take('mount'),
    unmount = take('unmount')
  const tick = take('tick'),
    watch = take('watch'),
    frame = take('frame'),
    net = take('netEvents')
  if (!(init || mount || unmount || tick || watch || frame || net || routeScope)) return
  const active = routeScope?.active ?? build.id('active'),
    seen = build.id('seen')
  build.globals.push(`static int ${active};static u32 ${seen};`)
  build.view.splice(before.view, 0, `if(action<0){${seen}=generation;if(!${active}){${init}}}`)
  if (tick) build.tick.push(`if(${active}){${tick}}`)
  if (frame) build.frame.push(`if(${active}){${frame}}`)
  if (watch) build.watch.push(`if(${active}){${watch}}`)
  if (net) build.netEvents.push(`if(${active}){${net}}`)
  let leave = `if(${active}){${active}=0;${unmount}}`
  if (routeScope) {
    const departing = '(reload||!(' + routeScope.match('to') + '))'
    // The same scope may disappear through a route change, its parent's
    // teardown or a v-if. Emit the handler once, including its C labels.
    const dispose = build.id('dispose_route')
    build.router.disposers.push(`static void ${dispose}(void) {
      if (!${active}) return;
      ${active}=0;
      ${unmount}
      #if USE_ASYNC
      async_cancel_route(${routeScope.id},0,0);
      #endif
    }`)
    leave = dispose + '();'
    build.router.depart.push(`if (${departing}) ${leave}`)
  }
  build.unmount.push(leave)
  build.depart.push(`if(${seen}!=generation){${leave}}`)
  build.arrive.push(`if(!${active}&&${seen}==generation){${active}=1;dirty=1;${mount}}`)
}

export function dynamic(ctx, el, parent, fonts, depth, render) {
  const { build, source } = ctx
  const is = el.props.find((p) => attrName(p) === 'is')
  if (!parent || !is) source.fail(el, 'Place <component :is="view" /> in a stable native container.')
  const props = el.props.filter((p) => p !== is)
  function show(tag) {
    if (['component', 'Component', 'template', 'slot'].includes(tag))
      source.fail(is, 'Choose a native element or imported component.')
    branch(ctx, () => render(ctx, { ...el, tag, props }, parent, fonts, depth + 1))
  }
  function choose(ast) {
    if (ast.type === 'ConditionalExpression') {
      build.view.push(`if(${truth(ctx, ast.test)}){`)
      choose(ast.consequent)
      build.view.push('}else{')
      choose(ast.alternate)
      build.view.push('}')
    } else if (ast.type === 'Identifier' && ctx.imports.has(ast.name)) show(ast.name)
    else if (ast.type === 'StringLiteral') show(ast.value)
    else {
      if (!ctx.imports.size)
        source.fail(is, 'Import the possible views or use a conditional with two literal tag names.')
      const name = build.id('view')
      build.view.push(`{Text ${name}=${expect(ctx, ast, expr(ctx, ast), 'string')};`)
      for (const tag of ctx.imports.keys()) {
        build.view.push(`if(equal(${name},${source.literal(tag, is)})){`)
        show(tag)
        build.view.push('}else ')
      }
      build.view.push('{check(0,L"Unknown dynamic component");return;}}')
    }
  }
  if (is.type === 6 && is.value) show(is.value.content)
  else choose(source.expr(is.exp))
}
