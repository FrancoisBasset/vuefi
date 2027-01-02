import { bool, expr, expect, num, property, str } from '../expressions.js'
import { stringify } from '../strings.js'
import { internalPath } from './meta.js'

export const routeHooks = ['onBeforeRouteLeave', 'onBeforeRouteUpdate']
export const routeHelpers = ['useRouter', 'useRoute', ...routeHooks, 'definePageMeta']
export function requireRouter(ctx, at) {
  if (!ctx.build.router)
    ctx.source.fail(at, 'Add <RouterView /> to App.vue and a page in pages/ to enable native routing.')
  return ctx.build.router
}
export function useRouting(ctx, n) {
  requireRouter(ctx, n)
  if (n.arguments.length) ctx.source.fail(n, 'Call ' + n.callee.name + '() without arguments.')
  return n.callee.name === 'useRouter' ? { type: 'router' } : { type: 'route', code: 'route' }
}
const reactive = (v) => ({ ...v, storage: 'route_revision' })
function metadata(ctx, n, obj, key) {
  const router = ctx.build.router
  const type = router.types.get(key) ?? (['layout', 'title'].includes(key) ? 'string' : null)
  if (!type) ctx.source.fail(n, 'Unknown route.meta.' + key + '. Declare it with definePageMeta().')
  // Only materialize metadata actually read by the application.
  router.fields ??= new Map()
  if (!router.fields.has(key)) {
    const id = ctx.build.id('route_meta')
    const values = [null, ...router.routes].map((r) => {
      const value = key === 'layout' ? r?.layout : r?.meta[key]
      return type === 'string' ? ctx.source.literal(value || '', n) : Number(value ?? 0)
    })
    ctx.build.globals.push(
      'static const ' + (type === 'string' ? 'Text' : 'int') + ' ' + id + '[]={' + values.join(',') + '};'
    )
    router.fields.set(key, id)
  }
  return reactive({ type, code: router.fields.get(key) + '[' + obj.code + '->id]' })
}
export function routeMember(ctx, n, object, p) {
  if (object.type === 'router') {
    if (p === 'canGoBack') return reactive(bool('(route_index>0)'))
    if (p === 'canGoForward') return reactive(bool('(route_index+1<route_count)'))
    if (p === 'historyLength') return reactive(num('route_count'))
    if (p === 'error') return reactive(str('route_error'))
    if (p === 'currentRoute') return { type: 'route', code: 'route' }
    ctx.source.fail(n, 'Read router.canGoBack, canGoForward, historyLength, currentRoute or error.')
  }
  if (object.type === 'route') {
    if (['path', 'fullPath', 'hash', 'name'].includes(p))
      return reactive(str(object.code + '->' + (p === 'fullPath' ? 'full' : p)))
    if (['params', 'query', 'meta'].includes(p)) return { type: 'route-' + p, code: object.code }
    ctx.source.fail(n, 'Read route.path, fullPath, name, params, query, hash or meta.')
  }
  if (object.type === 'route-meta') {
    const key = p ?? n.property.value
    if (typeof key !== 'string') ctx.source.fail(n, 'Use a named metadata property.')
    return metadata(ctx, n, object, key)
  }
  if (object.type === 'route-params' || object.type === 'route-query') {
    const key =
      p == null ? expect(ctx, n.property, expr(ctx, n.property), 'string') : ctx.source.literal(p, n)
    return reactive(
      str(
        object.type === 'route-query'
          ? 'route_query(' + object.code + ',' + key + ',0)'
          : 'route_param(' + object.code + ',' + key + ')'
      )
    )
  }
}
export function queryAll(ctx, n, obj) {
  if (obj.type !== 'route' || n.arguments.length !== 1)
    ctx.source.fail(n, 'Use route.queryAll("key") to read repeated query values.')
  const key = expect(ctx, n, expr(ctx, n.arguments[0]), 'string')
  const args = obj.code + ',' + key
  return reactive({
    type: 'array',
    item: 'string',
    code: 'route_values(' + args + ')',
    length: 'route_query_count(' + args + ')'
  })
}

