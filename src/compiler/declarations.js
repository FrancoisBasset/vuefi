import { alignment } from './alignment.js'
import { parseContent } from './content.js'
import { borderDeclaration } from './borders.js'
import { gridDeclaration } from './grid.js'
import { motionDeclaration } from './motion.js'
import { dimensionExpression } from './lengths.js'
import { parseColor } from './colors.js'
import { shadows } from './shadows.js'

// A parsed declaration contains numeric fields and safe asset descriptions.
// Neither CSS property names nor unvalidated values become C identifiers.
function parts(raw, separator) {
  const values = []
  let depth = 0,
    start = 0
  for (let i = 0; i < raw.length; i++) {
    if (raw[i] === '(') depth++
    if (raw[i] === ')') depth--
    if (!depth && separator.test(raw[i])) {
      if (i > start) values.push(raw.slice(start, i).trim())
      start = i + 1
    }
  }
  if (raw.slice(start).trim()) values.push(raw.slice(start).trim())
  return values
}
function gradient(value, fail) {
  const match = /^(linear|radial|conic)-gradient\((.*)\)$/s.exec(value)
  if (!match) fail('Expected linear-gradient(), radial-gradient() or conic-gradient().')
  const entries = parts(match[2], /,/),
    radial = match[1] === 'radial',
    conic = match[1] === 'conic'
  const directions = {
    'to top': 0,
    'to right': 90,
    'to bottom': 180,
    'to left': 270,
    'to bottom right': 135,
    'to bottom left': 225,
    'to top right': 45,
    'to top left': 315
  }
  let degrees = 180
  if (conic) {
    degrees = 0
    const start = /^from (-?[\d.]+)deg(?: at center)?$/.exec(entries[0])
    if (start && Number.isFinite(Number(start[1]))) {
      degrees = Number(start[1]) % 360
      entries.shift()
    } else if (entries[0] === 'at center') entries.shift()
  } else if (radial) {
    if (['circle', 'ellipse', 'circle at center', 'ellipse at center'].includes(entries[0])) entries.shift()
  } else if (Object.hasOwn(directions, entries[0])) degrees = directions[entries.shift()]
  else if (/^-?\d{1,5}(?:\.\d+)?deg$/.test(entries[0])) degrees = parseFloat(entries.shift())
  if (entries.length < 2 || entries.length > 8) fail('Use two to eight colors in a gradient.')
  const stops = entries.map((entry, i) => {
    const m = /^(.+?)(?:\s+(\d{1,3}(?:\.\d+)?)%)?$/.exec(entry)
    if (!m) fail('Expected a gradient stop.')
    const offset = m[2] ? Number(m[2]) : i === 0 ? 0 : i === entries.length - 1 ? 100 : null
    if (offset > 100) fail('Use gradient offsets from 0% to 100%.')
    return { offset, color: parseColor(m[1], fail) }
  })
  let last = 0
  for (let i = 1; i < stops.length; i++)
    if (stops[i].offset !== null) {
      if (stops[i].offset < stops[last].offset) fail('Gradient offsets must be in increasing order.')
      for (let j = last + 1; j < i; j++)
        stops[j].offset =
          stops[last].offset + ((stops[i].offset - stops[last].offset) * (j - last)) / (i - last)
      last = i
    }
  const angle = (degrees * Math.PI) / 180
  return {
    type: 'gradient',
    radial: conic ? 2 : Number(radial),
    dx: conic ? Math.round((degrees / 360) * 10000) : Math.round(Math.sin(angle) * 1024),
    dy: Math.round(-Math.cos(angle) * 1024),
    stops
  }
}
export function declaration(prop, raw, fail) {
  if (prop === 'content') return { content: parseContent(raw, fail) }
  const value = raw.trim().toLowerCase()
  if (prop.startsWith('grid-')) return gridDeclaration(prop, value, fail, parts)
  function invalid(expected) {
    fail(`Invalid ${prop} value "${raw}". Expected ${expected}.`)
  }
  function number(text, low, high) {
    if (!/^-?(?:\d+(?:\.\d+)?|\.\d+)$/.test(text) || Number(text) < low || Number(text) > high)
      invalid(`${low}..${high}`)
    return Number(text)
  }
  function px(text = value, max = 4096, min = 0) {
    if (text === '0' && min <= 0) return 0
    const m = /^(-?(?:\d+(?:\.\d+)?|\.\d+))(px|rem|em|vw|vh)$/.exec(text)
    if (!m) invalid('pixels, em, rem or viewport units, for example 12px')
    if (m[2] === 'em') {
      const scale = number(m[1], min < 0 ? -256 : 0, 256)
      return { type: 'em', scale: Math.round(scale * 1000), min, max }
    }
    if (m[2] === 'vw' || m[2] === 'vh') {
      if (prop === 'font-size') invalid('pixels, em or rem')
      const scale = Math.round(number(m[1], min < 0 ? -100 : 0, 100) * 100)
      return `clamp(sys.${m[2] === 'vw' ? 'width' : 'height'}*${scale}/10000,${min},${max})`
    }
    const n = Math.round(Number(m[1]) * (m[2] === 'rem' ? 16 : 1))
    if (n < min || n > max) invalid(`${min}..${max}px`)
    return n
  }
  function oneOf(values) {
    if (!Object.hasOwn(values, value)) invalid(Object.keys(values).join(' / '))
    return values[value]
  }
  function color(field, rawValue = value) {
    if (rawValue === 'currentcolor') return { [field]: 'CURRENT_COLOR', [field + '_alpha']: 255 }
    const rgba = parseColor(rawValue, fail),
      alpha = rgba >>> 24
    return { [field]: field === 'bg' && !alpha ? 0x1000000 : rgba & 0xffffff, [field + '_alpha']: alpha }
  }
  function dim(text, allowAuto) {
    if (allowAuto && text === 'auto') return 0
    const characters = /^(\d+(?:\.\d+)?|\.\d+)ch$/.exec(text)
    if (characters) return { type: 'ch', scale: Math.round(number(characters[1], 0, 8192) * 1000) }
    if (text === 'min-content') return 'DIM_MIN_CONTENT'
    if (text === 'max-content') return 'DIM_MAX_CONTENT'
    if (text === 'fit-content') return 'DIM_FIT_CONTENT'
    if (text.startsWith('fit-content(')) {
      const arg = /^fit-content\((.+)\)$/s.exec(text)?.[1].trim()
      if (!arg || arg.startsWith('-')) invalid('fit-content() with a non-negative length')
      return { ...dimensionExpression(arg === '0' ? '0px' : arg, fail), fit: true }
    }
    if (text === '0%') return 'DIM_ZERO'
    if (/^(?:[1-9]\d?|100)%$/.test(text)) return -parseInt(text)
    if (/^(?:calc|min|max|clamp)\(/.test(text) || /^(?:\d+(?:\.\d+)?|\.\d+)%$/.test(text))
      return dimensionExpression(text, fail)
    const viewport = /^(\d+(?:\.\d+)?)(vw|vh)$/.exec(text)
    if (viewport && Number(viewport[1]) <= 100)
      return `max_i(1,sys.${viewport[2] === 'vw' ? 'width' : 'height'}*${Math.round(Number(viewport[1]) * 100)}/10000)`
    return px(text, 8192) || 'DIM_ZERO'
  }
  function space(text, signed = false) {
    if (/^(?:calc|min|max|clamp)\(/.test(text) || /^-?(?:\d+(?:\.\d+)?|\.\d+)%$/.test(text)) {
      if (!signed && text[0] === '-') invalid('a non-negative spacing')
      return { ...dimensionExpression(text, fail), space: true, signed }
    }
    return px(text, 4096, signed ? -4096 : 0)
  }
  const padding = { top: 'py', right: 'pr', bottom: 'pb', left: 'px' }
  const margin = { top: 'mt', right: 'mr', bottom: 'mb', left: 'ml' }
  if (prop === 'margin' || prop === 'padding' || prop === 'inset') {
    const values = parts(value, /\s/)
    if (!values.length || values.length > 4) invalid('one to four lengths')
    const [top, right = top, bottom = top, left = right] = values
    const fields = {}
    for (const [side, v] of Object.entries({ top, right, bottom, left }))
      Object.assign(fields, declaration(prop === 'inset' ? side : prop + '-' + side, v, fail))
    return fields
  }
  const side = /^(padding|margin)-(top|bottom|right|left)$/.exec(prop)
  if (side) {
    if (side[1] === 'padding') return { [padding[side[2]]]: space(value) }
    return { [margin[side[2]]]: value === 'auto' ? 'MARGIN_AUTO' : space(value, true) }
  }
  if (['left', 'right', 'top', 'bottom'].includes(prop)) {
    if (value === 'auto') return { [prop]: 'INSET_AUTO' }
    if (/^-?\d{1,3}%$/.test(value)) return { [prop]: 100000 + parseInt(value) }
    if (/^(?:calc|min|max|clamp)\(/.test(value) || /^-?(?:\d+(?:\.\d+)?|\.\d+)%$/.test(value))
      return { [prop]: { ...dimensionExpression(value, fail), inset: true } }
    return { [prop]: px(value, 8192, -8192) }
  }
  if (prop.startsWith('border')) {
    const border = borderDeclaration(prop, value, px, parts, color, invalid)
    if (border) return border
  }
  switch (prop) {
    case 'background':
    case 'background-image': {
      const url = /^url\(\s*(['"]?)([^'"]+?)\1\s*\)$/i.exec(raw.trim())
      if (url) return { gradient: 0, wallpaper: { type: 'image', path: url[2] } }
      if (value.includes('gradient(')) return { gradient: gradient(value, fail), wallpaper: 0 }
      if (value === 'none')
        return { ...(prop === 'background' ? color('bg', 'transparent') : {}), gradient: 0, wallpaper: 0 }
      if (prop === 'background-image') invalid('a gradient or a local, HTTP or HTTPS url()')
      return { ...color('bg'), gradient: 0, wallpaper: 0 }
    }
    case 'background-color':
      return color('bg')
    case 'color':
      return color('color')
    case 'accent-color': {
      if (value === 'auto') return { accent_color: 'TRANSPARENT' }
      const rgb = parseColor(value, fail)
      if (rgb >>> 24 !== 255) invalid('an opaque color or auto')
      return { accent_color: rgb & 0xffffff }
    }
    case 'outline-color': {
      if (value === 'currentcolor') return { outline_color: 'CURRENT_COLOR' }
      if (value === 'transparent') return { outline_width: 0 }
      const rgb = parseColor(value, fail)
      if (rgb >>> 24 !== 255) invalid('an opaque color')
      return { outline_color: rgb & 0xffffff }
    }
    case 'outline': {
      const field = 'outline_width'
      if (['none', '0', '0px'].includes(value)) return { [field]: 0 }
      const [width, style, ink, ...rest] = parts(value, /\s/)
      if (style !== 'solid' || rest.length) invalid('1px solid #123456')
      return { [field]: px(width, 32), ...(ink ? declaration(prop + '-color', ink, fail) : {}) }
    }
    case 'outline-offset':
      return { outline_offset: px(value, 64, -64) }
    case 'outline-style':
      return { outline_style: oneOf({ none: -1, hidden: -1, solid: 1, dashed: 2, dotted: 3, double: 4 }) }
    case 'outline-width':
      return { outline_width: px(value, 16) }
    case 'border-radius': {
      const values = value.split(/\s+/)
      if (values.length > 4) invalid('one to four lengths')
      const [a, b = a, c = a, d = b] = values.map((v) => (v === '50%' ? 4096 : px(v, 4096)))
      return {
        radius: a,
        radius_tl: -1,
        radius_tr: values.length === 1 ? -1 : b,
        radius_br: values.length === 1 ? -1 : c,
        radius_bl: values.length === 1 ? -1 : d
      }
    }
    case 'border-top-left-radius':
    case 'border-top-right-radius':
    case 'border-bottom-left-radius':
    case 'border-bottom-right-radius': {
      const fields = {
        'border-top-left-radius': 'radius_tl',
        'border-top-right-radius': 'radius_tr',
        'border-bottom-left-radius': 'radius_bl',
        'border-bottom-right-radius': 'radius_br'
      }
      return { [fields[prop]]: value === '50%' ? 4096 : px() }
    }
    case 'border-spacing': {
      const [x, y = x, ...more] = value.split(/\s+/)
      if (more.length) invalid('one or two lengths')
      return { border_spacing_x: px(x), border_spacing_y: px(y) }
    }
    case 'border-collapse':
      return { collapse: oneOf({ separate: 0, collapse: 1 }) }
    case 'table-layout':
      return { fixed_columns: oneOf({ auto: 0, fixed: 1 }) }
    case 'caption-side':
      return { caption_bottom: oneOf({ top: 0, bottom: 1 }) }
    case 'empty-cells':
      return { empty_hide: oneOf({ show: 0, hide: 1 }) }
    case 'vertical-align':
      return { vertical: oneOf({ top: 0, middle: 1, bottom: 2 }) }
    case 'text-overflow':
      return { ellipsis: oneOf({ clip: 0, ellipsis: 1 }) }
    case 'list-style':
    case 'list-style-type':
      return {
        marker: oneOf({
          none: 0,
          disc: 1,
          circle: 2,
          square: 3,
          decimal: 4,
          'lower-alpha': 5,
          'upper-alpha': 6,
          'lower-roman': 7,
          'upper-roman': 8
        })
      }
    case 'box-shadow':
      return { shadow: shadows(value, false, fail) }
    case 'text-shadow':
      return { text_shadow: shadows(value, true, fail) }
    case 'transform':
    case 'filter':
    case 'backdrop-filter':
    case 'transition':
    case 'animation':
      return motionDeclaration(prop, value, fail)
    case 'animation-play-state':
      return { paused: oneOf({ running: 0, paused: 1 }) }
    case 'aspect-ratio': {
      if (value === 'auto') return { ratio_x: 0, ratio_y: 0 }
      const [w, h = '1', ...rest] = value.split(/\s*\/\s*/)
      if (rest.length) invalid('a positive ratio such as 16 / 9')
      return {
        ratio_x: Math.round(1000 * number(w, 0.001, 8192)),
        ratio_y: Math.round(1000 * number(h, 0.001, 8192))
      }
    }
    case 'object-position':
    case 'background-position':
    case 'transform-origin': {
      let [x, y = 'center', ...extra] = value.split(/\s+/)
      if (x === 'top' || x === 'bottom' || (x === 'center' && (y === 'left' || y === 'right')))
        [x, y] = [y, x]
      function origin(v, first) {
        if (v === 'center') return 500
        if (v === '0' || v === '0px' || v === (first ? 'left' : 'top')) return 0
        if (v === (first ? 'right' : 'bottom')) return 1000
        if (v.endsWith('%')) return Math.round(10 * number(v.slice(0, -1), 0, 100))
        invalid('a pair of percentages or horizontal and vertical keywords')
      }
      if (extra.length) invalid('two coordinates')
      const key = prop === 'transform-origin' ? 'origin' : prop === 'background-position' ? 'wall' : 'object'
      return { [key + '_x']: origin(x, true), [key + '_y']: origin(y, false) }
    }
    case 'opacity':
      return {
        opacity: Math.round(
          255 * (value.endsWith('%') ? number(value.slice(0, -1), 0, 100) / 100 : number(value, 0, 1))
        )
      }
    case 'gap': {
      const [row, col = row, ...extra] = parts(value, /\s/)
      if (!row || extra.length) invalid('one or two lengths')
      return { row_gap: space(row), col_gap: space(col) }
    }
    case 'row-gap':
      return { row_gap: space(value) }
    case 'column-gap':
      return { col_gap: space(value) }
    case 'letter-spacing':
      return { spacing: px(value, 24, -2) }
    case 'font-size':
      return { size: px(value, 128, 10) }
    case 'font-family': {
      const names = value.replace(/['"]/g, '').split(/\s*,\s*/)
      return { family: { type: 'family', names } }
    }
    case 'font-style':
      return { italic: oneOf({ normal: 0, italic: 1, oblique: 1 }) }
    case 'text-decoration':
    case 'text-decoration-line':
      return { decoration: oneOf({ none: 0, underline: 1, 'line-through': 2, overline: 3 }) }
    case 'text-decoration-style':
      return { line_pattern: oneOf({ solid: 0, dashed: 1, dotted: 2, double: 3, wavy: 4 }) }
    case 'text-decoration-thickness':
      return { line_thickness: value === 'auto' ? 0 : px(value, 16, 1) }
    case 'text-underline-offset':
      return {
        line_offset: value === 'auto' ? 0 : px(value, 64, -64),
        line_offset_set: Number(value !== 'auto')
      }
    case 'text-decoration-color':
      return value === 'currentcolor' ? { line_colored: 0 } : { ...color('line_ink'), line_colored: 1 }
    case 'text-transform':
      return { casing: oneOf({ none: 0, uppercase: 1, lowercase: 2, capitalize: 3 }) }
    case 'white-space':
      return { preserve: oneOf({ normal: 0, 'pre-wrap': 1, pre: 2, nowrap: 3 }) }
    case 'line-height':
      return {
        line_height:
          value === 'normal'
            ? 0
            : /^[.\d]+$/.test(value)
              ? -Math.round(number(value, 0.5, 5) * 1000)
              : px(value, 512, 1)
      }
    case 'font-weight':
      return {
        bold: oneOf({
          normal: 0,
          100: 0,
          200: 0,
          300: 0,
          400: 0,
          500: 0,
          bold: 1,
          600: 1,
          700: 1,
          800: 1,
          900: 1
        })
      }
    case 'width':
    case 'height':
      return { [prop]: dim(value, true) }
    case 'min-width':
    case 'max-width':
    case 'min-height':
    case 'max-height':
      return { [prop.replace('-', '_')]: value === 'none' || value === 'auto' ? 0 : dim(value, false) }
    case 'display':
      return {
        layout: oneOf({
          flex: 1,
          'inline-flex': 7,
          block: 5,
          inline: 2,
          'inline-block': 6,
          grid: 3,
          'inline-grid': 8,
          none: 4
        })
      }
    case 'position':
      return { position: oneOf({ static: 0, relative: 1, absolute: 2, fixed: 3, sticky: 4 }) }
    case 'z-index':
      return { z: value === 'auto' ? 0 : Math.trunc(number(value, -32768, 32767)) }
    case 'overflow': {
      const [x, y = x, ...extra] = value.split(/\s+/)
      if (extra.length) invalid('one or two overflow values')
      return { ...declaration('overflow-x', x, fail), ...declaration('overflow-y', y, fail) }
    }
    case 'overflow-x':
    case 'overflow-y':
      return {
        [prop === 'overflow-x' ? 'overflow_x' : 'overflow']: oneOf({
          visible: 0,
          hidden: 1,
          clip: 3,
          auto: 2,
          scroll: 2
        })
      }
    case 'visibility':
      return { invisible: oneOf({ visible: 0, hidden: 1, collapse: 2 }) }
    case 'background-repeat':
      return { bg_repeat: oneOf({ 'no-repeat': 0, 'repeat-x': 1, 'repeat-y': 2, repeat: 3 }) }
    case 'object-fit':
    case 'background-size':
      return {
        [prop === 'object-fit' ? 'fit' : 'bg_fit']: oneOf({
          fill: 0,
          contain: 1,
          cover: 2,
          none: 3,
          auto: 3,
          'scale-down': 4,
          '100% 100%': 0
        })
      }
    case 'user-select':
      return { user_select: oneOf({ auto: 0, none: 1, text: 2, all: 3, contain: 4 }) }
    case 'pointer-events':
      return { inert: oneOf({ auto: 0, none: 1 }) }
    case 'cursor': {
      const names = {
        auto: 0,
        default: 1,
        pointer: 2,
        text: 3,
        crosshair: 4,
        move: 5,
        grab: 6,
        grabbing: 7,
        'ew-resize': 8,
        'ns-resize': 9,
        none: 10,
        'not-allowed': 11
      }
      const url = /^url\(\s*(['"]?)([^'"]+?)\1\s*\)(?:\s+(\d+)\s+(\d+))?\s*,\s*([\w-]+)$/i.exec(raw.trim())
      if (!url) return { cursor: oneOf(names), cursor_image: 0 }
      const fallback = url[5].toLowerCase()
      if (!Object.hasOwn(names, fallback)) invalid('a local url(), hotspot and fallback cursor')
      const x = Number(url[3] || 0),
        y = Number(url[4] || 0)
      return {
        cursor: names[fallback],
        cursor_image: { type: 'cursor', path: url[2], x, y },
        hot_x: x,
        hot_y: y
      }
    }
    case 'box-sizing':
      return { box_mode: oneOf({ 'border-box': 1, 'content-box': 2 }) }
    case 'flex-basis':
      return {
        basis: value === 'auto' ? 'BASIS_AUTO' : value === 'content' ? 'BASIS_CONTENT' : dim(value, false)
      }
    case 'order':
      return { order: Math.trunc(number(value, -32768, 32767)) }
    case 'flex-shrink':
    case 'flex-grow': {
      const field = prop === 'flex-grow' ? 'grow' : 'shrink'
      const weight = number(value, 0, 99)
      if (/\.\d{3,}/.test(value)) invalid('at most two decimal places')
      return { [field]: Math.round(weight * 100) }
    }
    case 'flex': {
      if (value === 'none') return { grow: 0, shrink: 0, basis: 'BASIS_AUTO' }
      if (value === 'initial') return { grow: 0, shrink: 100, basis: 'BASIS_AUTO' }
      if (value === 'auto') return { grow: 100, shrink: 100, basis: 'BASIS_AUTO' }
      const fields = parts(value, /\s/)
      const sizes = fields.filter((t) => !/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(t))
      const factors = fields.filter((t) => !sizes.includes(t))
      if (factors.length === 3 && factors[2] === '0') sizes.push(factors.pop())
      if (
        factors.length > 2 ||
        sizes.length > 1 ||
        fields.length === 0 ||
        (fields.length === 3 && sizes[0] === fields[1] && sizes[0] !== '0')
      )
        invalid('grow, optional shrink and optional basis')
      return {
        ...declaration('flex-grow', factors[0] ?? '1', fail),
        ...declaration('flex-shrink', factors[1] ?? '1', fail),
        ...declaration('flex-basis', sizes[0] ?? '0', fail)
      }
    }
    case 'flex-direction':
      return {
        row: oneOf({ row: 1, column: 0, 'column-reverse': 0, 'row-reverse': 1 }),
        reverse: Number(value.endsWith('-reverse')),
        oriented: 1
      }
    case 'flex-wrap':
      return { wrap: oneOf({ nowrap: 0, wrap: 1, 'wrap-reverse': 2 }) }
    case 'flex-flow': {
      const options = value.split(/\s+/)
      const direction = options.filter((s) => !s.includes('wrap'))
      const wrap = options.filter((s) => s.includes('wrap'))
      if (direction.length > 1 || wrap.length > 1) invalid('a direction and optional wrap')
      return {
        ...declaration('flex-direction', direction[0] || 'row', fail),
        ...declaration('flex-wrap', wrap[0] || 'nowrap', fail)
      }
    }
    case 'align-content':
    case 'justify-content':
    case 'align-items':
    case 'justify-items':
    case 'align-self':
    case 'justify-self':
    case 'place-items':
    case 'place-self':
    case 'place-content':
      return alignment(prop, value, invalid)
    case 'direction':
      return { writing: oneOf({ ltr: 2, rtl: 3 }) }
    case 'text-align':
      return { text_align: oneOf({ left: 0, start: 9, center: 1, right: 2, end: 10 }) }
    default:
      fail(`Unsupported CSS property "${prop}". See docs/styles.md for native layout options.`)
  }
}
