import { onlineURL, checkURL } from './remote.js'
import { lengthCode, geometryCode } from './lengths.js'
import { edgeIndex, resetEdges } from './borders.js'
import { fieldNode } from './dynamic.js'
import { motionProgram } from './motion.js'
import { resolveFamily } from './typefaces.js'
import { attrName } from './attributes.js'
import { descriptor, matchSelector, recordSelectors } from './selectors.js'
import { defaults, inlineStyles } from './styles.js'
import { declaration } from './declarations.js'
import { utilityFields } from './tailwind/values.js'
import { shadowAsset } from './shadows.js'
import { expr, expect, truth } from './expressions.js'
import { picture } from './images.js'
import { alphabet } from './font.js'
import { emitContent } from './content.js'

import { resolveDeclarations } from './variables.js'

function asset(ctx, value, el, node) {
  if (typeof value !== 'object') return value
  if (value.type === 'em') {
    return `clamp((${node}->s.size*${value.scale}+${value.scale < 0 ? -500 : 500})/1000,${value.min},${value.max})`
  }
  if (value.type === 'ch') return `character_length(${node},${value.scale})`
  if (value.type === 'comparison' || value.space || value.inset || value.fit)
    return geometryCode(ctx, el, node, value)
  if (value.type === 'calc') return lengthCode(node, value)
  if (value.type === 'cursor') {
    const id = picture(ctx, { loc: el.loc, value: { content: value.path } })
    const [w, h] = ctx.build.imageShapes.get(id)
    if (w > 60 || h > 60 || value.x >= w || value.y >= h)
      ctx.source.fail(el, 'Use a cursor up to 60 × 60 with the hotspot inside the image.')
    ctx.build.features.add('CURSOR_IMAGES')
    return '&' + id
  }
  if (value.type === 'image' && onlineURL(value.path)) {
    checkURL(ctx, el, value.path)
    const walls = ctx.build.wallpapers
    if (!walls.has(value.path)) walls.set(value.path, walls.size)
    if (walls.size > 2) ctx.source.fail(el, 'Use at most two remote background URLs in a project.')
    return `picture_wall(${walls.get(value.path)},${ctx.source.literal(value.path, el)}, action)`
  }
  if (value.type === 'image') return '&' + picture(ctx, { loc: el.loc, value: { content: value.path } })
  const build = ctx.build,
    key = JSON.stringify(value)
  function nameId(name) {
    if (!build.areaNames.has(name)) build.areaNames.set(name, build.areaNames.size + 1)
    return build.areaNames.get(name)
  }
  if (value.type === 'grid-name') return nameId(value.name)
  if (build.styleAssets.has(key)) return build.styleAssets.get(key)
  const id = build.id('css')
  if (value.type === 'grid') {
    const { auto, tracks } = value
    if (tracks.some((track) => track.some((v) => typeof v === 'string'))) {
      build.features.add('INTRINSIC')
      build.features.add('TRACK_SIZING')
    }
    const entries = tracks.map((t) => '{' + t.join(',') + '}').join(',')
    build.assets.push(
      `static const GridTrack ${id}_items[]={${entries}}; static const Grid ${id}={${auto},${tracks.length},${id}_items};`
    )
  } else if (value.type === 'grid-areas') {
    const { w, h, areas } = value
    const entries = areas
      .map((a) => [nameId(a.name), a.x, a.y, a.w, a.h])
      .map((a) => '{' + a.join(',') + '}')
      .join(',')
    if (entries) build.assets.push(`static const GridArea ${id}_items[]={${entries}};`)
    build.assets.push(
      `static const GridMap ${id}={${w},${h},${areas.length},${entries ? id + '_items' : 0}};`
    )
  } else if (value.type === 'hue') {
    build.assets.push('static const Hue ' + id + '={{' + value.matrix.join(',') + '}};')
  } else if (value.type === 'backdrop') {
    const { brightness, contrast, invert, gray, saturate, sepia, filter_blur, alpha, hue } = value
    if (hue) build.assets.push('static const Hue ' + id + '_hue={{' + hue.join(',') + '}};')
    const fields = [
      brightness,
      contrast,
      invert,
      gray,
      saturate,
      sepia,
      filter_blur,
      alpha,
      hue ? '&' + id + '_hue' : 0
    ]
    build.assets.push('static const Backdrop ' + id + '={' + fields.join(',') + '};')
  } else if (value.type === 'shadows') {
    build.assets.push(shadowAsset(id, value))
  } else if (value.type === 'gradient') {
    const { dx, dy, radial, stops } = value
    if (radial === 2) build.features.add('CONIC')
    const colors = stops.map((s) => s.color + 'u').join(','),
      positions = stops.map((s) => Math.round(s.offset * 100)).join(',')
    build.assets.push(
      `static const Gradient ${id}={${dx},${dy},${radial},${stops.length},{${positions}},{${colors}}};`
    )
  } else throw new Error('Invalid internal style asset.')
  build.styleAssets.set(key, '&' + id)
  return '&' + id
}
function condition(parent, test) {
  return parent === '1' ? test : `((${parent})&&(${test}))`
}
const dimensions = new Map(
  Object.entries({
    width: 'width',
    height: 'height',
    'flex-basis': 'basis',
    'max-width': 'max_width',
    'min-width': 'min_width',
    'max-height': 'max_height',
    'min-height': 'min_height'
  })
)
const spaceKeys = new Map([
  ['gap', ['row_gap', 'col_gap']],
  ['row-gap', ['row_gap']],
  ['column-gap', ['col_gap']],
  ['margin', ['mt', 'mr', 'mb', 'ml']],
  ['padding', ['py', 'pr', 'pb', 'px']],
  ['inset', ['top', 'right', 'bottom', 'left']]
])
for (const [i, side] of spaceKeys.get('inset').entries()) {
  spaceKeys.set(side, [side])
  for (const group of ['margin', 'padding']) spaceKeys.set(group + '-' + side, [spaceKeys.get(group)[i]])
}
function boundDeclaration(ctx, prop, value, when, entries) {
  const fail = (m) => ctx.source.fail(value, m)
  if (prop === 'content') fail('Use content only with ::before or ::after.')
  function put(fields) {
    entries.push({ fields, when, fail })
  }
  if (value.type === 'ConditionalExpression') {
    const test = truth(ctx, value.test)
    boundDeclaration(ctx, prop, value.consequent, condition(when, test), entries)
    boundDeclaration(ctx, prop, value.alternate, condition(when, '!(' + test + ')'), entries)
    return
  }
  if (value.type === 'StringLiteral') {
    entries.push({ prop, raw: value.value, when, fail, custom: prop.startsWith('--') })
    return
  }
  if (prop.startsWith('--')) fail('Use literal strings or a ternary of literal values for a CSS variable.')
  const numbers = [
    'opacity',
    'z-index',
    'flex-grow',
    'flex-shrink',
    'flex',
    'font-weight',
    'order',
    'grid-row',
    'grid-column',
    'grid-row-start',
    'grid-row-end',
    'grid-column-start',
    'grid-column-end'
  ]
  if (value.type === 'NumericLiteral') {
    put(declaration(prop, String(value.value) + (numbers.includes(prop) ? '' : 'px'), fail))
    return
  }
  if (/^border-(?:top|right|bottom|left)-color$/.test(prop)) {
    const code = expect(ctx, value, expr(ctx, value), 'string')
    const side = `edge[${edgeIndex(prop)}].`
    put({ [side + 'stroke']: `style_rgb(${code})`, [side + 'stroke_alpha']: 255 })
    return
  }
  if (prop === 'accent-color') {
    const code = expect(ctx, value, expr(ctx, value), 'string')
    put({ accent_color: `style_rgb(${code})` })
    return
  }
  if (['color', 'background', 'background-color', 'border-color'].includes(prop)) {
    const code = expect(ctx, value, expr(ctx, value), 'string')
    const key = prop === 'color' ? 'color' : prop === 'border-color' ? 'stroke' : 'bg'
    put({
      [key]: `style_rgb(${code})`,
      [key + '_alpha']: 255,
      ...(prop === 'background' ? { gradient: 0, wallpaper: 0 } : {})
    })
    return
  }
  let argument = value,
    unit = 'px'
  if (value.type === 'BinaryExpression' && value.operator === '+' && value.right.type === 'StringLiteral') {
    argument = value.left
    unit = value.right.value
  }
  if (value.type === 'TemplateLiteral' && value.expressions.length === 1 && !value.quasis[0].value.cooked) {
    argument = value.expressions[0]
    unit = value.quasis[1].value.cooked
  }
  if (!['px', '%'].includes(unit)) fail('Use an integer, px or % for a bound length.')
  if (
    prop === 'opacity' &&
    argument.type === 'BinaryExpression' &&
    argument.operator === '/' &&
    argument.right.value === 100
  ) {
    argument = argument.left
    unit = '%'
  }
  const code = expect(ctx, argument, expr(ctx, argument), 'number')
  if (dimensions.has(prop)) {
    const d = unit === '%' ? `style_percent(${code})` : `style_length(${code})`
    put({ [dimensions.get(prop)]: d })
    return
  }
  if (prop === 'opacity') {
    put({ opacity: unit === '%' ? `(clamp(${code},0,100)*255/100)` : `(clamp(${code},0,1)*255)` })
    return
  }
  if (spaceKeys.has(prop)) {
    const inset = prop === 'inset' || spaceKeys.get('inset').includes(prop)
    const signed = prop.startsWith('margin')
    let amount
    if (inset) amount = unit === '%' ? `(100000+clamp(${code},-999,999))` : `clamp(${code},-8192,8192)`
    else if (unit === '%') {
      ctx.build.features.add('SPACING')
      ctx.build.features.add('GEOMETRY')
      amount = `(CSS_PERCENT+clamp(${code},${signed ? -500 : 0},500))`
    } else amount = `clamp(${code},${signed ? -4096 : 0},4096)`
    put(Object.fromEntries(spaceKeys.get(prop).map((k) => [k, amount])))
    return
  }
  if (unit !== 'px') fail('Use % for a dimension, spacing, inset or opacity.')
  if (/^border-(?:(?:top|right|bottom|left)-)?width$/.test(prop)) {
    const side = edgeIndex(prop)
    put({ [side < 0 ? 'border' : `edge[${side}].border`]: `clamp(${code},0,32)` })
    return
  }
  if (['flex', 'flex-grow', 'flex-shrink'].includes(prop)) {
    const weight = `(100*clamp(${code},0,99))`
    put(
      prop === 'flex'
        ? { grow: weight, shrink: 100, basis: 'DIM_ZERO' }
        : { [prop === 'flex-grow' ? 'grow' : 'shrink']: weight }
    )
    return
  }
  if (/^grid-(?:row|column)(?:-start|-end)?$/.test(prop)) {
    const axis = prop.startsWith('grid-row') ? 'gr_' : 'gc_'
    const side = prop.endsWith('-end') ? 'end' : 'start'
    put({
      [axis + side]: `grid_line(${code})`,
      ...(prop.split('-').length === 2 ? { [axis + 'end']: 0 } : {})
    })
    return
  }
  const map = new Map(
    Object.entries({
      'border-radius': 'radius',
      'z-index': 'z',
      order: 'order'
    })
  )
  if (map.has(prop)) {
    put({
      [map.get(prop)]: `clamp(${code},${prop === 'border-radius' ? 0 : -8192},8192)`
    })
    return
  }
  fail('Use literal values or a conditional expression for ' + prop + '.')
}
function boundStyles(ctx, n, when, entries) {
  const fail = (msg) => ctx.source.fail(n, msg)
  if (n.type === 'StringLiteral') entries.push(...inlineStyles(n.value, fail).map((d) => ({ ...d, when })))
  else if (n.type === 'ArrayExpression') {
    for (const child of n.elements) {
      if (!child) fail('Avoid empty style entries.')
      boundStyles(ctx, child, when, entries)
    }
  } else if (n.type === 'ObjectExpression') {
    for (const p of n.properties) {
      if (p.type !== 'ObjectProperty' || p.computed) fail('Use literal property names in :style.')
      const key = p.key.name ?? p.key.value
      if (typeof key !== 'string') fail('Use literal property names in :style.')
      boundDeclaration(
        ctx,
        key.startsWith('--') ? key : key.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase()),
        p.value,
        when,
        entries
      )
    }
  } else if (n.type === 'ConditionalExpression') {
    const test = truth(ctx, n.test)
    boundStyles(ctx, n.consequent, condition(when, test), entries)
    boundStyles(ctx, n.alternate, condition(when, '!(' + test + ')'), entries)
  } else if (n.type !== 'NullLiteral') {
    const value = expr(ctx, n)
    if (!value.record) fail('Use :style with a record, a conditional or an array of styles.')
    for (const key of value.fields.keys())
      boundDeclaration(
        ctx,
        key.startsWith('--') ? key : key.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase()),
        fieldNode(n, key),
        when,
        entries
      )
  }
}
// Match the originating element just once. A pseudo-element uses the same
// state guards but has its own cascade and inherited custom properties.
function takeAll(a, name) {
  const attrs = [...a.rest].filter((p) => attrName(p) === name)
  for (const p of attrs) a.rest.delete(p)
  return attrs
}
export function matchStyles(ctx, el, a, node, container) {
  const cssParent = descriptor(ctx, el, node, takeAll(a, 'class'))
  const rules = { cssParent, entries: [], before: [], after: [] }
  if (el.implicit) return rules
  const applicable = !ctx.cssParent && ctx.rootRules ? ctx.rootRules : ctx.source.rules
  for (const rule of applicable) {
    let when = matchSelector(rule.terms, cssParent, rule.order !== undefined)
    if (when === '0') continue
    if (rule.motion !== undefined) {
      const state = cssParent.reduced
      if (state === (rule.motion ? '0' : '1')) continue
      if (state !== (rule.motion ? '1' : '0'))
        when = condition(when, rule.motion ? state : '!(' + state + ')')
    }
    if (rule.dark) when = cssParent.dark === '0' ? '0' : condition(when, cssParent.dark)
    if (when === '0') continue
    if (rule.generated && !container) {
      if (rule.terms.at(-1).tests.some((t) => t.kind === 'tag'))
        ctx.source.fail(
          el,
          `<${el.tag}> cannot contain ::${rule.generated}. Apply generated content to a wrapper.`
        )
      continue
    }
    if (rule.query) when = condition(when, rule.query)
    const entries = rules[rule.generated ?? 'entries']
    for (const value of rule.values) entries.push({ ...value, when })
  }
  for (const name of ['before', 'after'])
    if (!rules[name].some((d) => d.prop === 'content' && d.fields?.content !== null)) rules[name] = []
  return rules
}

