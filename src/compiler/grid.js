// Track lists and area maps are immutable data in the EFI. Only their sizes,
// the placement cursor and the set of visible children change between frames.
const automatic = -10001
const identifier = /^[a-z_][a-z0-9_-]*$/i
function names(value, fail) {
  if (value === 'none') return 0
  const lines = []
  const quoted = /\s*(?:"([^"]+)"|'([^']+)')\s*/gy
  while (quoted.lastIndex < value.length) {
    const m = quoted.exec(value)
    if (!m) fail('Use a quoted string per row in grid-template-areas.')
    const row = (m[1] || m[2]).trim().split(/\s+/)
    if (row.length > 32 || lines.length === 32 || (lines.length && row.length !== lines[0].length))
      fail('Use a rectangle of at most 32 × 32 cells in grid-template-areas.')
    lines.push(row)
  }
  const areas = new Map()
  for (const [y, line] of lines.entries()) {
    for (const [x, name] of line.entries()) {
      if (/^\.+$/.test(name)) continue
      if (!identifier.test(name) || name === 'auto' || name === 'span')
        fail('Use grid names such as "header", or a dot for an empty cell.')
      const rect = areas.get(name) || { name, x, y, w: 1, h: 1, cells: 0 }
      rect.x = Math.min(rect.x, x)
      rect.w = Math.max(rect.w, x - rect.x + 1)
      rect.h = y - rect.y + 1
      rect.cells++
      areas.set(name, rect)
    }
  }
  for (const { name, x, y, w, h, cells } of areas.values()) {
    if (
      w * h !== cells ||
      !lines.slice(y, y + h).every((line) => line.slice(x, x + w).every((s) => s === name))
    )
      fail(`The grid area "${name}" must be rectangular.`)
  }
  return { type: 'grid-areas', w: lines[0].length, h: lines.length, areas: [...areas.values()] }
}

function trackList(value, fail, parts, fit) {
  // 0..8192 = pixels, -1..-10000 = hundredths of a percent. Relative
  // lengths use unit-specific ranges so the same list works at all sizes.
  function length(s) {
    if (s === 'auto') return automatic
    if (s === 'min-content') return 'TRACK_MIN'
    if (s === 'max-content') return 'TRACK_MAX'
    if (s === '0') return 0
    const m = /^(\d+(?:\.\d+)?|\.\d+)(px|%|rem|em|vw|vh)$/.exec(s)
    if (m) {
      const n = Number(m[1])
      switch (m[2]) {
        case 'px':
          if (n <= 8192) return Math.round(n)
          break
        case 'rem':
          if (n <= 512) return Math.round(16 * n)
          break
        case 'em':
          if (n <= 256) return -1000000 - Math.round(1000 * n)
          break
        case 'vw':
        case 'vh':
        case '%':
          if (n <= 100) return (m[2] === '%' ? 0 : m[2] === 'vw' ? -20000 : -40000) - Math.round(n * 100)
      }
    }
    fail(`Invalid grid length "${s}". Use px, rem, em, %, vw, vh, auto, min-content, max-content or fr.`)
  }
  function track(s) {
    const fit = /^fit-content\(\s*([^,\s]+)\s*\)$/.exec(s)
    if (fit) {
      const limit = length(fit[1])
      if (typeof limit !== 'number' || limit === automatic)
        fail('Expected a non-negative length or percentage in a grid fit-content().')
      return ['TRACK_FIT', limit, 0]
    }
    const range = /^minmax\(\s*([^,\s]+)\s*,\s*([^,\s]+)\s*\)$/.exec(s)
    const max = range ? range[2] : s
    if (/^(?:\d+(?:\.\d+)?|\.\d+)fr$/.test(max)) {
      const weight = Math.round(parseFloat(max) * 1000)
      if (!weight || weight > 999000) fail('Use a grid weight from 0.001fr to 999fr.')
      return [range ? length(range[1]) : 0, automatic, weight]
    }
    const to = length(max)
    return [range ? length(range[1]) : to, to, 0]
  }
  const tracks = []
  if (value === 'none') return 0
  for (const spec of parts(value, /\s/)) {
    const repeat = /^repeat\(\s*(\d+|auto-fit|auto-fill)\s*,\s*(.*?)\s*\)$/s.exec(spec)
    if (repeat && repeat[1].startsWith('auto-')) {
      const [min, , weight] = track(repeat[2])
      if (!fit || value !== spec || typeof min !== 'number' || min <= 0 || !weight)
        fail('Use repeat(auto-fit, minmax(100px, 1fr)) as the column list, with a positive pixel minimum.')
      return { type: 'grid', auto: repeat[1] === 'auto-fit' ? 1 : 2, tracks: [[min, automatic, weight]] }
    }
    const part = repeat ? parts(repeat[2], /\s/).map(track) : [track(spec)]
    const n = repeat ? Number(repeat[1]) : 1
    if (n < 1 || !part.length || tracks.length + n * part.length > 32)
      fail('Use one to 32 grid tracks per axis.')
    for (let i = 0; i < n; i++) tracks.push(...part)
  }
  if (!tracks.length) fail('Use one to 32 grid tracks per axis.')
  return { type: 'grid', auto: 0, tracks }
}

