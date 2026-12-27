import { str, num, bool, expr, property, named, expect, scalar } from './expressions.js'
import { stringify } from './strings.js'

// HTTP methods and names become C literals only after ASCII token validation.
// Values are compiled expressions, validated again when building wire bytes.
export function headerName(ctx, n, key) {
  if (typeof key !== 'string' || !/^[!#$%&'*+.^_`|~0-9A-Za-z-]{1,127}$/.test(key))
    ctx.source.fail(n, 'Use a literal HTTP header name of up to 127 characters.')
  return JSON.stringify(key)
}
export function fields(ctx, n, kind) {
  if (n?.type !== 'ObjectExpression') ctx.source.fail(n, 'Use an object literal for ' + kind + '.')
  const result = new Map()
  for (const p of n.properties) {
    const key = p.key?.name ?? p.key?.value
    if (p.type !== 'ObjectProperty' || p.computed || typeof key !== 'string' || result.has(key))
      ctx.source.fail(p, 'Use unique literal keys for ' + kind + '.')
    result.set(key, p.value)
  }
  return result
}
function current(ctx, n, v) {
  if (v.response !== undefined && v.response !== ctx.job?.response)
    ctx.source.fail(n, 'Read this response before the next fetch. Save any needed fields in local variables.')
  if (v.document !== undefined && v.document !== ctx.job?.document)
    ctx.source.fail(n, 'Read JSON fields before parsing another JSON document.')
}
export function jsonValue(ctx, path = '1') {
  ctx.build.features.add('JSON')
  return { ...str(`async_scalar(t,${path})`), json: path, document: ctx.job.document }
}
export function webMember(ctx, n, object, key) {
  current(ctx, n, object)
  const r = 't->request'
  if (object.type === 'response') {
    if (key === 'status') return num(r + '->status')
    if (key === 'ok') return bool('(' + r + '->status>=200 && ' + r + '->status<300)')
    if (key === 'redirected') return bool('(' + r + '->redirects>0)')
    if (key === 'statusText') return str('async_decode(t,' + r + '->status_text)')
    if (key === 'url') return str('async_decode(t,' + r + '->url.text)')
    if (key === 'bodyUsed') return bool(r + '->consumed')
    if (key === 'headers') return { ...object, type: 'headers' }
    ctx.source.fail(n, 'Read response.ok, status, statusText, url, redirected, headers or bodyUsed.')
  }
  if (object.type === 'bytes') {
    if (key === 'byteLength' || key === 'length') return num(r + '->used')
    if (n.computed) return num(`async_byte(t,${expect(ctx, n.property, expr(ctx, n.property), 'number')})`)
    ctx.source.fail(n, 'Read bytes.byteLength or bytes[index].')
  }
  if (object.type === 'abort') {
    if (key === 'signal') return { ...object, type: 'signal' }
    ctx.source.fail(n, 'Use controller.signal or controller.abort().')
  }
  if (object.type === 'signal' && key === 'aborted') return bool(object.code)
  if (object.type === 'exception') {
    if (key === 'message') return str(object.code)
    if (key === 'name') return str('async_name(' + object.code + ')')
    ctx.source.fail(n, 'Read the caught error with error.message or error.name.')
  }
  if (object.type === 'progress') {
    if (key === 'loaded') return num(r + '->used')
    if (key === 'total') return num(`(${r}->has_size?(int)${r}->length:0)`)
    if (key === 'lengthComputable') return bool(r + '->has_size')
    ctx.source.fail(n, 'Read progress.loaded, total or lengthComputable.')
  }
  if (object.json) {
    if (key === 'length') return num(`t->json.values[${object.json}].size`)
    if (key) return jsonValue(ctx, `json_key(&t->json,${object.json},${ctx.source.literal(key, n)})`)
    if (n.computed) {
      const index = expr(ctx, n.property)
      if (index.type === 'string') return jsonValue(ctx, `json_key(&t->json,${object.json},${index.code})`)
      return jsonValue(ctx, `json_index(&t->json,${object.json},${expect(ctx, n.property, index, 'number')})`)
    }
  }
}
function encode(ctx, n) {
  const parts = []
  const raw = (s) => parts.push(`{${ctx.source.literal(s, n)},0}`)
  function write(node, depth) {
    if (depth > 32 || parts.length > 1024) ctx.source.fail(node, 'Use a smaller JSON value.')
    if (node.type === 'NullLiteral') return raw('null')
    if (node.type === 'ObjectExpression') {
      raw('{')
      let i = 0
      for (const [key, value] of fields(ctx, node, 'JSON.stringify')) {
        raw((i++ ? ',' : '') + JSON.stringify(key) + ':')
        write(value, depth + 1)
      }
      raw('}')
      return
    }
    if (node.type === 'ArrayExpression') {
      raw('[')
      node.elements.forEach((v, i) => {
        if (!v || v.type === 'SpreadElement')
          ctx.source.fail(node, 'Use JSON arrays without holes or spreads.')
        if (i) raw(',')
        write(v, depth + 1)
      })
      raw(']')
      return
    }
    const value = expr(ctx, node)
    const emit = (v) => {
      if (!scalar(v)) ctx.source.fail(node, 'Use scalar fields in JSON.stringify().')
      parts.push(`{${stringify(ctx, node, v)},${Number(v.type === 'string')}}`)
    }
    if (value.type === 'props' && value.record) {
      raw('{')
      let i = 0
      for (const [key, v] of value.fields) {
        raw((i++ ? ',' : '') + JSON.stringify(key) + ':')
        emit(v)
      }
      return raw('}')
    }
    emit(value)
  }
  write(n, 0)
  return str(`json_join(${ctx.job ? '&t->error' : '0'},(JsonPart[]){${parts.join(',')},{0,0}})`)
}
export function webCall(ctx, n) {
  const fn = n.callee
  if (named(fn, 'fetch')) ctx.source.fail(n, 'Use const response = await fetch(url) inside an async handler.')
  if (fn.type !== 'MemberExpression') return
  const key = property(fn)
  if (named(fn.object, 'JSON')) {
    ctx.build.features.add('JSON')
    if (key === 'stringify' && n.arguments.length === 1) return encode(ctx, n.arguments[0])
    ctx.source.fail(n, 'Use JSON.stringify(value) or const data = JSON.parse(text) in an async handler.')
  }
  if (['get', 'has'].includes(key)) {
    const object = expr(ctx, fn.object)
    if (object.type !== 'headers') return
    current(ctx, n, object)
    const arg = n.arguments[0]
    if (n.arguments.length !== 1 || arg.type !== 'StringLiteral')
      ctx.source.fail(n, 'Pass a literal HTTP header name.')
    const name = headerName(ctx, arg, arg.value)
    return key === 'get' ? str(`async_field(t,${name})`) : bool(`(web_field(t->request,${name}).ptr!=0)`)
  }
}
export function assignJSON(ctx, arr, value, n) {
  if (!arr.mutable || arr.firmware || !arr.capacity)
    ctx.source.fail(n, 'Use a mutable ref list to receive a JSON array.')
  const temp = ctx.build.id('rows')
  const index = ctx.build.id('index')
  const record = ctx.build.id('row')
  const id = ctx.build.id('items')
  const set = (type, code, key) => {
    if (type === 'string') return `async_copy(t,${code},async_scalar(t,${key}));`
    return `${code}=${type === 'number' ? 'async_number' : 'async_bool'}(t,${key});`
  }
  ctx.build.globals.push(`static ${arr.entry} ${temp}[${arr.capacity}];`)
  const dest = `${temp}[${index}]`
  const fill = arr.shape
    ? [
        `if(t->json.values[${record}].type!=J_OBJECT){t->error=L"Expected JSON objects in this list";break;}`,
        ...[...arr.shape].map(([key, v]) =>
          set(v.type, dest + '.' + v.field, `json_key(&t->json,${record},${ctx.source.literal(key, n)})`)
        )
      ].join('\n')
    : set(arr.item, dest, record)
  return `{
      int ${id}=${value.json};
      int size=t->json.values[${id}].size;
      if(t->json.values[${id}].type!=J_ARRAY)t->error=L"Expected a JSON array";
      else if(size>${arr.capacity})t->error=L"JSON list exceeds its capacity (${arr.capacity} items)";
      else {
        int ${record}=${id}+1;
        for(int ${index}=0;${index}<size && !t->error;${index}++){
          ${fill}
          ${record}=t->json.values[${record}].after;
        }
        if(!t->error){
          memcpy(${arr.code},${temp},size*sizeof(${arr.entry}));
          ${arr.length}=size;
        }
      }
    }`
}
