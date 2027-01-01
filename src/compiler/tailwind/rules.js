// Consume the CSS emitted by Tailwind. A generated selector can be wrapped
// in several media queries, or itself contain nested rules (e.g. container).
import postcss from 'postcss'
import { registerSelector } from '../selectors.js'
import { mediaQuery } from '../images.js'
import { utilityValues, localProperties } from './values.js'

function activeQuery(raw, fail) {
  const match = /^\((width|height)\s*(>=|<=|>|<)\s*([\d.]+)(rem|em|px)\)$/.exec(raw)
  if (match) {
    const [, axis, op, n, unit] = match
    const px = Number(n) * (unit === 'px' ? 1 : 16)
    if (!Number.isFinite(px) || px > 65535) fail('Use a breakpoint within 65535px.')
    // Coordinates in a framebuffer are integers. Round in the correct
    // direction even for a fractional custom breakpoint.
    const bound = op === '<' || op === '>=' ? Math.ceil(px) : Math.floor(px)
    return '(sys.' + axis + op + bound + ')'
  }
  return mediaQuery(raw, fail)
}

function flatten(nodes, emit, fail, selector = '', media = []) {
  let group = []
  function flush() {
    if (!group.length) return
    emit(selector, media, group)
    group = []
  }
  for (const node of nodes) {
    if (node.type === 'comment') continue
    if (node.type === 'decl') {
      group.push(node)
      continue
    }
    flush()
    if (node.type === 'rule') {
      const nested = selector
        ? node.selector.includes('&')
          ? node.selector.replaceAll('&', () => selector)
          : selector + ' ' + node.selector
        : node.selector
      flatten(node.nodes, emit, fail, nested, media)
    } else if (node.name === 'media') flatten(node.nodes, emit, fail, selector, [...media, node.params])
    else if (
      node.name === 'supports' &&
      /^(?:\(color: color-mix|\(background-image: (?:linear|radial)-gradient)/.test(node.params)
    ) {
      // Prefer Tailwind's sRGB fallback. The firmware interpolates in sRGB.
      continue
    } else fail('Unsupported Tailwind rule @' + node.name + ' ' + node.params + '. Use a native variant.')
  }
  flush()
}

// Hide escaped class names from the ordinary selector parser. This keeps
// colons, spaces in hex escapes (2xl), dots and brackets in a single token.
const classPattern = /\.((?:\\(?:[a-fA-F0-9]{1,6}\s?|.)|[\w\u0080-\uFFFF-])+)/g
function unescapeName(name) {
  return name.replace(/\\(?:([a-fA-F0-9]{1,6})\s?|(.))/g, (_, hex, literal) =>
    hex ? String.fromCodePoint(parseInt(hex, 16)) : literal
  )
}
function unwrap(raw) {
  // Tailwind wraps group/peer and space utilities in :is() / :where().
  // The native matcher already understands descendant and sibling chains.
  if (!/^:(?:is|where)\(/.test(raw)) return raw
  let depth = 0
  for (let i = raw.indexOf('('); i < raw.length; i++) {
    if (raw[i] === '(') depth++
    if (raw[i] === ')' && --depth === 0) {
      const inner = raw.slice(raw.indexOf('(') + 1, i)
      if (!inner.includes(',')) return inner + raw.slice(i + 1)
      break
    }
  }
  return raw
}
function condition(build, media, fail) {
  let dark = false,
    motion
  const queries = []
  for (const test of media) {
    if (test === '(hover: hover)') continue
    if (test === '(forced-colors: active)') {
      queries.push('0')
      continue
    }
    if (/^\(prefers-reduced-motion: (?:no-preference|reduce)\)$/.test(test)) {
      build.motionQuery = true
      motion = test === '(prefers-reduced-motion: reduce)'
      continue
    }
    if (test === '(prefers-color-scheme: dark)') {
      dark = build.dark = true
      continue
    }
    queries.push(activeQuery(test, fail))
  }
  return { query: queries.join('&&'), dark, motion }
}

function initial(raw) {
  return raw == null ? null : [{ when: '1', raw }]
}
export function readUtilities(build, styles, css) {
  const output = postcss.parse(css, { from: undefined })
  const frames = [],
    rules = [],
    found = new Set()
  build.theme = new Map()
  build.properties = new Map(localProperties.map((name) => [name, null]))
  for (const n of output.nodes) {
    if (n.type === 'comment') continue
    if (n.type === 'atrule') {
      if (n.name === 'layer' && n.params === 'properties') continue
      if (n.name === 'property') {
        const value = n.nodes.find((d) => d.prop === 'initial-value')?.value
        if (n.nodes.some((d) => d.prop === 'inherits' && d.value === 'false'))
          build.properties.set(n.params, initial(value))
        continue
      }
      if (n.name === 'keyframes') {
        frames.push(n)
        continue
      }
    }
    if (n.type === 'rule' && n.selector === ':root, :host') {
      for (const d of n.nodes) if (d.type === 'decl') build.theme.set(d.prop, initial(d.value))
      continue
    }
    const applied = styles.apply.get(n.selector)
    if (applied) {
      const { node, source, error } = applied
      node.applied = []
      flatten(
        n.nodes,
        (sel, media, decls) => {
          const values = utilityValues(decls, error)
          for (const target of node.parent.selectors) {
            const raw = unwrap(sel.replaceAll('&', () => target))
            const selector = registerSelector(raw, source, build, error, new Map())
            node.applied.push({ ...selector, ...condition(build, media, error), values })
          }
        },
        error,
        '&'
      )
      continue
    }
    flatten(
      [n],
      (raw, media, decls) => {
        const aliases = new Map()
        const masked = raw.replace(classPattern, (_, name) => {
          const alias = 'tw' + aliases.size
          aliases.set(alias, unescapeName(name))
          return '.' + alias
        })
        // In an arbitrary variant the selector may name another candidate
        // (e.g. [&_.child]:p-2 and child). Pick the utility, not its target.
        const options = [...aliases.values()].filter(
          (k) => styles.names.has(k) && !/^(?:group|peer)(?:\/|$)/.test(k)
        )
        const name = options.find((k) => k.includes(':')) ?? options[0]
        if (!name) styles.error('Could not associate a generated selector with a template class: ' + raw)
        found.add(name)
        for (const selector of postcss.list.comma(masked))
          rules.push({ name, aliases, selector: unwrap(selector), decls, media })
      },
      styles.error
    )
  }
  return { found, rules, frames }
}

export function matchUtilities(build, source, sheet) {
  const utilities = []
  for (const [order, { name, aliases, selector, media, decls }] of sheet.rules.entries()) {
    const at = source.candidates.get(name)
    if (!at) continue
    const fail = (m) => at('Tailwind "' + name + '" · ' + m)
    const parts = registerSelector(selector, source, build, fail, aliases)
    utilities.push({ ...parts, ...condition(build, media, fail), order, values: utilityValues(decls, fail) })
  }
  return utilities
}
