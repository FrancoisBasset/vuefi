// WebVTT is converted to an immutable timeline on the build host.
// Percentages are stored in hundredths and styles in one byte per glyph.
const entities = { amp: '&', lt: '<', gt: '>', nbsp: '\u00a0' }
const emphasis = { b: 1, i: 2, u: 4 }
const colors = ['white', 'lime', 'cyan', 'yellow', 'red', 'blue', 'magenta', 'black']
const aligns = { start: 0, left: 0, center: 1, right: 2, end: 2 }

function clock(value, fail) {
  const match = /^(?:(\d{2}):)?([0-5]\d):([0-5]\d)\.(\d{3})$/.exec(value)
  if (!match) fail('Use mm:ss.mmm or hh:mm:ss.mmm timestamps.')
  const [, hours = '0', minutes, seconds, millis] = match
  return ((Number(hours) * 60 + Number(minutes)) * 60 + Number(seconds)) * 1000 + Number(millis)
}

function percent(value, fail) {
  const m = /^(\d{1,3})(?:\.(\d{1,2}))?%$/.exec(value)
  if (!m || Number.parseFloat(value) > 100) fail('Use 0% to 100% with at most two decimal places.')
  return Number(m[1]) * 100 + Number((m[2] || '').padEnd(2, '0'))
}

function placement(settings, fail) {
  const seen = new Set()
  let align = 1,
    anchor,
    position,
    size = 10000,
    line = 0,
    vertical = 0,
    snap = 0
  for (const setting of settings) {
    const m = /^(align|position|size|line):([^,:]+)(?:,([^,:]+))?$/.exec(setting)
    if (!m)
      fail(
        'Use align, position, line or size for horizontal WebVTT captions. Unknown setting ' + setting + '.'
      )
    const [, key, value, edge] = m
    if (seen.has(key)) fail('Duplicate WebVTT setting ' + key + '.')
    seen.add(key)
    if (edge && (key === 'align' || key === 'size')) fail('Use a single value for ' + key + '.')
    switch (key) {
      case 'align':
        if (!Object.hasOwn(aligns, value)) fail('Use align:start, center, end, left or right.')
        align = aligns[value]
        break
      case 'position':
        position = percent(value, fail)
        if (edge && edge !== 'auto') {
          anchor = ['line-left', 'center', 'line-right'].indexOf(edge)
          if (anchor < 0) fail('Use line-left, center or line-right after a WebVTT position.')
        }
        break
      case 'size':
        size = percent(value, fail)
        if (!size) fail('Use a WebVTT size above zero.')
        break
      case 'line':
        vertical = ['start', 'center', 'end'].indexOf(edge || 'start')
        if (vertical < 0) fail('Use start, center or end after a WebVTT line.')
        if (value.endsWith('%')) {
          snap = 2
          line = percent(value, fail)
        } else {
          if (!/^-?\d{1,3}$/.test(value)) fail('Use an integer WebVTT line from -999 to 999 or a percentage.')
          snap = 1
          line = Number(value)
        }
        break
    }
  }
  position ??= align * 5000
  anchor ??= align
  const room = [10000 - position, 2 * Math.min(position, 10000 - position), position][anchor]
  if (!room) fail('No room at this WebVTT position. Choose line-left at 0% or line-right at 100%.')
  return { align, anchor, position, size: Math.min(room, size), snap, line, vertical }
}

