// Static hook registration is expanded once per component instance. All
// callbacks run synchronously on the existing firmware event loop.
import { expr, num, scalar } from './expressions.js'
import { callback } from './script.js'
export const hookNames = [
  'onMounted',
  'onUnmounted',
  'onTick',
  'onFrame',
  'setInterval',
  'setTimeout',
  'requestAnimationFrame',
  'watch'
]
export function hook(ctx, call, handle) {
  const { source, build } = ctx,
    name = call.callee.name,
    args = call.arguments
  if (ctx.loop) source.fail(call, 'Register hooks outside v-for.')
  if (name === 'watch') return watch(ctx, call)
  const timer = name === 'setInterval' || name === 'setTimeout'
  if (args.length !== (timer ? 2 : 1))
    source.fail(call, 'Expected ' + name + (timer ? '(handler, delayMs).' : '(handler).'))
  if (name === 'onFrame') {
    build.features.add('ANIMATION')
    build.frame.push(`{dirty=1;${callback(ctx, args[0], [num('delta'), num('elapsed_time')])}}`)
    return
  }
  if (name === 'onTick') build.features.add('TIME')
  if (['onTick', 'onMounted', 'onUnmounted'].includes(name)) {
    const list = name === 'onTick' ? build.tick : name === 'onMounted' ? build.mount : build.unmount
    list.push(callback(ctx, args[0], []))
    return
  }
  const id = handle || build.id('timer')
  build.features.add('ANIMATION')
  const ms = timer ? args[1].value : 1
  if (!Number.isInteger(ms) || ms < 1 || ms > 86400000)
    source.fail(call, 'Use a millisecond delay from 1 to 86400000.')
  build.globals.push(`static int ${id};`)
  build.init.push(`${id}=${ms};`)
  // Coalesce late events instead of starving pointer and audio processing.
  const next = name === 'setInterval' ? `${ms}+${id}%${ms}` : '0'
  const body = callback(ctx, args[0], timer ? [] : [num('elapsed_time')])
  build.frame.push(`if(${id}>0&&(${id}-=delta)<=0){${id}=${next};dirty=1;${body}}`)
}
function watch(ctx, call) {
  const { source, build } = ctx
  const [arg, fn, opts] = call.arguments
  if (!arg || !fn || call.arguments.length > 3) source.fail(call, 'Use watch(ref, handler).')
  let immediate = false
  if (opts) {
    const p = opts.properties?.[0]
    if (
      opts.type !== 'ObjectExpression' ||
      opts.properties.length !== 1 ||
      p.key?.name !== 'immediate' ||
      p.computed ||
      p.value?.type !== 'BooleanLiteral'
    )
      source.fail(opts, 'Use { immediate: true } or omit the watch options.')
    immediate = p.value.value
  }
  const getter = arg.type === 'ArrowFunctionExpression' && !arg.params.length && !arg.async
  const value = expr(ctx, getter ? arg.body : arg)
  if (!scalar(value) || (!getter && !value.ref && !value.computed))
    source.fail(arg, 'Watch a scalar ref, computed value, or a zero-argument getter.')
  const last = build.id('last'),
    current = build.id('now')
  const text = value.type === 'string'
  const store = (key, v) => (text ? `copy(${key},${v},TEXT_CAP);` : `${key}=${v};`)
  build.globals.push(
    text ? `static u16 ${last}[TEXT_CAP],${current}[TEXT_CAP];` : `static int ${last},${current};`
  )
  build.watchInit.push(store(last, value.code))
  const run = callback(ctx, fn, [
    { code: current, type: value.type },
    { code: last, type: value.type }
  ])
  if (immediate) build.watchInit.push(store(current, last) + run)
  const condition = text ? `!equal(${last},${current})` : `${last}!=${current}`
  build.watch.push(`${store(current, value.code)}if(${condition}){dirty=1;${run}${store(last, current)}}`)
}
