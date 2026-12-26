import { motionDeclaration } from './motion.js'
import { parseColor } from './colors.js'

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
  const match = /^(linear|radial)-gradient\((.*)\)$/s.exec(value)
  if (!match) fail('Expected linear-gradient() or radial-gradient().')
  const entries = parts(match[2], /,/),
    radial = match[1] === 'radial'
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
  if (radial) {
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
    radial: Number(radial),
    dx: Math.round(Math.sin(angle) * 1024),
    dy: Math.round(-Math.cos(angle) * 1024),
    stops
  }
}
function columns(value, fail) {
  const repeat = /^repeat\(\s*(\d+|auto-fit|auto-fill)\s*,\s*(.*?)\s*\)$/.exec(value)
  let min = 0,
    tracks
  if (repeat) {
    const range = /^minmax\(\s*(\d+)(?:px)?\s*,\s*1fr\s*\)$/.exec(repeat[2])
    if (range) min = Number(range[1])
    if (repeat[1].startsWith('auto-')) {
      if (!min || min > 8192) fail('Use auto-fit with minmax(100px, 1fr) or another positive minimum.')
      return { type: 'grid', auto: repeat[1] === 'auto-fit' ? 1 : 2, min, tracks: [] }
    }
    const n = Number(repeat[1])
    if (n < 1 || n > 32 || min > 8192) fail('Use one to 32 grid columns with minimum at most 8192px.')
    tracks = Array(n).fill(range ? '1fr' : repeat[2])
  } else tracks = value.split(/\s+/)
  if (!tracks.length || tracks.length > 32) fail('Use one to 32 columns.')
  return {
    type: 'grid',
    min,
    auto: 0,
    tracks: tracks.map((t) => {
      if (t === 'auto') return -1
      if (/^[1-9]\d?fr$/.test(t)) return -parseInt(t)
      if (/^[1-9]\d{0,3}px$/.test(t) && parseInt(t) <= 8192) return parseInt(t)
      fail('Use px or whole fr tracks, or repeat(3, 1fr).')
    })
  }
}
export function declaration(prop, raw, fail) {
  const value = raw.trim().toLowerCase()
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
    const rgba = parseColor(rawValue, fail),
      alpha = rgba >>> 24
    return { [field]: field === 'bg' && !alpha ? 0x1000000 : rgba & 0xffffff, [field + '_alpha']: alpha }
  }
  function dim(text, allowAuto) {
    if (allowAuto && text === 'auto') return 0
    if (text === '0%') return 'DIM_ZERO'
    const calc =
      /^calc\(\s*(\d{1,3}(?:\.\d+)?(?:%|px|rem|em|vh|vw))\s*([-+])\s*(\d{1,4}(?:\.\d+)?(?:px|rem|em|vh|vw))\s*\)$/.exec(
        text
      )
    if (calc) {
      const percent = calc[1].endsWith('%')
      if (percent && !/^(?:\d{1,2}|100)%$/.test(calc[1])) invalid('a whole percentage up to 100%')
      return {
        type: 'calc',
        percent: percent ? parseInt(calc[1]) : 0,
        a: percent ? 0 : px(calc[1], 8192),
        op: calc[2],
        b: px(calc[3], 8192)
      }
    }
    if (/^(?:[1-9]\d?|100)%$/.test(text)) return -parseInt(text)
    const viewport = /^(\d+(?:\.\d+)?)(vw|vh)$/.exec(text)
    if (viewport && Number(viewport[1]) <= 100)
      return `max_i(1,sys.${viewport[2] === 'vw' ? 'width' : 'height'}*${Math.round(Number(viewport[1]) * 100)}/10000)`
    return px(text, 8192) || 'DIM_ZERO'
  }
  const align = { start: 0, 'flex-start': 0, center: 1, end: 2, 'flex-end': 2 }
  const padding = { top: 'py', right: 'pr', bottom: 'pb', left: 'px' }
  const margin = { top: 'mt', right: 'mr', bottom: 'mb', left: 'ml' }
  if (prop === 'margin' || prop === 'padding') {
    const values = value.split(/\s+/)
    if (values.length > 4) invalid('one to four lengths')
    const [top, right = top, bottom = top, left = right] = values
    const fields = {}
    for (const [side, v] of Object.entries({ top, right, bottom, left }))
      Object.assign(fields, declaration(prop + '-' + side, v, fail))
    return fields
  }
  const side = /^(padding|margin)-(top|bottom|right|left)$/.exec(prop)
  if (side) {
    if (side[1] === 'padding') return { [padding[side[2]]]: px() }
    return { [margin[side[2]]]: value === 'auto' ? 'MARGIN_AUTO' : px(value, 4096, -4096) }
  }
  if (['left', 'right', 'top', 'bottom'].includes(prop)) {
    if (value === 'auto') return { [prop]: 'INSET_AUTO' }
    if (/^-?\d{1,3}%$/.test(value)) return { [prop]: 100000 + parseInt(value) }
    return { [prop]: px(value, 8192, -8192) }
  }
  switch (prop) {
    case 'background':
    case 'background-image': {
      const url = /^url\(\s*(['"]?)([^'"]+?)\1\s*\)$/i.exec(raw.trim())
      if (url) return { gradient: 0, wallpaper: { type: 'image', path: url[2] } }
      if (value.includes('gradient(')) return { gradient: gradient(value, fail), wallpaper: 0 }
      if (value === 'none')
        return { ...(prop === 'background' ? color('bg', 'transparent') : {}), gradient: 0, wallpaper: 0 }
      if (prop === 'background-image') invalid('a gradient or a local url()')
      return { ...color('bg'), gradient: 0, wallpaper: 0 }
    }
    case 'background-color':
      return color('bg')
    case 'color':
      return color('color')
    case 'border-color':
      return color('stroke')
    case 'outline-color': {
      if (value === 'transparent') return { outline_width: 0 }
      const rgb = parseColor(value, fail)
      if (rgb >>> 24 !== 255) invalid('an opaque color')
      return { outline_color: rgb & 0xffffff }
    }
    case 'border':
    case 'outline': {
      const field = prop === 'border' ? 'border' : 'outline_width'
      if (['none', '0', '0px'].includes(value)) return { [field]: 0 }
      const [width, style, ink, ...rest] = parts(value, /\s/)
      if (style !== 'solid' || rest.length) invalid('1px solid #123456')
      return { [field]: px(width, 32), ...(ink ? declaration(prop + '-color', ink, fail) : {}) }
    }
    case 'border-style':
      if (value === 'none') return { border: 0 }
      if (value !== 'solid') invalid('solid or none')
      return {}
    case 'outline-width':
      return { outline_width: px(value, 16) }
    case 'border-width':
      return { border: px(value, 32) }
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
      return value === 'collapse'
        ? { border_spacing_x: 0, border_spacing_y: 0 }
        : value === 'separate'
          ? {}
          : invalid('collapse or separate')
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
    case 'text-shadow': {
      const key = prop === 'text-shadow' ? 'text_shadow' : 'shadow'
      if (value === 'none') return { [key]: 0 }
      const values = parts(value, /\s/)
      if (values.length < 3 || values.length > 5 || (key === 'text_shadow' && values.length > 3))
        invalid(key === 'shadow' ? 'x y [blur [spread]] color' : 'x y color')
      const ink = parseColor(values.pop(), fail)
      return {
        [key]: ink,
        [key + '_x']: px(values[0], 512, -512),
        [key + '_y']: px(values[1], 512, -512),
        ...(key === 'shadow'
          ? { blur: px(values[2] || '0', 128), spread: px(values[3] || '0', 128, -128) }
          : {})
      }
    }
    case 'transform':
    case 'filter':
    case 'transition':
    case 'animation':
      return motionDeclaration(prop, value, fail)
    case 'animation-play-state':
      return { paused: oneOf({ running: 0, paused: 1 }) }
    case 'transform-origin': {
      const [x, y = 'center', ...extra] = value.split(/\s+/)
      function origin(v, first) {
        if (v === 'center') return 500
        if (v === (first ? 'left' : 'top')) return 0
        if (v === (first ? 'right' : 'bottom')) return 1000
        if (v.endsWith('%')) return Math.round(10 * number(v.slice(0, -1), 0, 100))
        invalid('a pair of percentages or horizontal and vertical keywords')
      }
      if (extra.length) invalid('two coordinates')
      return { origin_x: origin(x, true), origin_y: origin(y, false) }
    }
    case 'opacity':
      return {
        opacity: Math.round(
          255 * (value.endsWith('%') ? number(value.slice(0, -1), 0, 100) / 100 : number(value, 0, 1))
        )
      }
    case 'gap': {
      const [row, col = row, ...extra] = value.split(/\s+/)
      if (extra.length) invalid('one or two lengths')
      return { row_gap: px(row), col_gap: px(col) }
    }
    case 'row-gap':
      return { row_gap: px() }
    case 'column-gap':
      return { col_gap: px() }
    case 'letter-spacing':
      return { spacing: px(value, 24) }
    case 'font-size':
      return { size: px(value, 96, 10) }
    case 'font-family': {
      const names = value.replace(/['"]/g, '').split(/\s*,\s*/)
      return { family: { type: 'family', names } }
    }
    case 'font-style':
      return { italic: oneOf({ normal: 0, italic: 1, oblique: 1 }) }
    case 'text-decoration':
    case 'text-decoration-line':
      return { decoration: oneOf({ none: 0, underline: 1, 'line-through': 2, overline: 3 }) }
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
      return { layout: oneOf({ flex: 1, block: 1, inline: 2, 'inline-block': 2, grid: 3, none: 4 }) }
    case 'position':
      return { position: oneOf({ static: 0, relative: 1, absolute: 2, fixed: 3, sticky: 4 }) }
    case 'z-index':
      return { z: value === 'auto' ? 0 : Math.trunc(number(value, -32768, 32767)) }
    case 'overflow':
    case 'overflow-y':
      return { overflow: oneOf({ visible: 0, hidden: 1, clip: 1, auto: 2, scroll: 2 }) }
    case 'visibility':
      return { invisible: oneOf({ visible: 0, hidden: 1 }) }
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
        none: 10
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
      oneOf({ 'border-box': 1 })
      return {}
    case 'grid-template-columns':
      return { grid: columns(value, fail) }
    case 'grid-column':
    case 'grid-column-end': {
      const m = /^span\s+(\d+)$/.exec(value)
      if (!m) invalid('span followed by a column count')
      return { span: number(m[1], 1, 32) }
    }
    case 'grid-auto-rows':
      return { row_height: value === 'auto' ? 0 : px(value, 8192, 1) }
    case 'flex-basis':
      return { basis: dim(value, true) }
    case 'order':
      return { order: Math.trunc(number(value, -32768, 32767)) }
    case 'flex-shrink':
      return { shrink: Math.trunc(number(value, 0, 99)) }
    case 'flex-grow':
      return { grow: Math.trunc(number(value, 0, 99)) }
    case 'flex': {
      if (value === 'none') return { grow: 0, shrink: 0, basis: 0 }
      if (value === 'initial') return { grow: 0, shrink: 1, basis: 0 }
      if (value === 'auto') return { grow: 1, shrink: 1, basis: 'BASIS_AUTO' }
      const m = /^(\d{1,2})(?:\s+(\d{1,2}))?(?:\s+(.+))?$/.exec(value)
      if (!m) invalid('a weight from 0 to 99, optionally shrink and basis')
      return {
        grow: Number(m[1]),
        shrink: Number(m[2] ?? 1),
        basis: m[3] === 'auto' ? 'BASIS_AUTO' : dim(m[3] || '0', false)
      }
    }
    case 'flex-direction':
      return {
        row: oneOf({ row: 1, column: 0, 'column-reverse': 0, 'row-reverse': 1 }),
        reverse: Number(value.endsWith('-reverse')),
        oriented: 1
      }
    case 'flex-wrap':
      return { wrap: oneOf({ nowrap: 0, wrap: 1 }) }
    case 'flex-flow': {
      const [direction, wrap = 'nowrap', ...extra] = value.split(/\s+/)
      if (extra.length) invalid('a direction and optional wrap')
      return { ...declaration('flex-direction', direction, fail), ...declaration('flex-wrap', wrap, fail) }
    }
    case 'align-content':
      return {
        content_align: oneOf({
          ...align,
          stretch: 3,
          'space-between': 4,
          'space-around': 6,
          'space-evenly': 7
        })
      }
    case 'place-items': {
      const [a, b = a, ...extra] = value.split(/\s+/)
      if (extra.length) invalid('one or two alignment values')
      return { ...declaration('align-items', a, fail), ...declaration('justify-items', b, fail) }
    }
    case 'justify-self':
      return { justify_self: oneOf({ ...align, stretch: 3, auto: 5 }) }
    case 'justify-items':
      return { justify_items: oneOf({ ...align, stretch: 3 }) }
    case 'align-items':
      return { align: oneOf({ ...align, stretch: 3 }) }
    case 'align-self':
      return { self: oneOf({ ...align, stretch: 3, auto: 5 }) }
    case 'justify-content':
      return { justify: oneOf({ ...align, 'space-between': 4, 'space-around': 6, 'space-evenly': 7 }) }
    case 'text-align':
      return { text_align: oneOf({ left: 0, start: 0, center: 1, right: 2, end: 2 }) }
    default:
      fail(`Unsupported CSS property "${prop}". See docs/styles.md for native layout options.`)
  }
}