function payload(raw, fail) {
  const voice = /^<v[ \t]+([^<>\n]+)>/.exec(raw)
  if (voice) {
    raw = raw.slice(voice[0].length).replace(/<\/v>$/, '')
    if (!voice[1].trim() || voice[1].length > 64) fail('Use a speaker name of 1..64 characters.')
  }
  const styles = [],
    stack = []
  let style = 0,
    text = ''
  // Decode entities only after tokenizing. Escaped markup stays visible.
  for (const piece of raw.split(/(<[^<>\n]*>)/)) {
    if (!piece) continue
    if (piece.startsWith('<') && piece.endsWith('>')) {
      const end = /^<\/([biuc])>$/.exec(piece)
      if (end) {
        const previous = stack.pop()
        if (!previous || previous.tag !== end[1]) fail('Check the order of WebVTT closing tags.')
        style = previous.style
        continue
      }
      const open = /^<([biu])>$/.exec(piece),
        color = /^<c\.([a-z]+)>$/.exec(piece)
      if (!open && (!color || !colors.includes(color[1])))
        fail('Use plain WebVTT text, b, i, u, c.color or a single leading voice tag.')
      if (stack.length >= 8) fail('Use at most eight nested WebVTT text styles.')
      stack.push({ tag: open ? open[1] : 'c', style })
      style = open ? style | emphasis[open[1]] : (style & 7) | (colors.indexOf(color[1]) << 3)
      continue
    }
    if (/[<>]/.test(piece)) fail('Escape angle brackets with &lt; and &gt; in WebVTT text.')
    const decoded = piece.replace(/&(amp|lt|gt|nbsp);/g, (_, name) => entities[name])
    if (text.length + decoded.length > 160) fail('Use up to 160 characters per WebVTT cue.')
    for (let i = 0; i < decoded.length; i++) styles.push(style)
    text += decoded
  }
  if (stack.length) fail('Close the WebVTT ' + stack.at(-1).tag + ' tag.')
  if (!text.trim()) fail('Provide visible WebVTT cue text.')
  return { text, ...(voice ? { voice: voice[1].trim() } : {}), ...(styles.some(Boolean) ? { styles } : {}) }
}

export function parseWebVTT(input, fail) {
  const blocks = input
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n')
    .trimEnd()
    .split(/\n(?:[ \t]*\n)+/)
  const header = blocks.shift()
  if (!/^WEBVTT(?:[ \t][^\n]*)?$/.test(header) || header.includes('-->'))
    fail('Use a WEBVTT header followed by a blank line and timed captions.')
  const cues = []
  for (const block of blocks) {
    if (/^NOTE(?:[ \t\n]|$)/.test(block)) continue
    const lines = block.split('\n')
    const error = (message) => fail('WebVTT cue ' + (cues.length + 1) + ' · ' + message)
    const id = lines[0].includes('-->') ? '' : lines.shift().trim()
    if (id.length > 64) error('Use up to 64 characters in a cue identifier.')
    const timing = lines
      .shift()
      ?.trim()
      .split(/[ \t]+/)
    if (!timing || timing.length < 3 || timing[1] !== '-->') error('Expected a timestamp range.')
    const start = clock(timing[0], error),
      end = clock(timing[2], error)
    if (start < (cues.at(-1)?.start || 0) || start >= end)
      error('Use ordered WebVTT start times and a later end time.')
    if (!lines.length || lines.length > 3) error('Use one to three lines of WebVTT text.')
    const data = payload(lines.map((l) => l.trim()).join('\n'), error)
    const layout = timing.length > 3 ? placement(timing.slice(3), error) : null
    cues.push({ start, end, ...data, ...(id ? { id } : {}), ...(layout ? { layout } : {}) })
  }
  if (!cues.length || cues.length > 512) fail('Use 1..512 WebVTT cues per track.')
  return cues
}

// Intersections are resolved once here. A binary search in the firmware
// then finds the active speakers even after a reverse seek or a full loop.
export function intervals(cues, fail) {
  const times = [...new Set(cues.flatMap((cue) => [cue.start, cue.end]))].sort((a, b) => a - b)
  const result = []
  let active = [],
    next = 0
  for (let i = 0; i + 1 < times.length; i++) {
    const start = times[i]
    active = active.filter((j) => cues[j].end > start)
    while (next < cues.length && cues[next].start === start) active.push(next++)
    if (!active.length) continue
    if (active.length > 4) fail('Use at most four simultaneous WebVTT cues at ' + start + ' ms.')
    const text = active.map((j) => cues[j].text).join('\n')
    if (text.length > 255)
      fail('Keep simultaneous WebVTT cues under 256 characters including line breaks at ' + start + ' ms.')
    result.push({ start, end: times[i + 1], text, active })
  }
  return result
}
