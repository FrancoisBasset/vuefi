// Async functions lower to native state machines. Each await stores one
// continuation number. Locals are indexed by task, never by C stack address.
import { bind, callback, statement } from './script.js'
import { expr, expect, named, num, bool, property, scalar, str, truth } from './expressions.js'
import { fields, headerName, jsonValue } from './web.js'
import { networkAction } from './network.js'

function storage(ctx, type, name = 'saved') {
  const id = ctx.build.id(name)
  ctx.build.globals.push(
    type === 'string' ? `static u16 ${id}[VF_CHANNELS][TEXT_CAP];` : `static int ${id}[VF_CHANNELS];`
  )
  return `${id}[t->index]`
}
function save(ctx, id, value, mutable = false, start = 't') {
  if (!scalar(value)) ctx.source.fail(id, 'Save a scalar string, boolean or integer in an async local.')
  const code = storage(ctx, value.type)
  bind(ctx, id, { type: value.type, code, mutable })
  const dest = code.replace('[t->index]', `[${start}->index]`)
  return value.type === 'string' ? `async_copy(${start},${dest},${value.code});` : `${dest}=${value.code};`
}
function guard(ctx) {
  return `if(t->error)goto ${ctx.reject};`
}
function suspend(ctx, what) {
  const index = ++ctx.job.states
  if (index > 128) ctx.source.fail(ctx.job.node, 'Use at most 128 awaits per handler.')
  return `t->pc=${index};t->wait=${what};return; resume${index}:; ${guard(ctx)}`
}
const methods = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD']
const reserved =
  /^(host|connection|content-length|transfer-encoding|upgrade|trailer|te|expect|accept-encoding|cookie|origin|referer|(?:sec|proxy)-.*)$/i