export function gridDeclaration(prop, value, fail, parts) {
  function line(text) {
    if (text === 'auto') return 0
    if (/^-?[1-9]\d?$/.test(text) && Math.abs(Number(text)) <= 33) return Number(text)
    const m = /^span\s+([1-9]\d?)$/.exec(text)
    if (m && Number(m[1]) <= 32) return 64 + Number(m[1])
    fail(`Invalid ${prop} line "${text}". Use auto, 1..33, a negative line, or span 1..32.`)
  }
  function axis(key, a = 'auto', b = 'auto') {
    const start = line(a),
      end = line(b)
    if (start > 64 && end > 64) fail(`Use span on just one side of ${prop}.`)
    return { [key + '_start']: start, [key + '_end']: end }
  }
  const sides = value.split('/').map((s) => s.trim())
  switch (prop) {
    case 'grid-template-areas':
      return { areas: names(value, fail) }
    case 'grid-template':
      if (value === 'none') return { grid: 0, grid_rows: 0, areas: 0 }
      if (sides.length !== 2) fail('Use grid-template: <row tracks> / <column tracks>.')
      return {
        grid_rows: trackList(sides[0], fail, parts, false),
        grid: trackList(sides[1], fail, parts, true),
        areas: 0
      }
    case 'grid-template-columns':
      return { grid: trackList(value, fail, parts, true) }
    case 'grid-template-rows':
      return { grid_rows: trackList(value, fail, parts, false) }
    case 'grid-auto-rows':
    case 'grid-auto-columns':
      if (value === 'none') fail('Use auto or one or more track sizes.')
      return {
        [prop === 'grid-auto-rows' ? 'auto_rows' : 'auto_columns']: trackList(value, fail, parts, false)
      }
    case 'grid-auto-flow': {
      const keywords = value.split(/\s+/)
      const dense = keywords.includes('dense')
      const by = keywords.filter((s) => s !== 'dense')
      if (
        keywords.length !== by.length + Number(dense) ||
        by.length > 1 ||
        (by.length && !['row', 'column'].includes(by[0]))
      )
        fail('Use grid-auto-flow: row or column with optional dense.')
      return { grid_flow: Number(by[0] === 'column') + 2 * Number(dense) }
    }
    case 'grid-area':
      if (identifier.test(value) && value !== 'auto' && value !== 'span')
        return { grid_name: { type: 'grid-name', name: value }, ...axis('gr'), ...axis('gc') }
      if (sides.length > 4) fail('Use a grid name or row / column / row end / column end.')
      return { grid_name: 0, ...axis('gr', sides[0], sides[2]), ...axis('gc', sides[1], sides[3]) }
    case 'grid-column':
    case 'grid-row':
      if (sides.length > 2) fail(`Use ${prop}: start / end.`)
      return axis(prop === 'grid-row' ? 'gr' : 'gc', ...sides)
    case 'grid-column-start':
    case 'grid-row-start':
    case 'grid-column-end':
    case 'grid-row-end':
      return { [(prop.startsWith('grid-row') ? 'gr_' : 'gc_') + prop.split('-')[2]]: line(value) }
    default:
      fail(`Unsupported CSS property "${prop}". See docs/styles.md for grid options.`)
  }
}