export function cascade(ctx, el, a, node, kind, inherited, root, type, rules) {
  const { source } = ctx
  const { cssParent, entries } = rules
  recordSelectors(cssParent)
  const tag = el.styleTag || el.tag
  const base = defaults(kind, root, tag, type)
  // Dim controls on their actual surface. A CSS opacity overrides this
  // default, and nested labels and icons inherit the same alpha once.
  // A rich option is part of the select and has its own popup renderer.
  if (['button', 'input', 'select', 'textarea'].includes(tag)) base.opacity = `(${node}->disabled?145:255)`
  if (el.formula) Object.assign(base, el.formula.styles)
  if (kind === 'BUTTON' || tag === 'button') base.hover_bg = 0xe4e4e4
  if ('px' in base) base.pr = base.px
  if ('py' in base) base.pb = base.py
  if ('gap' in base) {
    base.row_gap = base.col_gap = base.gap
    delete base.gap
  }
  for (const style of takeAll(a, 'style')) {
    if (style.type === 6) {
      if (!style.value) source.fail(style, 'Provide style declarations.')
      entries.push(
        ...inlineStyles(style.value.content, (m) => source.fail(style, m)).map((d) => ({ ...d, when: '1' }))
      )
    } else boundStyles(ctx, source.expr(style.exp), '1', entries)
  }
  const fonts = applyStyles(ctx, el, node, kind, inherited, base, resolved(entries, cssParent.variables))
  return { fonts, cssParent }
}

