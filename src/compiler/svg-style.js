import { colorLiteral } from './colors.js'
import { inkColor, real, dashCode } from './canvas.js'
import { numericList } from './svgpath.js'
import { attributes } from './attributes.js'
import { boundTransform, boundDashes } from './svg-bindings.js'

export function literalNumber(ctx, at, value, percent) {
  if (typeof value === 'number') return value
  const m = /^([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)(px|%)?$/.exec(value?.trim())
  if (!m || Math.abs(Number(m[1])) > 1000000 || (m[2] === '%' && percent === undefined))
    ctx.source.fail(at, 'Use an SVG coordinate or supported percentage.')
  return Number(m[1]) * (m[2] === '%' ? percent / 100 : 1)
}
export function geometry(ctx, props, name, fallback, percent) {
  const p = props.take(name)
  if (!p) {
    if (fallback === undefined) ctx.source.fail(ctx.source.template, 'Provide SVG ' + name + '.')
    return String(fallback)
  }
  if (p.type === 7) return real(ctx, ctx.source.expr(p.exp))
  return String(literalNumber(ctx, p, p.value?.content, percent))
}
export function transform(ctx, el, value, s) {
  if (!value) return
  let text = value.trim()
  const push = (code) => ctx.build.view.push(code)
  while (text) {
    const m = /^(matrix|translate|scale|rotate|skewX|skewY)\s*\(([^()]*)\)\s*,?\s*/.exec(text)
    const fail = () =>
      ctx.source.fail(
        el,
        'Invalid transform. Use translate, scale, rotate, skewX, skewY or matrix with numbers.'
      )
    if (!m) fail()
    const [, op, raw] = m
    const a = numericList(raw, fail),
      [x, y, z] = a
    if (op === 'matrix' && a.length === 6) push(`v_transform(${s},(Affine){${a.join(',')}});`)
    else if (op === 'translate' && [1, 2].includes(a.length)) push(`v_translate(${s},${x},${y ?? 0});`)
    else if (op === 'scale' && [1, 2].includes(a.length)) push(`v_scale(${s},${x},${y ?? x});`)
    else if (op === 'rotate' && [1, 3].includes(a.length)) {
      if (a.length === 3) push(`v_translate(${s},${y},${z});`)
      push(`v_rotate(${s},${(x * Math.PI) / 180});`)
      if (a.length === 3) push(`v_translate(${s},${-y},${-z});`)
    } else if (op.startsWith('skew') && a.length === 1) {
      const k = Math.tan((x * Math.PI) / 180)
      if (Math.abs(k) > 65536) fail()
      push(`v_transform(${s},(Affine){1,${op === 'skewY' ? k : 0},${op === 'skewX' ? k : 0},1,0,0});`)
    } else fail()
    text = text.slice(m[0].length)
  }
}
function gradient(ctx, def, scene) {
  const { build, source } = ctx,
    s = scene.s
  const p = attributes(ctx, def),
    id = build.id('ramp')
  p.take('id')
  const units = p.literal('gradientUnits', 'objectBoundingBox'),
    box = units === 'objectBoundingBox'
  if (!box && units !== 'userSpaceOnUse') source.fail(def, 'Invalid SVG gradient units.')
  const radial = def.tag === 'radialGradient'
  const coord = (name, base, range) => geometry(ctx, p, name, base, box ? 1 : range)
  const w = scene.box[2],
    h = scene.box[3]
  let coords
  if (radial) {
    const base = box ? 1 : Math.hypot(w, h) / Math.SQRT2
    const x = coord('cx', box ? 0.5 : w / 2, w),
      y = coord('cy', box ? 0.5 : h / 2, h),
      r = coord('r', base / 2, base)
    coords = [coord('fx', x, w), coord('fy', y, h), coord('fr', 0, base), x, y, r]
  } else coords = [coord('x1', 0, w), coord('y1', 0, h), coord('x2', box ? 1 : w, w), coord('y2', 0, h)]
  const modifier = p.take('gradientTransform')
  const spread = p.literal('spreadMethod', 'pad')
  const repeat = ['pad', 'repeat', 'reflect'].indexOf(spread)
  if (repeat < 0) source.fail(def, 'Use pad, repeat or reflect for spreadMethod.')
  p.finish()
  const stops = def.children.filter((c) => c.type === 1)
  if (!stops.length || stops.length > 16 || stops.some((c) => c.tag !== 'stop'))
    source.fail(def, 'Use one to sixteen color stops.')
  build.view.push(`{static Ramp ${id};v_${radial ? 'radial' : 'linear'}(&${id},${coords.join(',')});
    Affine base = ${s}->brush.matrix;
    ${s}->brush.matrix=${box ? 'v_object_box(' + s + ')' : 'base'};`)
  if (modifier?.type === 7) boundTransform(ctx, modifier, s)
  else if (modifier) transform(ctx, def, modifier.value?.content, s)
  build.view.push(`${id}.fixed=1;${id}.spread=${repeat};
    ${id}.singular=!v_invert(${s}->brush.matrix,&${id}.pixels);${s}->brush.matrix=base;`)
  for (const stop of stops) {
    const a = attributes(ctx, stop)
    const at = geometry(ctx, a, 'offset', 0, 1)
    const color = a.take('stop-color')
    const value = color ? svgColor(ctx, color, scene) : '0xff000000u'
    if (typeof value !== 'string') source.fail(stop, 'Give stops an ordinary color.')
    const alpha = geometry(ctx, a, 'stop-opacity', 1, 1)
    a.finish()
    build.view.push(`v_stop(&${id},${at},v_alpha(${value},${alpha}));`)
  }
  build.view.push(`${s}->brush.${scene.field}=(Ink){.ramp=&${id}};}`)
}
function svgColor(ctx, p, scene) {
  if (p.type === 7) return inkColor(ctx, ctx.source.expr(p.exp))
  const raw = p.value?.content
  if (!raw) ctx.source.fail(p, 'Missing SVG color.')
  if (raw === 'currentColor') return `(0xff000000u|${scene.node}->s.color)`
  if (raw === 'none') return null
  const match = /^url\(#([-\w.]+)\)$/.exec(raw)
  if (match) {
    const def = scene.defs.get(match[1])
    if (!def || !['linearGradient', 'radialGradient'].includes(def.tag))
      ctx.source.fail(p, 'Unknown SVG gradient.')
    return def
  }
  return colorLiteral(raw, (m) => ctx.source.fail(p, m))
}
export function presentation(ctx, el, p, scene, parent) {
  const state = { ...parent }
  for (const field of ['fill', 'stroke']) {
    const color = p.take(field)
    if (color) state[field] = svgColor(ctx, color, scene)
    state[field + 'Opacity'] = geometry(ctx, p, field + '-opacity', state[field + 'Opacity'] || '1', 1)
  }
  const opacity = geometry(ctx, p, 'opacity', 1, 1)
  if (opacity !== '1') ctx.build.view.push(`${scene.s}->brush.alpha*=v_bound(${opacity},0,1);`)
  state.width = geometry(ctx, p, 'stroke-width', state.width || '1')
  state.rule = p.literal('fill-rule', state.rule || 'nonzero')
  if (scene.maskMode === 3) state.rule = p.literal('clip-rule', state.rule)
  if (!['evenodd', 'nonzero'].includes(state.rule)) ctx.source.fail(el, 'Use evenodd or nonzero.')
  const cap = p.literal('stroke-linecap')
  if (cap !== undefined) {
    const index = ['butt', 'round', 'square'].indexOf(cap)
    if (index < 0) ctx.source.fail(el, 'Use butt, round or square end caps.')
    ctx.build.view.push(scene.s + '->brush.cap=' + index + ';')
  }
  const join = p.literal('stroke-linejoin')
  if (join !== undefined) {
    const index = ['round', 'bevel', 'miter'].indexOf(join)
    if (index < 0) ctx.source.fail(el, 'Use round, bevel or miter joins.')
    ctx.build.view.push(`${scene.s}->brush.join=${index};`)
  }
  if (p.find('stroke-miterlimit') || el.tag === 'svg') {
    const value = geometry(ctx, p, 'stroke-miterlimit', 4)
    ctx.build.view.push(`v_miter(${scene.s},${value});`)
  }
  const dashes = p.take('stroke-dasharray')
  if (dashes?.type === 7) boundDashes(ctx, dashes, scene.s)
  else if (dashes) {
    const raw = dashes.value?.content?.trim()
    const fail = () => ctx.source.fail(dashes, 'Use none or 1 to 16 nonnegative SVG dash lengths.')
    if (!raw) fail()
    const list = raw === 'none' ? [] : numericList(raw, fail)
    if (list.length > 16 || list.some((k) => k < 0)) fail()
    ctx.build.view.push(dashCode(scene.s, list))
  }
  if (p.find('stroke-dashoffset'))
    ctx.build.view.push(`${scene.s}->brush.offset=${geometry(ctx, p, 'stroke-dashoffset', 0)};`)
  state.length = 0
  if (
    ['path', 'circle', 'line', 'ellipse', 'rect', 'polygon', 'polyline'].includes(el.tag) &&
    p.find('pathLength')
  ) {
    state.length = geometry(ctx, p, 'pathLength')
    if (Number(state.length) <= 0) ctx.source.fail(el, 'Use a positive pathLength.')
  }
  state.size = literalNumber(ctx, el, p.literal('font-size', state.size || 16))
  const weight = p.literal('font-weight', state.weight || 'normal')
  if (
    !Number.isInteger(state.size) ||
    state.size < 10 ||
    state.size > 96 ||
    !['bold', 'normal', '400', '700'].includes(weight)
  )
    ctx.source.fail(el, 'Use a font size from 10 to 96 and normal or bold.')
  state.weight = weight
  state.anchor = p.literal('text-anchor', state.anchor || 'start')
  if (!['start', 'middle', 'end'].includes(state.anchor))
    ctx.source.fail(el, 'Use text-anchor start, middle or end.')
  const family = p.literal('font-family')
  if (family && !['sans-serif', 'Inter', 'system-ui'].includes(family))
    ctx.source.fail(el, 'Use the bundled Inter font.')
  const matrix = p.find('transform')
  if (matrix?.type === 7) boundTransform(ctx, p.take('transform'), scene.s)
  else transform(ctx, el, p.literal('transform'), scene.s)
  return state
}
export function paintPath(ctx, state, scene, text) {
  if (scene.maskMode === 3) state = { ...state, fill: '0xffffffffu', stroke: null }
  const { s } = scene,
    push = (code) => ctx.build.view.push(code)
  for (const field of ['fill', 'stroke']) {
    const color = state[field]
    if (!color) continue
    if (typeof color === 'object') {
      if (text) ctx.source.fail(color, 'Use solid colors for SVG text.')
      gradient(ctx, color, { ...scene, field })
    } else push(`${s}->brush.${field}=(Ink){.argb=${color}};`)
    const stroke = field === 'stroke'
    push(`{double alpha=${s}->brush.alpha;${s}->brush.alpha*=v_bound(${state[field + 'Opacity']},0,1);`)
    if (stroke) push(`${s}->brush.line=v_bound(${state.width},0,1024);`)
    if (text) push(`v_text(${s},pool+text_start,${text.x},${text.y},${Number(stroke)});`)
    else
      push(
        stroke
          ? `v_stroke_path(${s},${state.length || 0});`
          : `v_fill(${s},${Number(state.rule === 'evenodd')},0);`
      )
    push(`${s}->brush.alpha=alpha;}`)
  }
}
