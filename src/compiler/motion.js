// Static CSS motion programs. Values are lowered into the same integer
// fields as ordinary styles. No runtime property lookup or CSS grammar.
const transforms = ['tx', 'ty', 'tx_percent', 'ty_percent', 'rotation', 'sx', 'sy']
const filters = ['brightness', 'contrast', 'gray', 'invert', 'saturate', 'sepia', 'filter_blur']
const groups = new Map(
  Object.entries({
    opacity: ['opacity'],
    'background-color': ['bg', 'bg_alpha'],
    color: ['color', 'color_alpha'],
    'border-color': ['stroke', 'stroke_alpha'],
    'border-radius': ['radius'],
    width: ['width'],
    height: ['height'],
    left: ['left'],
    top: ['top'],
    right: ['right'],
    bottom: ['bottom'],
    transform: transforms,
    filter: filters,
    'border-width': ['border'],
    'letter-spacing': ['spacing']
  })
)
export const motionKeys = [...groups.values()].flat()
groups.set('all', motionKeys)
groups.set('background', groups.get('background-color'))
const mask = (keys) => keys.reduce((bits, key) => bits | (1 << motionKeys.indexOf(key)), 0)
const easing = ['linear', 'ease', 'ease-in', 'ease-out', 'ease-in-out', 'step-start', 'step-end']
const timing = /^(?:\d+(?:\.\d*)?|\.\d+)(?:ms|s)$/
function ms(value, fail) {
  const n = Math.round(parseFloat(value) * (value.endsWith('ms') ? 1 : 1000))
  if (!timing.test(value) || n > 3600000) fail('Use a time between 0ms and 3600s.')
  return n
}
function timed(text, fail) {
  const tokens = text.trim().split(/\s+/),
    times = tokens.filter((t) => timing.test(t))
  const curves = tokens.filter((t) => easing.includes(t))
  if (!times.length || times.length > 2 || curves.length > 1)
    fail('Use a duration and optional easing and delay.')
  return {
    duration: ms(times[0], fail),
    delay: ms(times[1] || '0s', fail),
    curve: easing.indexOf(curves[0] || 'ease'),
    terms: tokens.filter((t) => !times.includes(t) && !curves.includes(t))
  }
}
function transition(value, fail) {
  if (value === 'none') return { transition: 0 }
  const items = value.split(',').map((raw) => {
    const { duration, delay, curve, terms } = timed(raw, fail)
    const keys = groups.get(terms[0] || 'all')
    if (!keys || terms.length > 1)
      fail('Use transition on a color, opacity, transform, filter, length or all.')
    return { duration, delay, curve, mask: mask(keys) }
  })
  if (items.length > 12) fail('Use at most 12 transitions per element.')
  return { transition: { type: 'transition', items } }
}
function animation(value, fail) {
  if (value === 'none') return { animation: 0 }
  const { duration, delay, curve, terms } = timed(value, fail)
  if (!duration) fail('Use a positive animation duration.')
  let name = '',
    repeats = 1,
    way = 0,
    fill = 0,
    paused = 0
  const directions = ['normal', 'reverse', 'alternate', 'alternate-reverse']
  const fills = ['none', 'forwards', 'backwards', 'both']
  for (const term of terms) {
    if (directions.includes(term)) way = directions.indexOf(term)
    else if (fills.includes(term)) fill = fills.indexOf(term)
    else if (term === 'paused' || term === 'running') paused = Number(term === 'paused')
    else if (term === 'infinite') repeats = 0
    else if (/^[1-9]\d{0,3}$/.test(term)) repeats = Number(term)
    else if (!name && /^[a-z_][\w-]*$/.test(term)) name = term
    else fail('Use a single named animation, duration, easing, delay, repeat count, direction and fill.')
  }
  if (!name) fail('Name a local @keyframes rule.')
  return { animation: { type: 'animation', name, duration, delay, curve, repeats, way, fill }, paused }
}
function operations(value, fail, step) {
  if (value === 'none') return
  let rest = value
  while (rest) {
    const part = /^([a-z]+)\(\s*([^()]*)\)/.exec(rest)
    if (!part) fail('Use a sequence of function calls with literal arguments.')
    step(part[1], part[2].trim().split(/\s*,\s*|\s+/))
    rest = rest.slice(part[0].length).trimStart()
  }
}
function number(v, unit, low, high, fail) {
  if (unit && v === '0') return 0
  const raw = unit ? v.slice(0, -unit.length) : v
  if (
    !v.endsWith(unit) ||
    !/^[-+]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(raw) ||
    Number(raw) < low ||
    Number(raw) > high
  )
    fail(`Expected ${low}..${high}${unit} in a CSS function.`)
  return Number(raw)
}
function transform(value, fail) {
  const t = { tx: 0, ty: 0, tx_percent: 0, ty_percent: 0, rotation: 0, sx: 1000, sy: 1000 }
  function displacement(axis, v) {
    if (v.endsWith('%')) t[axis + '_percent'] += Math.round(number(v, '%', -1000, 1000, fail) * 10)
    else t[axis] += Math.round(number(v, 'px', -8192, 8192, fail))
  }
  const scale = (v) => Math.round(number(v, '', -16, 16, fail) * 1000)
  const used = new Set()
  operations(value, fail, (name, args) => {
    const [a, b] = args
    if (used.has(name) || args.length > (name === 'translate' || name === 'scale' ? 2 : 1))
      fail('Use each transform once with the expected arguments.')
    used.add(name)
    if (name === 'translate' || name === 'translatex') {
      displacement('tx', a)
      if (b) displacement('ty', b)
    } else if (name === 'translatey') displacement('ty', a)
    else if (name === 'rotate') {
      const unit = a.endsWith('turn') ? 'turn' : a.endsWith('rad') ? 'rad' : 'deg'
      const factor = unit === 'turn' ? 360 : unit === 'rad' ? 180 / Math.PI : 1
      t.rotation = Math.round(number(a, unit, -36000 / factor, 36000 / factor, fail) * factor * 100)
    } else if (name === 'scale') {
      t.sx = scale(a)
      t.sy = scale(b ?? a)
    } else if (name === 'scalex') t.sx = scale(a)
    else if (name === 'scaley') t.sy = scale(a)
    else fail('Use translate, rotate, scale or their X and Y variants.')
  })
  return t
}
function filter(value, fail) {
  const f = { brightness: 1000, contrast: 1000, invert: 0, gray: 0, sepia: 0, saturate: 1000, filter_blur: 0 }
  operations(value, fail, (name, args) => {
    const key = name === 'grayscale' ? 'gray' : name
    if (args.length !== 1 || (!Object.hasOwn(f, key) && key !== 'blur'))
      fail('Use brightness, contrast, invert, grayscale, sepia, saturate or blur.')
    const v = args[0],
      max = ['invert', 'gray', 'sepia'].includes(key) ? 1 : 4
    if (name === 'blur') f.filter_blur = Math.round(number(v, 'px', 0, 16, fail))
    else
      f[key] = Math.round(
        v.endsWith('%') ? 10 * number(v, '%', 0, max * 100, fail) : 1000 * number(v, '', 0, max, fail)
      )
  })
  return f
}
export function motionDeclaration(prop, raw, fail) {
  const value = raw.toLowerCase()
  if (prop === 'transition') return transition(value, fail)
  if (prop === 'animation') return animation(value, fail)
  if (prop === 'transform') return transform(value, fail)
  return filter(value, fail)
}
export function keyframes(source, rule, read, fail) {
  const name = rule.params.toLowerCase()
  if (!/^[a-z_][\w-]*$/.test(name) || source.keyframes.has(name)) fail('Use a unique @keyframes name.')
  const steps = new Map()
  for (const frame of rule.nodes) {
    if (frame.type === 'comment') continue
    if (frame.type !== 'rule') fail('Use from, to or percentage stops inside @keyframes.')
    const values = {}
    for (const entry of read(frame.nodes, (_, m) => fail(m))) {
      const keys = groups.get(entry.prop)
      if (!keys || entry.important || !entry.fields) fail('Use literal animated values in @keyframes.')
      for (const field of keys) {
        let n = entry.fields[field]
        if (n === 'DIM_ZERO') n = -10001
        if (!Number.isInteger(n)) fail('Use an animatable color, opacity, transform or pixel length.')
        values[field] = n
      }
    }
    for (const sel of frame.selectors) {
      const offset =
        sel === 'from' ? 0 : sel === 'to' ? 10000 : Math.round(100 * number(sel, '%', 0, 100, fail))
      steps.set(offset, { ...steps.get(offset), ...values })
    }
  }
  if (!steps.size || steps.size > 32) fail('Use 1 to 32 stops per animation.')
  source.keyframes.set(
    name,
    [...steps].sort((a, b) => a[0] - b[0])
  )
}
export function motionProgram(ctx, value, fail) {
  const { build, source } = ctx
  build.features.add('ANIMATION')
  build.features.add('MOTION')
  if (value.type === 'transition') {
    const rows = value.items.map((t) => `{${t.mask},${t.duration},${t.delay},${t.curve}}`)
    const name = build.id('transitions')
    build.assets.push(`static const Transition ${name}[]={${rows.join(',')},{0}};`)
    return '&' + name + '[0]'
  }
  const frames = source.keyframes.get(value.name)
  if (!frames) fail('Missing @keyframes ' + value.name + '.')
  const name = build.id('animation')
  const rows = frames.map(([at, values]) => {
    if (['rotation', 'gray', 'opacity'].some((key) => Object.hasOwn(values, key)))
      build.features.add('COMPOSITE')
    return `{${at},${mask(Object.keys(values))},{${motionKeys.map((key) => values[key] ?? 0).join(',')}}}`
  })
  const { duration, delay, curve, repeats, way, fill } = value
  build.assets.push(`static const AnimationStep ${name}_keys[]={${rows.join(',')}};
static const Animation ${name}={${duration},${delay},${curve},${repeats},${way},${fill},${rows.length},${name}_keys};`)
  return '&' + name
}
