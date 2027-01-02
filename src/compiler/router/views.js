import { attributes } from '../attributes.js'
import { branch } from '../dynamic.js'
import { requireRouter, target } from './bindings.js'

export function routerLink(ctx, el) {
  requireRouter(ctx, el)
  const { source, build } = ctx
  const a = attributes(ctx, el)
  const to = a.take('to')
  if (!to || (to.type === 6 && !to.value))
    source.fail(el, 'Provide a path or a bound location in <RouterLink to="/">.')
  const location = target(
    ctx,
    to.type === 6 ? { type: 'StringLiteral', value: to.value.content, loc: to.loc } : source.expr(to.exp)
  )
  const replace = a.get('replace', 'boolean', 0)
  const classes = new Map()
  const id = build.id('link')
  for (const [field, bit] of [
    ['active', 1],
    ['exact-active', 2]
  ]) {
    const value = a.literal(field + '-class', 'router-link-' + field)
    for (const name of value.split(/\s+/).filter(Boolean)) {
      const match = '(' + id + '&' + bit + ')'
      classes.set(name, classes.has(name) ? '(' + classes.get(name) + '||' + match + ')' : match)
    }
  }
  if (a.find('target') || a.find('href'))
    source.fail(el, 'Use to for internal routes. Use <a> for a fragment or EFI file.')
  build.view.push('int ' + id + '=route_link(' + location + ');')
  return {
    ...el,
    tag: 'a',
    props: [...a.rest],
    routeClasses: classes,
    routeClick: 'if(!ev.prevent){ev.prevent=1;route_navigate(' + location + ',' + replace + ');}'
  }
}

function groups(rows, key) {
  const result = new Map()
  for (const row of rows) {
    const k = key(row)
    if (!result.has(k)) result.set(k, [])
    result.get(k).push(row)
  }
  return result
}
function matchRows(rows) {
  // Interning the set once also keeps nested guard expressions small.
  return (ptr) => '(' + rows.map((r) => ptr + '->id==' + r.id).join('||') + ')'
}
function mount(ctx, rows, level, page, render) {
  const { build } = ctx
  const router = build.router
  const scope = {
    id: router.scopes.length + 1,
    rows,
    level,
    page,
    match: matchRows(rows),
    active: build.id('mounted'),
    depth: build.stack.length
  }
  router.scopes.push(scope)
  build.view.push('if(' + scope.match('route') + '){')
  branch(ctx, render, scope)
  build.view.push('}')
}

export function outlet(ctx, el, parent, fonts, depth, instantiate, render) {
  const router = requireRouter(ctx, el)
  const { build, source } = ctx
  if (ctx.loop || el.children.some((c) => c.type !== 3 && (c.type !== 2 || c.content.trim())))
    source.fail(el, 'Place one empty <RouterView /> outside v-for.')
  const a = attributes(ctx, el)
  if (a.rest.size) {
    return render(ctx, { ...el, tag: 'div', children: [{ ...el, props: [] }] }, parent, fonts, depth + 1)
  }
  function pages(host, rows, level, container, styles, d) {
    const active = rows.filter((r) => r.chain.length > level && !r.meta.redirect)
    for (const [page, list] of groups(active, (r) => r.chain[level])) {
      mount(host, list, level, page, () =>
        instantiate(build, page.file, new Map(), new Map(), false, container, styles, d + 1, new Map(), {
          ctx: host,
          forwarded: []
        })
      )
    }
  }
  const scope = build.routeScope
  if (scope) {
    if (!scope.page || scope.viewed)
      source.fail(el, 'Use a single nested <RouterView /> per parent page. A layout projects <slot />.')
    scope.viewed = true
    pages(ctx, scope.rows, scope.level + 1, parent, fonts, depth)
    return
  }
  if (++router.outlets !== 1)
    source.fail(el, 'Use one main <RouterView />. Put nested outlets in parent pages.')
  for (const [layout, rows] of groups(
    router.routes.filter((r) => !r.meta.redirect),
    (r) => r.layout
  )) {
    if (!layout) pages(ctx, rows, 0, parent, fonts, depth)
    else
      mount(ctx, rows, -1, null, () => {
        const slot = {
          ctx,
          at: el,
          render: (host, container, styles, d) => pages(host, rows, 0, container, styles, d)
        }
        instantiate(
          build,
          router.layouts.get(layout),
          new Map(),
          new Map(),
          false,
          parent,
          fonts,
          depth + 1,
          new Map([['default', slot]]),
          { ctx, forwarded: [] }
        )
      })
  }
  build.view.push('if(!route->id){')
  const fallback = {
    ...el,
    tag: 'div',
    props: [],
    children: [{ type: 2, content: '404 - Page not found', loc: el.loc }]
  }
  render(ctx, fallback, parent, fonts, depth + 1)
  build.view.push('}')
}

// Only a requested out-in transition adds a container and a clock.
// CSS classes can replace the built-in animation without screenshots.
export function routeTransition(ctx, el, child, parent, fonts, depth, render) {
  const { build, source } = ctx
  const router = requireRouter(ctx, child)
  if (router.transition || build.routeScope || ctx.loop)
    source.fail(el, 'Use one route transition around the main <RouterView />.')
  const a = attributes(ctx, el)
  const name = a.literal('name', 'fade')
  const mode = a.literal('mode', 'out-in')
  const duration = Number(a.literal('duration', '200'))
  a.finish()
  if (
    mode !== 'out-in' ||
    !Number.isInteger(duration) ||
    duration < 1 ||
    duration > 5000 ||
    !/^[a-zA-Z_][\w-]*$/.test(name)
  )
    source.fail(el, 'Use mode="out-in", a transition name and a duration between 1 and 5000 ms.')
  const custom = source.sheets.some((s) =>
    s.css.nodes.some(
      (r) => r.selector?.includes('.' + name + '-enter-') || r.selector?.includes('.' + name + '-leave-')
    )
  )
  if (!custom && !['slide', 'fade', 'scale'].includes(name))
    source.fail(el, 'Use fade, slide, scale or define the enter and leave classes in this component.')
  router.transition = { duration }
  build.features.add('ANIMATION')
  build.features.add('COMPOSITE')
  const names = new Map()
  for (const [phase, value] of [
    ['leave', -1],
    ['enter', 1]
  ]) {
    const active = '(route_phase==' + value + ')'
    names.set(name + '-' + phase + '-active', active)
    names.set(name + '-' + phase + '-from', '(' + active + '&&route_first)')
    names.set(name + '-' + phase + '-to', '(' + active + '&&!route_first)')
  }
  render(
    ctx,
    {
      ...el,
      tag: 'div',
      props: [],
      children: [child],
      routeClasses: names,
      routeMotion: custom ? 'custom' : name
    },
    parent,
    fonts,
    depth + 1
  )
}
