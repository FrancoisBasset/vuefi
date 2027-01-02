import { threeCall, threeMember, threeWrite } from './three/binding.js'
import { libraryCall } from './libraries.js'
import { str, condition, text } from './values.js'

function classes(m, args) {
  let code = 'L""'
  function add(value, visible) {
    code = 'mod_class(' + code + ',(' + visible + '?' + value + ':L""))'
  }
  function visit(v) {
    if (v.items) for (const item of v.items) visit(item)
    else if (v.fields)
      for (const [key, value] of v.fields) add(m.ctx.source.literal(key, m.origin), condition(value))
    else if (v.type === 'number' || v.type === 'string') add(text(v), condition(v))
    else if (!['null', 'undefined', 'boolean'].includes(v.type))
      throw new Error('Pass class names, a list or a record to clsx.')
  }
  for (const arg of args) visit(arg)
  return str(code)
}
export function adapt(m, fn, args, n, construct) {
  const { library, key } = fn
  if (
    (library === 'clsx' && ['clsx', 'default'].includes(key)) ||
    (library === 'classnames' && key === 'default')
  )
    return classes(m, args)
  const result = threeCall(m, fn, args, n, construct) ?? libraryCall(m, fn, args)
  if (result) return result
  if (library)
    throw new Error(
      'Unsupported ' + library + ' export "' + key + '". See docs/modules.md for the native subset.'
    )
}
export function adaptMember(m, obj, name, n) {
  return threeMember(m, obj, name)
}
export function adaptWrite(m, obj, key, value, op) {
  return threeWrite(m, obj, key, value, op)
}
