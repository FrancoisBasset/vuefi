// Bind numeric holes, never arbitrary markup. The command sequence, command
// arity and nesting remain verifiable before a single C expression is emitted.
import { real, dashCode } from './canvas.js'
import { truth } from './expressions.js'

function pattern(ctx, node, emit) {
  const values = []
  const fail = (message) => ctx.source.fail(node, message)
  function hole(n) {
    if (values.length >= 512) fail('Use up to 512 reactive coordinates per SVG binding.')
    values.push(real(ctx, n))
    return '@' + (values.length - 1) + ':'
  }
  function text(value) {
    if (value.includes('@')) fail('Invalid character in SVG geometry.')
    return value
  }
  function parts(n) {
    if (n.type === 'StringLiteral') return text(n.value)
    if (n.type === 'TemplateLiteral') {
      let value = text(n.quasis[0].value.cooked)
      n.expressions.forEach((v, i) => {
        value += hole(v) + text(n.quasis[i + 1].value.cooked)
      })
      return value
    }
    if (n.type === 'BinaryExpression' && n.operator === '+' && containsText(n))
      return parts(n.left) + parts(n.right)
    return hole(n)
  }
  function containsText(n) {
    return (
      n.type === 'StringLiteral' ||
      n.type === 'TemplateLiteral' ||
      (n.type === 'BinaryExpression' && n.operator === '+' && (containsText(n.left) || containsText(n.right)))
    )
  }
  if (node.type === 'ConditionalExpression') {
    ctx.build.view.push(`if(${truth(ctx, node.test)}){`)
    pattern(ctx, node.consequent, emit)
    ctx.build.view.push('}else{')
    pattern(ctx, node.alternate, emit)
    ctx.build.view.push('}')
  } else emit(parts(node).trim(), values, fail)
}

