// Static hook registration is expanded once per component instance. All
// callbacks run synchronously on the existing firmware event loop.
import { expr, num, scalar, str } from './expressions.js'
import { callback } from './script.js'
const networkEvents = new Map([
  ['onConnecting', 'NET_CONNECTING'],
  ['onConnected', 'NET_CONNECTED'],
  ['onOnline', 'NET_CONNECTED'],
  ['onDisconnected', 'NET_DISCONNECTED'],
  ['onOffline', 'NET_DISCONNECTED'],
  ['onNetworkError', 'NET_ERROR'],
  ['onWifiScan', 'NET_SCAN']
])
export const hookNames = [
  ...networkEvents.keys(),
  'onMounted',
  'onUnmounted',
  'onTick',
  'onFrame',
  'setInterval',
  'setTimeout',
  'requestAnimationFrame',
  'watch',
  'watchEffect'
]
export function hook(ctx, call, handle) {
  const { source, build } = ctx,
    name = call.callee.name,
    args = call.arguments
  if (ctx.loop) source.fail(call, 'Register hooks outside v-for.')
  // Frame callbacks and dependency tracking must finish in this pass.
  // Unmount has no future event loop to resume a suspended task.
  if (
    ['onFrame', 'watchEffect', 'onUnmounted'].includes(name) &&
    (args[0]?.async || ctx.methods.get(args[0]?.name)?.node.async)
  )
    source.fail(
      call,
      'Use a synchronous ' + name + ' callback. Start network tasks on mount or on a user action.'
    )
  if (name === 'watch') return watch(ctx, call)
  if (name === 'requestAnimationFrame') {
    const request = scheduleFrame(ctx, call)
    if (handle) build.globals.push('static int ' + handle + ';')
    build.init.push((handle ? handle + '=' : '') + request + ';')
    return
  }
  const timer = name === 'setInterval' || name === 'setTimeout'
  if (args.length !== (timer ? 2 : 1))
    source.fail(call, 'Expected ' + name + (timer ? '(handler, delayMs).' : '(handler).'))
  if (networkEvents.has(name)) {
    build.features.add('NETWORK')
    const event = networkEvents.get(name)
    if (name === 'onWifiScan') build.features.add('WIFI')
    const handle = callback(ctx, args[0], name === 'onNetworkError' ? [str('net.error')] : [])
    build.netEvents.push(`if(event==${event}){${handle}}`)
    return
  }
  if (name === 'watchEffect') return effect(ctx, args[0])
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

// Effects depend on scalar storage or on one whole list. A snapshot belongs
// to one effect, so cascading effects can schedule each other in either order.
// Snapshot *after* the body to avoid reacting to the effect's own writes.
function effect(ctx, fn) {
  const track = new Map(),
    { build, source } = ctx
  const body = callback({ ...ctx, track }, fn, [])
  const ran = build.id('ran'),
    changes = ['!' + ran],
    reset = [],
    capture = []
  build.globals.push(`static int ${ran};`)
  build.watchInit.push(`${ran}=0;`)
  for (const [key, flag] of track) {
    const copy = build.id('snapshot')
    const binding = build.refs.find((r) => r.code === key)
    const bytes = binding?.bytes ?? (binding?.type === 'string' ? build.textCap * 2 : 4)
    build.watchBytes = (build.watchBytes || 0) + bytes
    if (build.watchBytes > 4 * 1024 * 1024)
      source.fail(fn, 'Reactive effects need more than 4 MiB of snapshots. Watch a scalar instead.')
    build.globals.push(`static u8 ${flag},${copy}[sizeof(${key})];`)
    changes.push(`(${flag}&&!same_storage(&${key},${copy},sizeof(${key})))`)
    reset.push(`${flag}=0;`)
    capture.push(`if(${flag})memcpy(${copy},&${key},sizeof(${key}));`)
  }
  build.watch.push(`if(${changes.join('||')}){dirty=${ran}=1;${reset.join('')}${body}${capture.join('')}}`)
}

// A new call on the same site only queues work. It does not recursively
// expand the function body or run itself while this frame is being delivered.
export function scheduleFrame(ctx, n, renderer = null) {
  const { build, source } = ctx
  if (ctx.loop || n.arguments.length !== 1)
    source.fail(n, 'Use requestAnimationFrame(handler) outside v-for.')
  const fn = n.arguments[0]
  if (fn.async || ctx.methods.get(fn.name)?.node.async) source.fail(fn, 'Use a synchronous frame handler.')
  const frames = (build.scheduledFrames ??= [])
  const sites = ctx.frameSites
  let site = sites.get(n)
  if (!site) {
    if (frames.length >= 256) source.fail(n, 'Too many animation callback sites.')
    build.features.add('ANIMATION')
    site = frames.push('')
    sites.set(n, site)
    build.init.push('cancel_frame(0,' + site + ');')
    build.unmount.push('cancel_frame(0,' + site + ');')
    const previous = build.calls
    build.calls = []
    try {
      const body = callback(ctx, fn, [num('elapsed_time')])
      // Requeue before invoking the handler. Replacement, disposal and
      // setAnimationLoop(null) work even inside the current callback.
      const repeat = renderer
        ? `if(${renderer}.disposed)break;${renderer}.animation=request_frame(${site});`
        : ''
      frames[site - 1] = 'case ' + site + ':{' + repeat + 'dirty=1;' + body + '}break;'
    } finally {
      build.calls = previous
    }
  }
  return 'request_frame(' + site + ')'
}
export function runScheduledFrames(build) {
  return build.scheduledFrames
    ? [
        'snapshot_frames();for(int i=0;i<frame_length&&!fault;i++){switch(frame_ready[i].site){',
        ...build.scheduledFrames,
        '}}frame_length=0;'
      ]
    : []
}
