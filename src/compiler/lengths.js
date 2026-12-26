// Simplify CSS arithmetic into a constant pixel part and one coefficient
// per relative unit. Only numbers enter the generated program. Parent
// percentages wait for layout, while font and viewport terms resolve once
// the final CSS rule is known.
const units = ['px', 'em', 'vw', 'vh', '%']
const scales = [100000, 100000, 1000, 1000, 100]
const limits = [8192, 256, 500, 500, 500]
const scalar = (n) => typeof n === 'number'
const scale = (a, k) => (scalar(a) ? a * k : a.map((n) => n * k))
function checked(a, fail) {
  const values = scalar(a) ? [a] : a
  if (values.some((n) => !Number.isFinite(n) || Math.abs(n) > 1000000))
    fail('calc() has an out-of-range intermediate value.')
  return a
}
export function dimensionExpression(raw, fail) {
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
      left = scalar(left) ? left + right : left.map((v, i) => v + right[i])
      checked(left, fail)
    }
    return left
  }
  const value = atom()
  if (symbol() !== undefined || scalar(value))
    fail('Use one complete length expression such as calc((100% - 24px) / 2).')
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