function resolved(entries, variables) {
  entries.sort((a, b) => Number(!!a.important) - Number(!!b.important))
  return [...resolveDeclarations(entries, variables)]
}

export function generatedNode(ctx, entries, inherited) {
  if (!entries.length) return
  const { cssParent: origin, build, source, loop } = ctx
  const { el, node: parent } = origin
  const resolvedRules = resolved(entries, new Map(origin.variables))
  const options = []
  for (const d of resolvedRules) {
    if (d.prop !== 'content') continue
    if (d.when === '1') options.length = 0
    options.push({
      when: d.when,
      fail: d.fail,
      parts: (d.fields || declaration(d.prop, d.raw, d.fail)).content
    })
  }
  if (!options.some((o) => o.parts)) return
  if (++build.elements > 2048) source.fail(el, 'Too many generated and expanded elements.')
  build.features.add('GENERATED')
  build.nodes += build.occurrences(loop)
  const node = build.id('pseudo'),
    choice = build.id('content')
  build.view.push(`{int ${choice}=0;`)
  for (const [i, opt] of options.entries())
    build.view.push(`if(${opt.when})${choice}=${opt.parts ? i + 1 : 0};`)
  build.view.push(
    `if(${choice}){ Node *${node}=begin_node(LABEL,${parent},${build.elements},${loop || 0});if(fault)return;`
  )
  const fonts = applyStyles(
    ctx,
    el,
    node,
    'LABEL',
    inherited,
    {},
    resolvedRules.filter((d) => d.prop !== 'content')
  )
  build.view.push(`${node}->phrasing=1;${node}->generated=1;${node}->s.inert=1;`)
  for (const [i, opt] of options.entries()) {
    if (!opt.parts) continue
    build.view.push(`if(${choice}==${i + 1}){`)
    emitContent(ctx, origin, opt.parts, fonts, opt.fail)
    build.view.push('}')
  }
  build.view.push(`end_node(${node});}}`)
}