const param = /^[+-]?(?:@\d+:|(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)/
function tokens(raw, values, fail, path = false) {
  const result = []
  let rest = raw.trim(),
    arc = -1
  while (rest) {
    if (result.length >= 4096) fail('Too many SVG coordinates.')
    const command = path && /^[a-zA-Z]/.exec(rest)
    const flag = arc === 3 || arc === 4
    const token = command || (flag ? /^(?:@\d+:|[01])/ : param).exec(rest)
    if (!token && flag) fail('Use 0 or 1 for the large-arc and sweep flags.')
    if (!token) fail('Bind coordinates as numbers in an SVG template string.')
    const value = token[0]
    if (command) result.push({ command: value })
    else if (value.includes('@')) {
      const index = Number(value.slice(value.indexOf('@') + 1, -1))
      result.push({ code: `(${value.startsWith('-') ? '-' : ''}(double)(${values[index]}))` })
    } else {
      const n = Number(value)
      if (!Number.isFinite(n) || Math.abs(n) > 1000000) fail('Invalid SVG coordinate.')
      result.push({ code: String(n) })
    }
    rest = rest.slice(value.length)
    if (command) arc = /[Aa]/.test(value) ? 0 : -1
    else if (arc >= 0) arc = (arc + 1) % 7
    if (!command && !flag && /^[0-9.@]/.test(rest)) fail('Separate SVG coordinates with a space or comma.')
    rest = rest.replace(/^[,\s]+/, '')
  }
  return result
}

export function boundDashes(ctx, attr, s) {
  const input = ctx.source.expr(attr.exp)
  if (input.type === 'ArrayExpression') {
    const a = input.elements
    if (a.length > 16 || a.some((n) => !n || n.type === 'SpreadElement'))
      ctx.source.fail(attr, 'Provide an array of up to 16 dash lengths.')
    ctx.build.view.push(
      dashCode(
        s,
        a.map((n) => real(ctx, n))
      )
    )
    return
  }
  pattern(ctx, input, (raw, values, fail) => {
    const a = raw === 'none' ? [] : tokens(raw, values, fail)
    if (a.length > 16) fail('Use up to 16 dash lengths.')
    ctx.build.view.push(
      dashCode(
        s,
        a.map((n) => n.code)
      )
    )
  })
}
export function boundTransform(ctx, attr, s) {
  pattern(ctx, ctx.source.expr(attr.exp), (raw, values, fail) => {
    let rest = raw
    const push = (code) => ctx.build.view.push(code)
    while (rest) {
      const m = /^(translate|scale|rotate|skewX|skewY|matrix)\s*\(([^()]*)\)\s*,?\s*/.exec(rest)
      if (!m) fail('Bind translate, scale, rotate, skewX, skewY or matrix with numeric coordinates.')
      const op = m[1],
        a = tokens(m[2], values, fail).map((t) => t.code)
      const [x, y, z] = a
      if (op === 'matrix' && a.length === 6) push(`v_transform(${s},(Affine){${a.join(',')}});`)
      else if (op === 'translate' && [1, 2].includes(a.length)) push(`v_translate(${s},${x},${y ?? 0});`)
      else if (op === 'scale' && [1, 2].includes(a.length)) push(`v_scale(${s},${x},${y ?? x});`)
      else if (op.startsWith('skew') && a.length === 1) push(`v_skew(${s},${x},${Number(op === 'skewY')});`)
      else if (op === 'rotate' && [1, 3].includes(a.length)) {
        if (a.length === 3) push(`v_translate(${s},${y},${z});`)
        push(`v_rotate(${s},(${x})*(V_PI/180));`)
        if (a.length === 3) push(`v_translate(${s},-(${y}),-(${z}));`)
      } else fail('Invalid bound SVG transform arguments.')
      rest = rest.slice(m[0].length)
    }
  })
}

export function boundContour(ctx, el, binding, s) {
  pattern(ctx, ctx.source.expr(binding.exp), (raw, values, fail) => {
    const push = (code) => ctx.build.view.push(code)
    if (el.tag !== 'path') {
      const points = tokens(raw, values, fail)
      if (points.length % 2 || points.length < (el.tag === 'polygon' ? 6 : 4) || points.length > 4094)
        fail('Bind SVG points as a list of x,y pairs.')
      for (let j = 0; j < points.length; j += 2)
        push(`v_${j ? 'line' : 'move'}(${s},${points[j].code},${points[j + 1].code});`)
      if (el.tag === 'polygon') push(`v_close(${s});`)
      return
    }
    const args = tokens(raw, values, fail, true)
    if (!['m', 'M'].includes(args[0]?.command)) fail('Begin a bound SVG path with M.')
    push('{double x=0,y=0,ox=0,oy=0,cx=0,cy=0;')
    const arcs = []
    let i = 0,
      prev = '',
      op = '',
      count = 0
    while (i < args.length) {
      if (args[i].command) op = args[i++].command
      const tag = op.toUpperCase(),
        relative = op !== tag
      const size = { M: 2, L: 2, V: 1, H: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 }[tag]
      if (size === undefined) fail('Use M L H V C S Q T A Z for reactive paths.')
      const part = args.slice(i, i + size)
      if (part.length !== size || part.some((k) => k.command))
        fail('Missing numeric coordinate in reactive SVG path.')
      const coords = part.map(({ code }, j) => {
        if (!relative || (tag === 'A' && j < 5)) return code
        const axis = tag === 'V' || (tag === 'A' ? j === 6 : j % 2) ? 'y' : 'x'
        return `(${axis}+(${code}))`
      })
      const a = coords.at(-2),
        b = coords.at(-1)
      if (tag === 'Z') {
        push(`v_close(${s});x=ox;y=oy;`)
        op = ''
      } else if (tag === 'H') push(`x=${b};v_line(${s},x,y);`)
      else if (tag === 'V') push(`y=${b};v_line(${s},x,y);`)
      else if (tag === 'M' || tag === 'L') {
        push(`x=${a};y=${b};v_${tag === 'M' ? 'move' : 'line'}(${s},x,y);`)
        if (tag === 'M') {
          push('ox=x;oy=y;')
          op = relative ? 'l' : 'L'
        }
      } else if (tag === 'A') {
        arcs.push({ index: ctx.build.view.length, coords })
        push('')
        push(`x=${a};y=${b};`)
      } else {
        const cubic = ['C', 'S'].includes(tag)
        const smooth = ['T', 'S'].includes(tag)
        const reflect = (cubic ? ['C', 'S'] : ['Q', 'T']).includes(prev)
        const controls = coords.slice(0, -2)
        if (smooth) controls.unshift(...(reflect ? ['2*x-cx', '2*y-cy'] : ['x', 'y']))
        push(`v_${cubic ? 'curve' : 'quad'}(${s},${controls.join(',')},${a},${b});`)
        push(`cx=${controls.at(-2)};cy=${controls.at(-1)};x=${a};y=${b};`)
      }
      count += ['Q', 'T'].includes(tag) ? 16 : ['C', 'S'].includes(tag) ? 24 : tag === 'A' ? 0 : 1
      if (count + arcs.length * 2 > 2048) fail('Use up to 2048 points in one reactive path.')
      prev = tag
      i += size
    }
    // Reserve room for the rest of the path even if a bound radius grows.
    if (arcs.length) {
      const budget = Math.min(256, Math.floor((2048 - count) / arcs.length))
      for (const { index, coords } of arcs)
        ctx.build.view[index] = `v_endpoint_arc(${s},x,y,${coords.join(',')},${budget});`
    }
    push('}')
  })
}
