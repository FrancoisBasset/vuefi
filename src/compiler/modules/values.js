// Static values used by the compiler. Only typed scalar storage and calls
// to the renderer cross the ABI. User spelling is never a C identifier.
export const num = (code) => ({ type: 'number', code })
export const bool = (code) => ({ type: 'boolean', code })
export const str = (code) => ({ type: 'string', code })
export const missing = { type: 'undefined', code: '0', known: true, value: undefined }
export const primitive = (v) => ['number', 'string', 'boolean'].includes(v.type)
export const ctype = (v) => (v.type === 'string' ? 'Text' : v.type === 'number' ? 'double' : 'int')
export const record = (fields = new Map()) => ({ type: 'object', fields })
export const tuple = (items) => ({ type: 'tuple', items })
export const keyName = (p) => p?.name ?? p?.value
export function constant(value) {
  if (value === undefined) return missing
  if (value === null) return { type: 'null', code: '0', known: true, value }
  if (typeof value === 'number' && !Number.isFinite(value))
    throw new Error('Use finite numbers in native modules.')
  if (typeof value === 'string' && value.includes('\0'))
    throw new Error('NUL is unsupported inside module text.')
  const code =
    typeof value === 'number'
      ? Number.isSafeInteger(value)
        ? String(value) + '.0'
        : value.toExponential()
      : typeof value === 'string'
        ? 'L"' +
          value
            .split('')
            .map((c) => '\\x' + c.charCodeAt(0).toString(16))
            .join('') +
          '"'
        : Number(value).toString()
  return { type: typeof value, code, known: true, value }
}
export function numeric(v) {
  if (v.type === 'number' || v.type === 'boolean') return v.code
  if (v.type === 'coordinate') return v.code
  throw new Error('Expected a module number, got ' + v.type + '.')
}
export const int = (v) => 'mod_int(' + numeric(v) + ')'
export function text(v) {
  if (v.type === 'string') return v.code
  if (v.type === 'number') return 'decimal(' + int(v) + ')'
  if (v.type === 'boolean') return '(' + v.code + '?L"true":L"false")'
  throw new Error('Use scalar module values in text.')
}
export function condition(v) {
  if (v.type === 'method') throw new Error('Unsupported module property "' + v.name + '".')
  if (v.known) return +!!v.value + ''
  if (v.type === 'string') return '(*(' + v.code + ')!=0)'
  if (primitive(v)) return '((' + v.code + ')!=0)'
  if (v.type === 'void') throw new Error('This function has no return value.')
  return '1'
}
export function compare(a, b, op) {
  if (a.type === 'global' && b.type === 'global' && ['===', '!==', '==', '!='].includes(op))
    return constant(op.startsWith('!') ? a.name !== b.name : a.name === b.name)
  if (a.type !== b.type) {
    if (
      !['===', '!=='].includes(op) &&
      !['undefined', 'null'].includes(a.type) &&
      !['undefined', 'null'].includes(b.type)
    )
      throw new Error('Compare two module values of the same type.')
    const same = op.length === 2 && [a.type, b.type].every((t) => ['undefined', 'null'].includes(t))
    return constant(op.startsWith('!') ? !same : same)
  }
  if (a.known && b.known) {
    const x = a.value,
      y = b.value
    return constant(
      op === '<'
        ? x < y
        : op === '>'
          ? x > y
          : op === '<='
            ? x <= y
            : op === '>='
              ? x >= y
              : op.startsWith('!')
                ? x !== y
                : x === y
    )
  }
  const rel = op.slice(0, 2)
  if (a.type === 'string') return bool('(mod_compare(' + a.code + ',' + b.code + ')' + rel + '0)')
  return bool('(' + numeric(a) + rel + numeric(b) + ')')
}
export function binary(a, op, b) {
  if (['===', '!==', '==', '!=', '<', '>', '<=', '>='].includes(op)) return compare(a, b, op)
  if (op === '+' && (a.type === 'string' || b.type === 'string'))
    return str('concat(' + text(a) + ',' + text(b) + ')')
  const x = numeric(a),
    y = numeric(b)
  if (['+', '-', '*'].includes(op)) return num('((double)(' + x + ')' + op + '(' + y + '))')
  if (['%', '/', '**'].includes(op))
    return num('mod_' + (op === '%' ? 'rem' : op === '/' ? 'div' : 'pow') + '(' + x + ',' + y + ')')
  if (['&', '|', '^', '<<', '>>', '>>>'].includes(op)) {
    const left = 'mod_i32(' + x + ')',
      right = 'mod_i32(' + y + ')'
    if (op === '>>>') return num('((double)((u32)' + left + '>>(' + right + '&31)))')
    if (op === '<<') return num('((int)((u32)' + left + '<<(' + right + '&31)))')
    return num('(' + left + op + (op === '>>' ? '(' + right + '&31)' : right) + ')')
  }
  throw new Error('Unsupported module operator ' + op + '.')
}
export function math(name, args) {
  const values = args.map(numeric)
  const unary = new Map([
    ['sin', 'v_sin'],
    ['cos', 'v_cos'],
    ['tan', 'mod_tan'],
    ['abs', 'v_abs'],
    ['sqrt', 'v_sqrt'],
    ['sign', 'mod_sign'],
    ['floor', 'mod_floor'],
    ['ceil', 'mod_ceil'],
    ['round', 'mod_round'],
    ['trunc', 'mod_int']
  ])
  if (unary.has(name) && values.length === 1) return num(unary.get(name) + '(' + values[0] + ')')
  if ((name === 'max' || name === 'min') && values.length)
    return num(values.reduce((a, b) => 'mod_' + name + '(' + a + ',' + b + ')'))
  if (['atan2', 'hypot', 'pow'].includes(name) && values.length === 2)
    return num(
      (name === 'atan2' ? 'v_angle' : name === 'hypot' ? 'v_hypot' : 'mod_pow') + '(' + values.join(',') + ')'
    )
  throw new Error('Unsupported Math.' + name + ' call in a module.')
}