// The live server can relink scalar CSS constants independently of code.
// Keep pointers (including literal nulls) and computed expressions in C.
const pointers = new Set([
  'shadow',
  'text_shadow',
  'drop',
  'backdrop',
  'hue',
  'transition',
  'animation',
  'wallpaper',
  'cursor_image',
  'gradient',
  'grid',
  'grid_rows',
  'auto_rows',
  'auto_columns',
  'areas'
])
function styleOperand(build, key, value) {
  const values = build.styleValues
  if (
    !values ||
    !Number.isInteger(value) ||
    value < -2147483648 ||
    value > 2147483647 ||
    pointers.has(key) ||
    values.length >= 65536
  )
    return value
  const i = values.push(value) - 1
  return `vuefi_css[${i}]`
}
function applyStyles(ctx, el, node, kind, inherited, base, declarations) {
  const { source, build } = ctx
  const button = base.hover_bg !== undefined
  const layers = [{ fields: base, when: '1' }]
  const edges = new Set()
  for (const d of declarations) {
    let fields = d.fields || (d.utility ? utilityFields(d) : declaration(d.prop, d.raw, d.fail))
    if ('opacity' in fields) build.features.add('COMPOSITE')
    fields = resetEdges(fields, edges)
    if (fields.family?.type === 'family')
      fields = { ...fields, ...resolveFamily(source, fields.family.names, d.fail) }
    const last = layers.at(-1)
    if (last.when === d.when) {
      Object.assign(last.fields, fields)
      if (button && ('bg' in fields || fields.gradient || fields.wallpaper))
        last.fields.hover_bg = 'TRANSPARENT'
    } else {
      const layer = { when: d.when, fields: { ...fields } }
      if (button && ('bg' in fields || fields.gradient || fields.wallpaper))
        layer.fields.hover_bg = 'TRANSPARENT'
      layers.push(layer)
    }
  }
  const detailed = edges.size || layers.some((l) => l.fields.pattern > 0)
  if (detailed) {
    build.features.add('EDGES')
    build.features.add('SURFACES')
    build.view.push(`${node}->s.detailed=1;`)
  }
  // em in font-size is relative to the parent. Other em lengths see
  // the final size after all selector layers, even a later :hover rule.
  for (const { when, fields } of layers) {
    if (!('size' in fields)) continue
    const base = `(${node}->parent>=0?nodes[${node}->parent].s.size:16)`
    const size =
      fields.size?.type === 'em' ? `clamp((${base}*${fields.size.scale}+500)/1000,10,128)` : fields.size
    build.view.push(`${when === '1' ? '' : 'if(' + when + ')'}${node}->s.size=${size};`)
  }
  let fonts = new Set(inherited)
  // A ch measure depends on the final weight and family as well as size.
  // Defer all writes to that dimension, including overrides in other units.
  const measured = new Set()
  for (const { fields } of layers)
    for (const [key, v] of Object.entries(fields)) if (v?.type === 'ch') measured.add(key)
  const dimensions = []
  for (const { when, fields } of layers) {
    if (when !== '1') build.view.push(`if(${when}){`)
    for (const [key, value] of Object.entries(fields)) {
      if (key === 'size' || (key === 'pattern' && !detailed)) continue
      if (
        (key === 'layout' && (value === 3 || value === 8)) ||
        /^(?:grid(?:_|$)|areas$|auto_(?:rows|columns)$|g[cr]_)/.test(key)
      )
        build.features.add('GRID')
      if (key === 'invisible' && value === 2) build.features.add('STRUTS')
      if (key === 'outline_style' || key === 'outline_offset') build.features.add('OUTLINES')
      if (key === 'bg_repeat') build.features.add('BG_REPEAT')
      if (['line_offset', 'line_pattern', 'line_thickness', 'line_colored'].includes(key))
        build.features.add('DECORATIONS')
      if (value === 'CURRENT_COLOR') build.features.add('CURRENT_COLOR')
      if (key === 'writing') build.features.add('DIRECTION')
      if (key === 'ratio_x') build.features.add('RATIO')
      if (key === 'collapse' && value) {
        build.features.add('COLLAPSE')
        build.features.add('EDGES')
      }
      if (
        (key === 'layout' && [1, 7].includes(value)) ||
        value === 'BASIS_CONTENT' ||
        (typeof value === 'string' && /^DIM_(MIN|MAX|FIT)_CONTENT$/.test(value))
      )
        build.features.add('INTRINSIC')
      if (key === 'wall_x' || key === 'object_x') build.features.add('FIT_POSITION')
      if (key === 'user_select') build.features.add('SELECTION')
      if (key === 'box_mode') build.features.add('BOX_MODEL')
      if (
        ['justify', 'align', 'self', 'justify_self', 'justify_items', 'content_align'].includes(key) &&
        value >= 12
      )
        build.features.add('ALIGNMENT')
      if ((key === 'self' || key === 'align') && (value === 8 || value === 11))
        build.features.add('GRID_BASELINE')
      if (key === 'wrap' && value) build.features.add('WRAPPING')
      if (key === 'overflow' || key === 'overflow_x' || key === 'position') build.features.add('SCROLLING')
      if (
        [
          'wallpaper',
          'gradient',
          'shadow',
          'radius_tl',
          'radius_tr',
          'radius_bl',
          'radius_br',
          'text_shadow'
        ].includes(key)
      )
        build.features.add('SURFACES')
      if (['rotation', 'sx', 'sy', 'skew_x', 'skew_y', 'gray', 'backdrop'].includes(key))
        build.features.add('COMPOSITE')
      if (key === 'drop' && value) {
        build.features.add('DROP_SHADOW')
        build.features.add('SURFACES')
      }
      if (key === 'backdrop') build.features.add('BACKDROP')
      if ((key === 'hue' && value) || (key === 'backdrop' && value?.hue)) build.features.add('HUE')
      const v =
        value?.type === 'animation' || value?.type === 'transition'
          ? motionProgram(ctx, value, (m) => ctx.source.fail(el, m))
          : asset(ctx, value, el, node)
      const assignment = `${node}->s.${key}=${styleOperand(build, key, v)};`
      if (measured.has(key)) dimensions.push(when === '1' ? assignment : 'if(' + when + ')' + assignment)
      else build.view.push(assignment)
    }
    if (when !== '1') build.view.push('}')
    if ('size' in fields || 'bold' in fields || 'family' in fields) {
      const next = new Set()
      for (const key of fonts) {
        const [size, bold, family] = key.split('/')
        const sizes =
          fields.size?.type === 'em'
            ? inherited.map((parent) =>
                Math.max(
                  10,
                  Math.min(128, Math.round((Number(parent.split('/')[0]) * fields.size.scale) / 1000))
                )
              )
            : [fields.size ?? size]
        const id = Number(fields.family ?? family ?? 0)
        for (const px of sizes) next.add(`${px}/${fields.bold ?? bold}` + (id ? '/' + id : ''))
      }
      fonts = when === '1' ? next : new Set([...fonts, ...next])
    }
  }
  build.view.push(...dimensions)
  if (layers.some((l) => 'animation' in l.fields || 'transition' in l.fields)) {
    build.features.add('MOTION')
    build.features.add('ANIMATION')
    build.view.push(`if(action<0)apply_motion(${node});`)
  }
  if (el.routeMotion) {
    build.view.push(
      'route_motion(' + node + ',' + ['custom', 'fade', 'slide', 'scale'].indexOf(el.routeMotion) + ');'
    )
  }
  build.view.push(`finish_style(${node});`)
  for (const key of fonts) {
    if ((measured.size || !['BOX', 'PICTURE'].includes(kind)) && !build.fonts.has(key))
      build.fonts.set(key, new Set())
    if (measured.size) build.fonts.get(key).add('0')
    if (build.fonts.has(key)) build.fonts.get(key).add('…')
    if (layers.some((l) => l.fields.casing) && build.fonts.has(key))
      for (const c of alphabet) build.fonts.get(key).add(c)
  }
  return [...fonts]
}
