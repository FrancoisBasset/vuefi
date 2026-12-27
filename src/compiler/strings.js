import { expr, scalar, property, named, expect, str, num, bool, truth } from './expressions.js'
export function stringify(ctx, n, value) {
  if (value.type === 'string') return value.code
  if (value.type === 'boolean') return `(${value.code}?L"true":L"false")`
  if (value.type === 'number') return `decimal(${value.code})`
  ctx.source.fail(n, 'Convert a string, integer or boolean.')
}
export function templateString(ctx, n) {
  const values = []
  for (const [i, q] of n.quasis.entries()) {
    if (q.value.cooked) values.push(ctx.source.literal(q.value.cooked, n))
    if (i < n.expressions.length) {
      const arg = n.expressions[i]
      values.push(stringify(ctx, arg, expr(ctx, arg)))
    }
  }
  return str(values.length ? values.reduce((a, b) => `concat(${a},${b})`) : 'L""')
}
export function builtin(ctx, n) {
  const { callee, arguments: args } = n
  if (callee.type === 'Identifier' && ['String', 'Number', 'Boolean'].includes(callee.name)) {
    if (args.length !== 1) ctx.source.fail(n, 'Use one value in a conversion.')
    const v = expr(ctx, args[0])
    if (!scalar(v)) ctx.source.fail(n, 'Use a string, integer or boolean.')
    if (named(callee, 'String')) return str(stringify(ctx, n, v))
    if (named(callee, 'Boolean')) return bool(`(!!(${truth(ctx, n, v)}))`)
    if (v.json) return num(`async_number(t,${v.json})`)
    return num(v.type === 'string' ? `read_integer(${v.code})` : v.code)
  }
  if (callee.type !== 'MemberExpression') return
  const method = property(callee)
  const integer = (i, base) => (args.length <= i ? base : expect(ctx, args[i], expr(ctx, args[i]), 'number'))
  if (named(callee.object, 'Math')) {
    if (method === 'abs' && args.length === 1) return num(`abs_number(${integer(0)})`)
    if (['min', 'max'].includes(method) && args.length >= 1 && args.length <= 32)
      return num(args.map((a, i) => integer(i)).reduce((a, b) => `${method}_i(${a},${b})`))
    ctx.source.fail(n, 'Use Math.abs(number), Math.min or Math.max with integers.')
  }
  if (named(callee.object, 'uefi')) return
  const obj = expr(ctx, callee.object),
    key = obj.code
  if (method === 'toString' && !args.length) return str(stringify(ctx, n, obj))
  if (obj.type === 'array' && ['number', 'string', 'boolean'].includes(obj.item)) {
    const kind =
      obj.item === 'number'
        ? 'LIST_INTEGERS'
        : obj.item === 'boolean'
          ? 'LIST_BOOLEANS'
          : obj.entry
            ? 'LIST_STRINGS'
            : 'LIST_LITERALS'
    const list = `${key},${kind},${obj.length}`
    const wrap = (v) => ({ ...v, storage: obj.storage })
    if (method === 'join' && args.length <= 1) {
      const delim = args.length ? expect(ctx, n, expr(ctx, args[0]), 'string') : 'L","'
      return wrap(str(`join_list(${list},${delim})`))
    }
    if (['includes', 'indexOf'].includes(method) && args.length === 1) {
      const q = expect(ctx, n, expr(ctx, args[0]), obj.item)
      const found = `find_in_list(${list},${obj.item === 'string' ? q + ',0' : '0,' + q})`
      return wrap(method === 'indexOf' ? num(found) : bool(`(${found}>=0)`))
    }
  }
  if (obj.type !== 'string') return
  if (!args.length) {
    if (method === 'trim') return str(`text_trim(${key})`)
    if (method === 'toLowerCase' || method === 'toUpperCase')
      return str(`text_case(${key},${Number(method === 'toUpperCase')})`)
  }
  if (['slice', 'substring'].includes(method) && args.length <= 2)
    return str(
      `text_range(${key},${integer(0, '0')},${integer(1, '2147483647')},${Number(method === 'substring')})`
    )
  if (
    ['includes', 'indexOf', 'startsWith', 'endsWith'].includes(method) &&
    args.length >= 1 &&
    args.length <= (method === 'endsWith' ? 1 : 2)
  ) {
    const needle = expect(ctx, n, expr(ctx, args[0]), 'string')
    const find = `text_search(${key},${needle},${integer(1, '0')},${method === 'startsWith' ? 1 : method === 'endsWith' ? 2 : 0})`
    return method === 'indexOf' ? num(find) : bool(`(${find}>=0)`)
  }
  ctx.source.fail(n, 'Unknown text operation or argument count. See docs/reactivity.md.')
}
