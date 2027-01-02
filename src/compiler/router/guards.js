import { expr, property, truth } from '../expressions.js'
import { bind, statement } from '../script.js'
import { requireRouter, routeHooks, target } from './bindings.js'

export function registerNavigation(ctx, call) {
  if (call.callee.type === 'Identifier' && routeHooks.includes(call.callee.name)) return call.callee.name
  if (call.callee.type === 'MemberExpression' && ctx.vars.get(call.callee.object.name)?.type === 'router') {
    const method = property(call.callee)
    if (['beforeEach', 'afterEach'].includes(method)) return method
  }
}

// A guard runs synchronously. A route result changes the candidate URL,
// never the currently mounted tree. A bare return advances to the next guard.
function result(ctx, n) {
  if (!n) return 'goto ' + ctx.exit + ';'
  if (n.type === 'ConditionalExpression')
    return (
      'if(' +
      truth(ctx, n.test) +
      '){' +
      result(ctx, n.consequent) +
      '}else{' +
      result(ctx, n.alternate) +
      '}'
    )
  if (n.type === 'ObjectExpression' || expr(ctx, n).type === 'string')
    return 'return route_guard_redirect(' + target(ctx, n) + ',to);'
  if (expr(ctx, n).type === 'boolean')
    return 'if(!(' + truth(ctx, n) + '))return ROUTE_STOP;goto ' + ctx.exit + ';'
  ctx.source.fail(n, 'Return a route, false to cancel, true or nothing to continue.')
}
export function navigationHook(ctx, call, kind) {
  const router = requireRouter(ctx, call)
  const { source, routeScope: scope, build } = ctx
  if (ctx.loop || call.arguments.length !== 1)
    source.fail(call, 'Register one navigation callback outside v-for.')
  let fn = call.arguments[0]
  if (fn.type === 'Identifier' && ctx.methods.has(fn.name)) {
    const method = ctx.methods.get(fn.name)
    method.used = true
    fn = method.node
  }
  if (
    !['FunctionDeclaration', 'ArrowFunctionExpression', 'FunctionExpression'].includes(fn.type) ||
    fn.params.length > 2 ||
    fn.async ||
    fn.generator
  )
    source.fail(fn, 'Use a synchronous (to, from) => { ... } navigation callback.')
  const guard = kind !== 'afterEach'
  const inner = { ...ctx, vars: new Map(ctx.vars), exit: build.id('end_guard'), guard }
  if (guard) inner.guardResult = result
  for (const [i, p] of fn.params.entries()) bind(inner, p, { type: 'route', code: i ? 'from' : 'to' })
  const body =
    fn.body.type === 'BlockStatement'
      ? statement(inner, fn.body)
      : guard
        ? result(inner, fn.body)
        : statement(inner, { type: 'ExpressionStatement', expression: fn.body })
  let when = '1'
  if (kind === 'onBeforeRouteLeave' || kind === 'onBeforeRouteUpdate') {
    if (!scope) source.fail(call, 'Place ' + kind + ' in a page, layout or one of its components.')
    const leave = '(reload||!(' + scope.match('to') + '))'
    when = scope.active + '&&' + (kind === 'onBeforeRouteLeave' ? '' : '!') + leave
  } else if (scope) when = scope.active
  const code = 'if(' + when + '){do{' + body + '}while(0);' + inner.exit + ':;}'
  if (!guard) router.after.push(code)
  else router.before.push({ kind, code, depth: scope?.depth ?? 0 })
}
export function guardProgram(router) {
  const stages = ['onBeforeRouteLeave', 'beforeEach', 'onBeforeRouteUpdate']
  router.before.sort(
    (a, b) =>
      stages.indexOf(a.kind) - stages.indexOf(b.kind) ||
      (a.kind === 'onBeforeRouteLeave' ? b.depth - a.depth : a.depth - b.depth)
  )
  return [
    'static int app_route_guard(const Route *to,const Route *from,int reload){loop_reset();',
    ...router.before.map((b) => b.code),
    'return ROUTE_ALLOW;}',
    ...router.disposers,
    'static void app_route_depart(const Route *to,int reload){loop_reset();',
    ...router.depart,
    '}',
    'static void app_route_after(const Route *to,const Route *from){loop_reset();',
    ...router.after,
    '}'
  ]
}