function fetchCall(ctx, n) {
  const [url, opts] = n.arguments
  const { source, build } = ctx
  if (!url || n.arguments.length > 2)
    source.fail(n, 'Use await fetch(url, { method, headers, body, timeout, signal, onProgress }).')
  const options = opts ? fields(ctx, opts, 'fetch options') : new Map()
  const supported = ['method', 'headers', 'body', 'timeout', 'signal', 'onProgress', 'redirect', 'maxBytes']
  for (const [key, val] of options)
    if (!supported.includes(key))
      source.fail(val, 'Unknown fetch option "' + key + '". Choose ' + supported.join(', ') + '.')
  function choice(key, choices) {
    const val = options.get(key)
    if (!val) return choices[0]
    const word = key === 'method' && val.type === 'StringLiteral' ? val.value.toUpperCase() : val.value
    if (val.type !== 'StringLiteral' || !choices.includes(word))
      source.fail(val, 'Use a literal ' + key + ' from ' + choices.join(', ') + '.')
    return word
  }
  const method = choice('method', methods)
  const redirect = choice('redirect', ['follow', 'error'])
  const int = (key, fallback) => {
    const node = options.get(key)
    return node ? expect(ctx, node, expr(ctx, node), 'number') : fallback
  }
  const addr = expect(ctx, url, expr(ctx, url), 'string')
  const lines = []
  let progress = 0
  if (options.has('onProgress')) {
    const fn = options.get('onProgress')
    if (fn.async || ctx.methods.get(fn.name)?.node.async)
      source.fail(fn, 'Use a synchronous progress handler.')
    const code = callback({ ...ctx, track: null }, fn, [{ type: 'progress' }])
    progress = build.progress.push(code)
  }
  // Evaluate the URL while the previous response is still available.
  const snapshot = build.id('url')
  lines.push(
    `Text ${snapshot}=${addr};`,
    guard(ctx),
    `async_request(t,${progress});`,
    guard(ctx),
    `web_start(t->request,${snapshot},WEB_${method},${int('timeout', 'NET_TIMEOUT')},${int('maxBytes', 'WEB_ENTITY')},${redirect === 'follow' ? 5 : 0});`
  )
  // Old response handles are no longer valid from here.
  ++ctx.job.response
  if (options.has('headers')) {
    const seen = new Set()
    for (const [key, v] of fields(ctx, options.get('headers'), 'HTTP headers')) {
      if (reserved.test(key) || seen.has(key.toLowerCase()))
        source.fail(v, 'Reserved or duplicate HTTP header "' + key + '".')
      const name = headerName(ctx, v, key)
      seen.add(key.toLowerCase())
      lines.push(`web_header(t->request,${name},${expect(ctx, v, expr(ctx, v), 'string')});`)
    }
  }
  if (options.has('body')) {
    const b = options.get('body')
    if (['GET', 'HEAD'].includes(method))
      source.fail(b, method + ' cannot send a body. Use POST, PUT, PATCH or DELETE.')
    lines.push(`web_body(t->request,${expect(ctx, b, expr(ctx, b), 'string')});`)
  }
  if (options.has('signal')) {
    const v = options.get('signal')
    const signal = expr(ctx, v)
    if (signal.type !== 'signal')
      source.fail(v, 'Use signal: controller.signal with const controller = new AbortController().')
    lines.push(`t->request->signal=&${signal.code};`)
  }
  lines.push(guard(ctx), suspend(ctx, 'WAIT_FETCH'))
  return { code: lines.join('\n'), value: { type: 'response', response: ctx.job.response } }
}
function jsonParse(ctx, n) {
  const arg = n.arguments[0]
  if (n.arguments.length !== 1) ctx.source.fail(n, 'Use JSON.parse(text).')
  const text = expect(ctx, arg, expr(ctx, arg), 'string')
  ctx.job.document++
  return {
    code: `if(!json_from(&t->json,${text}))t->error=L"Invalid or oversized JSON";${guard(ctx)}`,
    value: jsonValue(ctx)
  }
}
function awaitCall(ctx, n) {
  const call = n.argument
  const fn = call.callee
  const { source, job } = ctx
  if (call.type !== 'CallExpression')
    source.fail(n, 'Await fetch(), network.connect() or a response body method.')
  if (named(fn, 'fetch')) return fetchCall(ctx, call)
  if (fn.type === 'Identifier' && ctx.methods.get(fn.name)?.node.async) {
    const method = ctx.methods.get(fn.name)
    const args = call.arguments.map((a) => expr(ctx, a))
    const { build } = ctx
    if (args.length !== method.node.params.length) source.fail(call, 'Wrong number of async arguments.')
    if (build.calls.includes(method) || build.calls.length >= 16 || ++build.expandedCalls > 4096)
      source.fail(n, 'Recursive or deeply nested async calls are unsupported.')
    build.calls.push(method)
    method.used = true
    const scope = {
      ...method.ctx,
      job,
      vars: new Map(method.ctx.vars),
      reject: ctx.reject,
      exit: build.id('returned')
    }
    const head = method.node.params.map((p, i) => save(scope, p, args[i])).join('')
    const code = body(scope, method.node.body)
    build.calls.pop()
    return { code: `{${head}${guard(ctx)}${code} ${scope.exit}:;}` }
  }
  if (fn.type !== 'MemberExpression')
    source.fail(n, 'Await fetch(), network.connect() or a response body method.')
  const chained = fn.object.type === 'AwaitExpression' ? awaitCall(ctx, fn.object) : null
  const object = chained ? chained.value : expr(ctx, fn.object)
  const key = property(fn)
  const prefix = chained?.code ?? ''
  if (object?.type === 'network' && ['connect', 'reconnect'].includes(key)) {
    return {
      code: networkAction(ctx, call, key) + suspend(ctx, 'WAIT_NETWORK'),
      value: bool('net.connected')
    }
  }
  if (object?.type !== 'response' || object.response !== job.response || call.arguments.length)
    source.fail(n, 'Read the latest response with await response.json(), .text() or .arrayBuffer().')
  let code = prefix + `if(!async_consume(t))goto ${ctx.reject};`
  if (key === 'json') {
    job.document++
    code += `if(!json_bytes(&t->json,t->request->data,t->request->used))t->error=L"Invalid or oversized JSON";${guard(ctx)}`
    return { code, value: jsonValue(ctx) }
  }
  if (key === 'text') return { code, value: str('async_utf8(t,t->request->data,t->request->used)') }
  if (key === 'arrayBuffer') return { code, value: { type: 'bytes', response: job.response } }
  source.fail(n, 'Choose response.json(), response.text() or response.arrayBuffer().')
}
function resolve(ctx, n) {
  if (n.type === 'AwaitExpression') return awaitCall(ctx, n)
  if (
    n.type === 'CallExpression' &&
    n.callee.type === 'MemberExpression' &&
    named(n.callee.object, 'JSON') &&
    property(n.callee) === 'parse'
  )
    return jsonParse(ctx, n)
  if (n.type === 'NewExpression' && named(n.callee, 'Uint8Array') && n.arguments.length === 1) {
    const buf = resolve(ctx, n.arguments[0])
    if (buf.value?.type !== 'bytes') ctx.source.fail(n, 'Use new Uint8Array(await response.arrayBuffer()).')
    return buf
  }
  return { code: '', value: expr(ctx, n) }
}
function local(ctx, d, mutable) {
  if (
    d.init.type === 'NewExpression' &&
    named(d.init.callee, 'AbortController') &&
    !d.init.arguments.length
  ) {
    const code = storage(ctx, 'boolean')
    bind(ctx, d.id, { type: 'abort', code })
    return code + '=0;'
  }
  const { code, value } = resolve(ctx, d.init)
  if (!value) ctx.source.fail(d, 'This async function does not return a value.')
  if (value.json || ['response', 'headers', 'bytes', 'signal'].includes(value.type)) {
    if (mutable) ctx.source.fail(d, 'Use const for a response, JSON or byte buffer.')
    if (value.json) {
      const index = storage(ctx, 'number', 'jsonId')
      bind(ctx, d.id, jsonValue(ctx, index))
      return code + `${index}=${value.json};` + guard(ctx)
    }
    bind(ctx, d.id, value)
    return code
  }
  return code + save(ctx, d.id, value, mutable) + guard(ctx)
}
function attempt(ctx, n) {
  const id = (prefix) => ctx.build.id(prefix)
  const end = id('endtry')
  const caught = n.handler ? id('caught') : null
  const failed = n.finalizer ? id('failed') : ctx.reject
  const returned = n.finalizer ? id('returned') : ctx.exit
  const attempt = { ...ctx, exit: returned, reject: caught || failed }
  let code = branch(attempt, n.block) + `goto ${end};`
  if (n.handler) {
    const scope = { ...ctx, vars: new Map(ctx.vars), reject: failed, exit: returned }
    code += caught + ':;'
    if (n.handler.param) {
      const err = storage(ctx, 'string', 'exception')
      bind(scope, n.handler.param, { type: 'exception', code: err })
      code += `copy(${err},t->error,TEXT_CAP);`
    }
    code += 't->error=0;' + branch(scope, n.handler.body)
  }
  if (!n.finalizer) return `{${code}${end}:;}`
  const resume = storage(ctx, 'number', 'pending')
  const error = storage(ctx, 'string', 'savedError')
  const clean = id('finally')
  return `{${code}
    ${end}: ${resume}=0;goto ${clean};
    ${failed}: ${resume}=1;copy(${error},t->error,TEXT_CAP);t->error=0;goto ${clean};
    ${returned}: ${resume}=2;
    ${clean}:; ${branch(ctx, n.finalizer)}
    if(${resume}==1){ t->error=${error};goto ${ctx.reject};}
    if(${resume}==2)goto ${ctx.exit};
  }`
}
function branch(ctx, n) {
  switch (n.type) {
    case 'BlockStatement': {
      if (n.directives?.length) ctx.source.fail(n, 'Directives are unsupported.')
      const nested = { ...ctx, vars: new Map(ctx.vars) }
      return '{\n' + n.body.map((s) => branch(nested, s)).join('\n') + '\n}'
    }
    case 'TryStatement':
      return attempt(ctx, n)
    case 'ThrowStatement': {
      let arg = n.argument
      if (
        ['NewExpression', 'CallExpression'].includes(arg.type) &&
        named(arg.callee, 'Error') &&
        arg.arguments.length === 1
      )
        arg = arg.arguments[0]
      const v = expr(ctx, arg)
      const msg = v.type === 'exception' ? v.code : expect(ctx, arg, v, 'string')
      return `async_throw(t,${msg});goto ${ctx.reject};`
    }
    case 'IfStatement': {
      const test = truth(ctx, n.test)
      const id = ctx.build.id('condition')
      const yes = branch(ctx, n.consequent)
      const no = n.alternate ? 'else{' + branch(ctx, n.alternate) + '}' : ''
      return `{int ${id}=${test};${guard(ctx)} if(${id}){${yes}}${no}}`
    }
    case 'VariableDeclaration':
      if (n.kind === 'var' || n.declarations.some((d) => !d.init))
        ctx.source.fail(n, 'Initialize each const or let.')
      return n.declarations.map((d) => local(ctx, d, n.kind === 'let')).join('\n')
    case 'ExpressionStatement': {
      const v = n.expression
      if (v.type === 'AwaitExpression') return awaitCall(ctx, v).code
      if (v.type === 'AssignmentExpression' && v.right.type === 'AwaitExpression') {
        const { code, value } = awaitCall(ctx, v.right)
        if (!value) ctx.source.fail(v, 'This async function does not return a value.')
        const right = { ...v.right, type: 'VueFIResolved', value }
        return code + statement(ctx, { ...n, expression: { ...v, right } }) + guard(ctx)
      }
      break
    }
    case 'ReturnStatement':
      if (n.argument?.type === 'AwaitExpression')
        return awaitCall(ctx, n.argument).code + 'goto ' + ctx.exit + ';'
      break
  }
  return statement(ctx, n) + guard(ctx)
}
function body(ctx, n) {
  return branch(ctx, n.type === 'BlockStatement' ? n : { type: 'ExpressionStatement', expression: n })
}
export function startAsync(ctx, n, args) {
  const { build, source } = ctx
  if (ctx.loop)
    source.fail(n, 'Start the async handler in the parent and pass the current row as scalar arguments.')
  if (n.params.length > args.length || n.generator)
    source.fail(n, 'Use simple parameters in an async handler.')
  for (const feature of ['ASYNC', 'NETWORK', 'WEB']) build.features.add(feature)
  const handler = build.tasks.push('')
  const start = build.id('start')
  const exit = build.id('done')
  const job = { node: n, states: 0, response: 0, document: 0 }
  const scope = { ...ctx, job, exit, reject: exit, vars: new Map(ctx.vars), track: null }
  const params = n.params.map((p, i) => save(scope, p, args[i], false, start)).join('\n')
  const code = body(scope, n.body)
  const labels = Array.from({ length: job.states }, (_, i) => `case ${i + 1}:goto resume${i + 1};`).join('')
  build.tasks[handler - 1] = `static void task_${handler}(AsyncTask *t){
    switch(t->pc){case 0:break;${labels}}
    ${guard(scope)}
    ${code}
    ${exit}: async_finish(t);
  }`
  // onMounted(load) and watch(..., load) have separate continuations
  // but share a method in this particular component instance.
  let acquire = `async_new(${handler})`
  if (ctx.routeTasks) {
    if (!ctx.routeTasks.has(n)) ctx.routeTasks.set(n, handler)
    acquire = `async_for_route(${handler},${ctx.routeScope?.id ?? 0},${ctx.routeTasks.get(n)},route_revision)`
  }
  return `do {AsyncTask *${start}=${acquire};if(${start}){${params}app_async(${start});}}while(0);`
}
