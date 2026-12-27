import { expr, expect, named, num, property, truth } from './expressions.js'
import { callback } from './script.js'
import { picture } from './images.js'
import { colorLiteral } from './colors.js'
import { alphabet } from './font.js'
import { defaultFont } from './styles.js'

export function fontForDrawing(build, size, bold = 0) {
  const key = size + '/' + bold
  if (!build.fonts.has(key)) build.fonts.set(key, new Set())
  for (const c of alphabet) build.fonts.get(key).add(c)
}
export function vectorBuffer(ctx, at, size, type) {
  const { build, source } = ctx
  build.vectorBytes += size
  if (build.vectorBytes > 32 * 1024 * 1024)
    source.fail(at, 'Drawing buffers exceed 32 MiB. Reduce the size or number of surfaces.')
  const id = build.id(type)
  build.globals.push(`static u8 ${id}[${size}];`)
  return id
}
export function allocateSurface(ctx, el, width, height, hits = false) {
  const { build, source } = ctx
  if (![width, height].every((x) => Number.isInteger(x) && x >= 1 && x <= 2048))
    source.fail(el, 'Use canvas dimensions between 1 and 2048 pixels.')
  if (ctx.loop) source.fail(el, 'Keep drawing surfaces outside v-for. Loop over shapes inside one surface.')
  build.features.add('VECTOR')
  const id = build.id('surface'),
    count = width * height
  build.vectorBytes += count * (hits ? 6 : 4) + 65536
  if (build.vectorBytes > 32 * 1024 * 1024)
    source.fail(el, 'Drawing buffers exceed 32 MiB. Reduce the size or number of surfaces.')
  build.globals.push(`static Surface ${id};static u8 ${id}_pixels[${4 * count}];`)
  if (hits) build.globals.push(`static u16 ${id}_hits[${count}];`)
  build.init.push(`v_init(&${id},${id}_pixels,${width},${height},${hits ? id + '_hits' : '0'});`)
  return { type: 'context', code: '(&' + id + ')', width, height, buffers: {} }
}
export function canvasContext(ctx, el) {
  if (ctx.surfaces.has(el)) return ctx.surfaces.get(el)
  const size = (name, base) => {
    const attr = el.props.find((p) => p.name === name || (p.name === 'bind' && p.arg?.content === name))
    if (!attr) return base
    if (!/^\d+$/.test(attr.value?.content))
      ctx.source.fail(attr, 'Give the canvas a static pixel resolution and resize with CSS.')
    return Number(attr.value.content)
  }
  const context = allocateSurface(ctx, el, size('width', 300), size('height', 150))
  ctx.surfaces.set(el, context)
  return context
}
export function canvasNode(ctx, el, a, node, draw) {
  const context = canvasContext(ctx, el)
  a.take('width')
  a.take('height')
  if (el.children.some((c) => ![2, 3].includes(c.type)))
    ctx.source.fail(el, 'Use a canvas ref or @draw and optional fallback text.')
  if (draw) {
    if (draw.modifiers.length || !draw.exp)
      ctx.source.fail(draw, 'Use @draw="paint" with a synchronous drawing function.')
    const code = callback(ctx, ctx.source.expr(draw.exp), [context])
    ctx.build.view.push(`if(action<0&&!${node}->hidden){v_reset(${context.code},1);${code}}`)
  }
  ctx.build.view.push(`${node}->image=&${context.code}->image;`)
}
// Keep integer application values unchanged. A drawing handler can name
// an intermediate containing a fraction, an angle or another real local.
function geometric(ctx, n) {
  switch (n.type) {
    case 'Identifier':
      return ctx.vars.get(n.name)?.type === 'coordinate'
    case 'NumericLiteral':
      return !Number.isInteger(n.value)
    case 'MemberExpression':
      return named(n.object, 'Math') && property(n) === 'PI'
    case 'UnaryExpression':
      return geometric(ctx, n.argument)
    case 'BinaryExpression':
      return ['*', '+', '-', '/'].includes(n.operator) && (geometric(ctx, n.left) || geometric(ctx, n.right))
    case 'ConditionalExpression':
      return geometric(ctx, n.consequent) || geometric(ctx, n.alternate)
    case 'CallExpression':
      return (
        named(n.callee.object, 'Math') &&
        ['sin', 'cos', 'tan', 'sqrt', 'atan2', 'hypot'].includes(property(n.callee))
      )
    default:
      return false
  }
}
export function localExpression(ctx, n) {
  if (
    geometric(ctx, n) &&
    [...ctx.vars.values()].some((v) => v.type === 'context' || v.type === 'coordinate')
  )
    return { type: 'coordinate', code: real(ctx, n) }
  return expr(ctx, n)
}
export function real(ctx, n) {
  if (n.type === 'Identifier' && ctx.vars.get(n.name)?.type === 'coordinate') return ctx.vars.get(n.name).code
  if (n.type === 'NumericLiteral') {
    if (!Number.isFinite(n.value) || n.value > 1000000)
      ctx.source.fail(n, 'Drawing literals are limited to one million.')
    return String(n.value)
  }
  if (n.type === 'MemberExpression' && named(n.object, 'Math') && property(n) === 'PI') return 'V_PI'
  if (n.type === 'UnaryExpression' && ['-', '+'].includes(n.operator))
    return `(${n.operator}(${real(ctx, n.argument)}))`
  if (n.type === 'BinaryExpression' && ['*', '+', '-', '/'].includes(n.operator)) {
    const a = real(ctx, n.left),
      b = real(ctx, n.right)
    return n.operator === '/' ? `v_ratio(${a},${b})` : `((double)(${a})${n.operator}(${b}))`
  }
  if (
    n.type === 'CallExpression' &&
    n.callee.type === 'MemberExpression' &&
    named(n.callee.object, 'Math') &&
    ['sin', 'cos', 'abs', 'tan', 'sqrt'].includes(property(n.callee)) &&
    n.arguments.length === 1
  )
    return `v_${property(n.callee)}(${real(ctx, n.arguments[0])})`
  if (
    n.type === 'CallExpression' &&
    named(n.callee.object, 'Math') &&
    ['atan2', 'hypot'].includes(property(n.callee)) &&
    n.arguments.length === 2
  )
    return `v_${property(n.callee) === 'atan2' ? 'angle' : 'hypot'}(${n.arguments.map((a) => real(ctx, a)).join(',')})`
  if (n.type === 'ConditionalExpression')
    return `(${truth(ctx, n.test)}?${real(ctx, n.consequent)}:${real(ctx, n.alternate)})`
  return expect(ctx, n, expr(ctx, n), 'number')
}
export function inkColor(ctx, n) {
  if (n.type === 'StringLiteral') return colorLiteral(n.value, (m) => ctx.source.fail(n, m))
  if (n.type === 'ConditionalExpression')
    return `(${truth(ctx, n.test)}?${inkColor(ctx, n.consequent)}:${inkColor(ctx, n.alternate)})`
  return `v_color(${expect(ctx, n, expr(ctx, n), 'string')})`
}
export function vectorReturn(ctx, call) {
  const { callee, arguments: args } = call
  if (callee.type !== 'MemberExpression') return
  const name = property(callee)
  if (
    ![
      'getContext',
      'measureText',
      'createLinearGradient',
      'createRadialGradient',
      'getImageData',
      'createImageData'
    ].includes(name)
  )
    return
  const object = expr(ctx, callee.object)
  const { build, source } = ctx
  if (name === 'getContext') {
    if (!object.context || args.length !== 1 || args[0].value !== '2d')
      source.fail(call, "Use a canvas ref and getContext('2d').")
    return object.context
  }
  if (object.type !== 'context') source.fail(call, 'Use a Canvas 2D context.')
  if (name === 'getImageData' || name === 'createImageData') {
    const read = name === 'getImageData'
    if (args.length !== (read ? 4 : 2))
      source.fail(call, 'Use getImageData(x,y,width,height) or createImageData(width,height).')
    const [width, height] = args.slice(-2).map((arg) => {
      const size = Number(expect(ctx, arg, expr(ctx, arg), 'number'))
      if (!Number.isInteger(size) || size < 1 || size > 2048)
        source.fail(
          arg,
          'An ImageData width or height needs a literal from 1 to 2048, or a canvas dimension.'
        )
      return size
    })
    const size = width * height * 4
    const id = vectorBuffer(ctx, call, size, 'bitmap')
    const xy = read ? args.slice(0, 2).map((arg) => expect(ctx, arg, expr(ctx, arg), 'number')) : []
    const load = read
      ? `v_capture(${object.code},${id},${xy.join(',')},${width},${height})`
      : `memset(${id},0,${size})`
    return { type: 'imagedata', width, height, size, code: `(${load},${id})`, handle: id, init: load + ';' }
  }
  if (name === 'measureText') {
    if (args.length !== 1) source.fail(call, 'Use measureText(text).width.')
    fontForDrawing(build, ...defaultFont.split('/').map(Number))
    const text = expect(ctx, args[0], expr(ctx, args[0]), 'string')
    return { type: 'props', fields: new Map([['width', num(`v_measure(${object.code},${text})`)]]) }
  }
  const radial = name === 'createRadialGradient'
  if (args.length !== (radial ? 6 : 4))
    source.fail(call, 'Use four linear or six radial gradient coordinates.')
  const coords = args.map((a) => real(ctx, a))
  if (
    radial &&
    [2, 5].some(
      (i) => args[i].type === 'UnaryExpression' && args[i].operator === '-' && args[i].argument.value > 0
    )
  )
    source.fail(call, 'Gradient radii must be nonnegative.')
  const id = build.id('gradient')
  build.globals.push(`static Ramp ${id};`)
  return {
    type: 'gradient',
    code: '(&' + id + ')',
    init: `v_${radial ? 'radial' : 'linear'}(&${id},${coords.join(',')});`
  }
}
export function vectorAssignment(ctx, object, n) {
  const name = property(n.left),
    value = n.right,
    s = object.code,
    b = s + '->brush.'
  const { source } = ctx
  if (n.operator !== '=') source.fail(n, 'Assign drawing properties with =.')
  if (['fillStyle', 'strokeStyle'].includes(name)) {
    const field = b + (name === 'fillStyle' ? 'fill' : 'stroke')
    if (value.type === 'Identifier' && ctx.vars.get(value.name)?.type === 'gradient')
      return `${field}=(Ink){.ramp=${ctx.vars.get(value.name).code}};`
    return `${field}=(Ink){.argb=${inkColor(ctx, value)}};`
  }
  if (name === 'lineCap') {
    const options = ['butt', 'round', 'square']
    const index = options.indexOf(value.value)
    if (index < 0) source.fail(value, 'Use butt, round or square end caps.')
    return b + 'cap=' + index + ';'
  }
  if (name === 'lineJoin') {
    const index = ['round', 'bevel', 'miter'].indexOf(value.value)
    if (index < 0) source.fail(value, 'Use round, bevel or miter line joins.')
    return `${b}join=${index};`
  }
  if (name === 'lineDashOffset') return `${b}offset=${real(ctx, value)};`
  if (name === 'miterLimit') return `v_miter(${s},${real(ctx, value)});`
  if (name === 'lineWidth') return `${b}line=v_bound(${real(ctx, value)},0,1024);`
  if (name === 'globalAlpha') return `${b}alpha=v_bound(${real(ctx, value)},0,1);`
  if (name === 'globalCompositeOperation') {
    const modes = ['source-over', 'destination-out', 'destination-over']
    const mode = modes.indexOf(value.value)
    if (mode < 0) source.fail(value, 'Use source-over, destination-out or destination-over.')
    return b + 'composite=' + mode + ';'
  }
  if (name === 'font') {
    const m = /^(?:(bold|normal|400|700)\s+)?(\d{1,2})px\s+(sans-serif|Inter|system-ui)$/i.exec(value.value)
    if (!m || Number(m[2]) < 10 || Number(m[2]) > 96)
      source.fail(value, "Use a literal font like 'bold 18px sans-serif' from 10px to 96px.")
    const size = Number(m[2]),
      bold = Number(['bold', '700'].includes(m[1]?.toLowerCase()))
    fontForDrawing(ctx.build, size, bold)
    return `v_font(${s},${size},${bold});`
  }
  if (name === 'textAlign' || name === 'textBaseline') {
    const align = name === 'textAlign'
    const values = align
      ? { left: 0, start: 0, center: 1, right: 2, end: 2 }
      : { alphabetic: 0, top: 1, middle: 2, bottom: 3 }
    if (value.type !== 'StringLiteral' || !Object.hasOwn(values, value.value))
      source.fail(n, 'Choose ' + Object.keys(values).join(', ') + '.')
    return b + (align ? 'align' : 'baseline') + '=' + values[value.value] + ';'
  }
  source.fail(n, 'Unsupported canvas property. See docs/graphics.md.')
}

