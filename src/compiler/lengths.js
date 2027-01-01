// Simplify CSS arithmetic into a constant pixel part and one coefficient
// per relative unit. Only numbers enter the generated program. Parent
// percentages wait for layout, while font and viewport terms resolve once
// the final CSS rule is known.
const units = ['px', 'em', 'vw', 'vh', '%']
const scales = [100000, 100000, 1000, 1000, 100]
const limits = [8192, 256, 500, 500, 500]
const scalar = (n) => typeof n === 'number'
// Keep only the comparisons that actually depend on the layout. A negative
// coefficient reverses an inequality, even inside a nested clamp().
function scale(a, k) {
  if (scalar(a)) return a * k
  if (Array.isArray(a)) return a.map((n) => n * k)
  const op = k < 0 && a.op !== 'sum' ? (a.op === 'min' ? 'max' : 'min') : a.op
  return { op, args: a.args.map((b) => scale(b, k)) }
}
function comparison(op, args, fail) {
  if (args.some(scalar) && !args.every(scalar)) fail('Compare lengths to lengths, or numbers to numbers.')
  if (args.every(scalar)) return Math[op](...args)
  if (args.length === 1) return args[0]
  return { op, args }
}
function checked(a, fail) {
  if (!scalar(a) && !Array.isArray(a)) {
    for (const b of a.args) checked(b, fail)
    return a
  }
  const values = scalar(a) ? [a] : a
  if (values.some((n) => !Number.isFinite(n) || Math.abs(n) > 1000000))
    fail('calc() has an out-of-range intermediate value.')
  return a
}
export function dimensionExpression(raw, fail, allowScalar = false) {
  let offset = 0,
    depth = 0,
    count = 0
  function symbol() {
    while (/\s/.test(raw[offset] || '')) offset++
    return raw[offset]
  }
  function atom() {
    if (++count > 64) fail('Use at most 64 values and groups in calc().')
    const ch = symbol()
    if (ch === '-' || ch === '+') {
      offset++
      return scale(atom(), ch === '-' ? -1 : 1)
    }
    const fn = /^(min|max|clamp)\(/.exec(raw.slice(offset))
    if (fn) {
      if (++depth > 12) fail('Use at most 12 levels of parentheses in calc().')
      const op = fn[1],
        args = []
      offset += fn[0].length
      for (;;) {
        if (symbol() === ')') fail('Expected another argument in ' + op + '().')
        if (op === 'clamp' && raw.startsWith('none', offset) && args.length !== 1) {
          args.push(null)
          offset += 4
        } else args.push(sum())
        const end = symbol()
        if (end !== ',' && end !== ')') fail('Separate ' + op + '() arguments with commas.')
        offset++
        if (end === ')') break
      }
      depth--
      if (op !== 'clamp') return comparison(op, args, fail)
      if (args.length !== 3) fail('Use clamp(minimum, preferred, maximum).')
      const [lo, preferred, hi] = args
      const capped = hi === null ? preferred : comparison('min', [preferred, hi], fail)
      return lo === null ? capped : comparison('max', [lo, capped], fail)
    }
    const group = raw.startsWith('calc(', offset)
    if (ch === '(' || group) {
      if (++depth > 12) fail('Use at most 12 levels of parentheses in calc().')
      offset += group ? 5 : 1
      const value = sum()
      if (symbol() !== ')') fail('Expected a closing parenthesis in calc().')
      offset++
      depth--
      return value
    }
    const token = /^((?:\d+(?:\.\d+)?|\.\d+))(px|em|rem|vw|vh|%)?/.exec(raw.slice(offset))
    if (!token) fail('Expected a number or a length in calc().')
    offset += token[0].length
    const unit = token[2],
      amount = checked(Number(token[1]), fail)
    if (!unit) return amount
    const value = units.map(() => 0)
    if (unit === 'rem') value[0] = 16 * amount
    else value[units.indexOf(unit)] = amount
    return checked(value, fail)
  }
  function product() {
    let left = atom()
    while (['*', '/'].includes(symbol())) {
      const op = raw[offset++],
        right = atom()
      if (op === '/') {
        if (!scalar(right) || right === 0) fail('Divide by a nonzero unitless number in calc().')
        left = scale(left, 1 / right)
      } else if (scalar(left)) left = scale(right, left)
      else if (scalar(right)) left = scale(left, right)
      else fail('Multiply a length by a unitless number in calc().')
      checked(left, fail)
    }
    return left
  }
  function sum() {
    let left = product()
    while (['+', '-'].includes(symbol())) {
      const op = raw[offset++],
        right = scale(product(), op === '-' ? -1 : 1)
      if (scalar(left) !== scalar(right)) fail('Add lengths to lengths, or numbers to numbers in calc().')
      if (scalar(left)) left += right
      else if (Array.isArray(left) && Array.isArray(right)) left = left.map((v, i) => v + right[i])
      else left = { op: 'sum', args: [left, right] }
      checked(left, fail)
    }
    return left
  }
  const value = atom()
  if (allowScalar && symbol() === undefined && scalar(value)) return value
  if (symbol() !== undefined || scalar(value))
    fail('Use one complete length expression such as calc((100% - 24px) / 2).')
  return normalized(value, fail)
}
function normalized(value, fail) {
  if (!Array.isArray(value))
    return { type: 'comparison', op: value.op, args: value.args.map((a) => normalized(a, fail)) }
  const [px, em, vw, vh, percent] = value.map((n, i) => {
    if (Math.abs(n) > limits[i]) fail(`Keep the ${units[i]} term in calc() within ±${limits[i]}${units[i]}.`)
    return Math.round(n * scales[i])
  })
  return { type: 'calc', px, em, vw, vh, percent }
}

export function lengthCode(node, value) {
  const { px, em, vw, vh, percent } = value
  return `style_sum(${percent},${px}LL+${em}LL*${node}->s.size+${vw}LL*sys.width+${vh}LL*sys.height)`
}

// Resolve the comparison in one native function when the final containing
// block is known. No CSS string, expression tree or evaluator is shipped.
function formula(value) {
  if (value.type === 'calc') {
    const { px, em, vw, vh, percent } = value
    return `(${px}LL+${em}LL*em+${vw}LL*sys.width+${vh}LL*sys.height+${percent * 10}LL*parent)`
  }
  const op = value.op
  return value.args.map(formula).reduce((a, b) => (op === 'sum' ? `(${a}+${b})` : `css_${op}(${a},${b})`))
}
function relative(value) {
  return value.type === 'calc' ? value.percent !== 0 : value.args.some(relative)
}
export function geometryCode(ctx, el, node, value) {
  const { build, source } = ctx
  const body = formula(value)
  if (!build.geometry.has(body)) {
    if (build.geometry.size >= 2048) source.fail(el, 'Use at most 2048 distinct CSS length formulas.')
    build.geometry.set(body, build.geometry.size)
  }
  build.features.add('GEOMETRY')
  const offset = `-${build.geometry.get(body) * 128}-${node}->s.size`
  if (value.fit) {
    build.features.add('FIT_LENGTH')
    build.features.add('INTRINSIC')
    return `(${relative(value) ? 'CSS_FIT_RELATIVE' : 'CSS_FIT'}${offset})`
  }
  const code = `(CSS_FORMULA${offset})`
  if (relative(value)) {
    if (value.space) build.features.add('SPACING')
    return code
  }
  const result = `css_pixels(${code},0)`
  if (value.space) return `clamp(${result},${value.signed ? -4096 : 0},4096)`
  if (value.inset) return `clamp(${result},-8192,8192)`
  return `style_length(${result})`
}
export function geometryProgram(build) {
  if (!build.features.has('GEOMETRY')) return []
  return [
    '#include "geometry.h"',
    'static long long css_formula(int id,int em,int parent){ switch(id){',
    ...Array.from(build.geometry, ([body, id]) => `case ${id}:return ${body};`),
    'default:return 0;}}'
  ]
}