function fields(ctx, obj) {
  if (obj.type !== 'ObjectExpression')
    ctx.source.fail(obj, 'Use an object literal with named route properties.')
  const map = new Map()
  for (const p of obj.properties) {
    const k = p.key?.name ?? p.key?.value
    if (p.type !== 'ObjectProperty' || p.computed || typeof k !== 'string' || !k || map.has(k))
      ctx.source.fail(p, 'Use distinct non-empty keys in the route location.')
    map.set(k, p.value)
  }
  return map
}
function pairs(ctx, obj, key, record) {
  const props = fields(ctx, obj)
  const values = []
  for (const [name, value] of props) {
    if (key === 'params' && record && !record.params.includes(name))
      ctx.source.fail(value, 'Unknown parameter "' + name + '" on route "' + record.name + '".')
    const items = key === 'query' && value.type === 'ArrayExpression' ? value.elements : [value]
    for (const n of items) {
      if (!n || n.type === 'SpreadElement') ctx.source.fail(value, 'List each query value explicitly.')
      const text = stringify(ctx, n, expr(ctx, n))
      values.push('{' + ctx.source.literal(name, n) + ',' + text + '}')
    }
  }
  if (values.length > (key === 'params' ? 32 : 64)) ctx.source.fail(obj, 'Too many ' + key + ' values.')
  if (key === 'params' && record) checkRequired(ctx, record, props, obj)
  if (!values.length) return ''
  return (
    ',.' +
    key +
    '=(const RoutePair[]){' +
    values.join(',') +
    '},.' +
    (key === 'params' ? 'param' : 'query') +
    '_count=' +
    values.length
  )
}
function checkRequired(ctx, record, props, at) {
  for (const part of record.parts)
    if (part.kind === 1 && !props.has(part.name))
      ctx.source.fail(at, 'Route "' + record.name + '" requires params.' + part.name + '.')
}
function string(ctx, n) {
  return expect(ctx, n, expr(ctx, n), 'string')
}
export function target(ctx, n) {
  const router = requireRouter(ctx, n)
  const { source } = ctx
  const props = n.type === 'ObjectExpression' ? fields(ctx, n) : new Map([['path', n]])
  for (const key of props.keys())
    if (!['path', 'name', 'params', 'query', 'hash'].includes(key))
      source.fail(n, 'Unknown route property "' + key + '".')
  if (!props.size || (props.has('path') && props.has('name')) || (props.has('params') && !props.has('name')))
    source.fail(n, 'Choose { path } or { name, params }. Both accept query and hash.')
  let content = '.param_count=0'
  const path = props.get('path'),
    name = props.get('name')
  let record
  if (path) {
    if (path.type === 'StringLiteral') internalPath(source, path, path.value)
    content = '.path=' + string(ctx, path)
  } else if (name) {
    if (name.type === 'StringLiteral') {
      record = router.names.get(name.value)
      if (!record)
        source.fail(name, 'Unknown route name "' + name.value + '". Run vuefi routes to list names.')
      if (!props.has('params')) checkRequired(ctx, record, new Map(), n)
    }
    content = '.name=' + string(ctx, name)
  }
  for (const key of ['params', 'query'])
    if (props.has(key)) content += pairs(ctx, props.get(key), key, record)
  if (props.has('hash')) content += ',.hash=' + string(ctx, props.get('hash'))
  return '(RouteTarget){' + content + '}'
}
export function navigate(ctx, n) {
  const method = property(n.callee)
  const args = n.arguments
  if (ctx.guard)
    ctx.source.fail(n, 'Return a route or false from a guard instead of calling router.' + method + '().')
  if (!args.length && ['back', 'forward', 'reload'].includes(method))
    return 'route_go(' + { back: -1, forward: 1, reload: 0 }[method] + ');'
  if (args.length === 1 && ['push', 'replace', 'go'].includes(method)) {
    const a = args[0]
    if (method === 'go' && a.type !== 'ObjectExpression') {
      const value = expr(ctx, a)
      if (value.type === 'number') return 'route_go(' + value.code + ');'
    }
    return 'route_navigate(' + target(ctx, a) + ',' + Number(method === 'replace') + ');'
  }
  ctx.source.fail(n, 'Use router.push(to), replace(to), back(), forward(), go(delta or path) or reload().')
}