const simple = new Map(
  Object.entries({
    moveTo: ['move', 2],
    lineTo: ['line', 2],
    arcTo: ['arc_to', 5],
    closePath: ['close', 0],
    bezierCurveTo: ['curve', 6],
    quadraticCurveTo: ['quad', 4],
    translate: ['translate', 2],
    scale: ['scale', 2],
    rotate: ['rotate', 1],
    save: ['save', 0],
    restore: ['restore', 0],
    stroke: ['stroke', 0],
    rect: ['rect', 4],
    fillRect: ['box', 4, 0],
    strokeRect: ['box', 4, 1],
    clearRect: ['box', 4, 2]
  })
)
export function dashCode(s, list) {
  const values = list.length ? `(double[]){${list.join(',')}}` : '0'
  return `v_dashes(${s},${values},${list.length});`
}
export function vectorAction(ctx, object, n) {
  const name = property(n.callee),
    args = n.arguments,
    s = object.code,
    { source, build } = ctx
  function count(...numbers) {
    if (!numbers.includes(args.length))
      source.fail(n, `Expected ${numbers.join(' or ')} arguments for ${name}.`)
  }
  const numbers = (list) => list.map((a) => real(ctx, a))
  if (object.type === 'gradient') {
    if (name !== 'addColorStop') source.fail(n, 'Use addColorStop(offset, color).')
    count(2)
    return `v_stop(${s},${real(ctx, args[0])},${inkColor(ctx, args[1])});`
  }
  if (name === 'roundRect') {
    count(4, 5)
    const coords = numbers(args.slice(0, 4))
    if (!args[4]) return `v_rect(${s},${coords.join(',')});`
    const list = args[4].type === 'ArrayExpression' ? args[4].elements : [args[4]]
    if (list.length < 1 || list.length > 4 || list.some((a) => !a || a.type === 'SpreadElement'))
      source.fail(n, 'Give roundRect one to four radii.')
    const radii = list.map((a) => {
      let x = a,
        y = a
      if (a.type === 'ObjectExpression') {
        const keys = a.properties.map((p) => p.type === 'ObjectProperty' && !p.computed && p.key.name)
        if (keys.length !== 2 || !keys.includes('x') || !keys.includes('y'))
          source.fail(a, 'Use a number or a pair like { x: 8, y: 4 } for each corner.')
        x = a.properties[keys.indexOf('x')].value
        y = a.properties[keys.indexOf('y')].value
      }
      return `{${real(ctx, x)},${real(ctx, y)}}`
    })
    const corners = [radii[0], radii[1] ?? radii[0], radii[2] ?? radii[0], radii[3] ?? radii[1] ?? radii[0]]
    return `v_rounded(${s},${coords.join(',')},(Vertex[]){${corners.join(',')}},0);`
  }
  if (name === 'setLineDash') {
    count(1)
    const list = args[0].elements
    if (!list || list.length > 16 || list.some((a) => !a || a.type === 'SpreadElement'))
      source.fail(n, 'Use setLineDash([dash, gap]) with up to 16 lengths, or [] for a solid line.')
    if (list.some((a) => a.type === 'UnaryExpression' && a.operator === '-' && a.argument.value > 0))
      source.fail(n, 'Dash lengths must be nonnegative.')
    return dashCode(s, numbers(list))
  }
  if (name === 'putImageData') {
    count(3, 7)
    const data = expr(ctx, args[0])
    if (data.type !== 'imagedata')
      source.fail(args[0], 'Use an ImageData from getImageData or createImageData.')
    const coords = args.slice(1).map((arg) => expect(ctx, arg, expr(ctx, arg), 'number'))
    if (coords.length === 2) coords.push(0, 0, data.width, data.height)
    return `v_put(${s},${data.code},${data.width},${data.height},${coords.join(',')});`
  }
  if (simple.has(name)) {
    const [fn, length, extra] = simple.get(name)
    count(length)
    const values = numbers(args)
    if (extra !== undefined) values.push(String(extra))
    return `v_${fn}(${[s, ...values].join(',')});`
  }
  if (name === 'reset' || name === 'beginPath' || name === 'resetTransform') {
    count(0)
    return name === 'reset'
      ? `v_reset(${s},1);`
      : s + '->' + (name === 'beginPath' ? 'path.count=0;' : 'brush.matrix=identity();')
  }
  if (name === 'transform' || name === 'setTransform') {
    count(6)
    const a = `(Affine){${numbers(args).join(',')}}`
    return name === 'transform' ? `v_transform(${s},${a});` : `${s}->brush.matrix=v_mul(identity(),${a});`
  }
  if (name === 'fill' || name === 'clip') {
    count(0, 1)
    if (args.length && !['nonzero', 'evenodd'].includes(args[0].value))
      source.fail(n, "Use 'nonzero' or 'evenodd'.")
    if (name === 'clip') {
      const bytes = object.width * object.height
      object.buffers.clips ??= vectorBuffer(ctx, n, bytes * 5, 'coverage')
      return `v_clip(${s},${Number(args[0]?.value === 'evenodd')},${object.buffers.clips},4);`
    }
    return `v_fill(${s},${Number(args[0]?.value === 'evenodd')},0);`
  }
  if (name === 'arc' || name === 'ellipse') {
    const length = name === 'arc' ? 5 : 7
    count(length, length + 1)
    const ccw = args[length] ? truth(ctx, args[length]) : '0'
    return `v_${name}(${s},${numbers(args.slice(0, length)).join(',')},${ccw});`
  }
  if (name === 'fillText' || name === 'strokeText') {
    count(3)
    const text = expect(ctx, args[0], expr(ctx, args[0]), 'string')
    fontForDrawing(build, ...defaultFont.split('/').map(Number))
    return `v_text(${s},${text},${numbers(args.slice(1)).join(',')},${Number(name === 'strokeText')});`
  }
  if (name === 'drawImage') {
    count(3, 5, 9)
    let image
    if (args[0].type === 'StringLiteral')
      image = '(&' + picture(ctx, { loc: args[0].loc, value: { content: args[0].value } }) + ')'
    else {
      const arg = expr(ctx, args[0])
      if (arg.tag === 'img') image = `picture_source(${arg.code})`
      else if (arg.tag === 'video') image = `video_snapshot(&${arg.code})`
      else if (arg.context && arg.context.code !== s) image = `(&${arg.context.code}->image)`
      else source.fail(args[0], 'Use a local image path, an image or video ref or a separate canvas ref.')
    }
    const size = ['source_image->width', 'source_image->height']
    const params = numbers(args.slice(1))
    if (params.length === 2) params.push(...size)
    if (params.length === 4) params.unshift('0', '0', ...size)
    return `{const Image *source_image=${image};v_bitmap(${s},source_image,0,${params.join(',')},0);}`
  }
  source.fail(n, 'Unsupported canvas method. See docs/graphics.md.')
}
