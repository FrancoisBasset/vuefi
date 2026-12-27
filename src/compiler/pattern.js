// Input patterns are full matches. The compiler constructs an epsilon NFA,
// then determinises it over disjoint Unicode ranges. The EFI only searches
// read-only tables, without recursion, allocation or backtracking.
const space = [
  [9, 13],
  [32, 32],
  [160, 160],
  [5760, 5760],
  [8192, 8202],
  [8232, 8233],
  [8239, 8239],
  [8287, 8287],
  [12288, 12288],
  [65279, 65279]
]
const classes = {
  d: [[48, 57]],
  w: [
    [48, 57],
    [65, 90],
    [95, 95],
    [97, 122]
  ],
  s: space
}
const complement = (items) => {
  const ranges = []
  let first = 0
  for (const [lo, hi] of [...items].sort(([a], [b]) => a - b)) {
    if (lo > first) ranges.push([first, lo - 1])
    first = Math.max(first, hi + 1)
  }
  if (first <= 0x10ffff) ranges.push([first, 0x10ffff])
  return ranges
}
const dot = complement([
  [10, 10],
  [13, 13],
  [8232, 8233]
])
const single = (c) => [[c.codePointAt(0), c.codePointAt(0)]]

function parse(source) {
  let i = 0
  const fail = (why) => {
    throw new Error(`Pattern at position ${i + 1}: ${why}`)
  }
  if (source.length > 512) fail('Use up to 512 characters.')
  if (/[\ud800-\udfff]/u.test(source)) fail('Use complete Unicode characters.')
  const take = (char) => source[i] === char && ++i
  function symbol() {
    if (i === source.length) fail('Expected a character.')
    if (!take('\\')) {
      const cp = source.codePointAt(i)
      i += cp > 65535 ? 2 : 1
      return [[cp, cp]]
    }
    const c = source[i++]
    if (!c) fail('Incomplete escape.')
    if (c === 'u') {
      const escape = /^(?:\{([a-fA-F0-9]{1,6})\}|([a-fA-F0-9]{4}))/.exec(source.slice(i))
      if (!escape) fail('Expected a Unicode escape such as \\u{1F680}.')
      const cp = Number.parseInt(escape[1] ?? escape[2], 16)
      if (cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff))
        fail('Use one complete Unicode code point per escape.')
      i += escape[0].length
      return [[cp, cp]]
    }
    const set = classes[c.toLowerCase()]
    if (set) return c === c.toLowerCase() ? set : complement(set)
    if ('nrtfv'.includes(c)) return single('\n\r\t\f\v'['nrtfv'.indexOf(c)])
    if ('^$\\.*+?()[]{}|/-'.includes(c)) return single(c)
    fail('Unsupported escape. Try \\d, \\s, \\w or an escaped punctuation mark.')
  }
  function bracket() {
    const invert = take('^')
    const ranges = []
    while (i < source.length && source[i] !== ']') {
      if (source[i] === '[' || source.startsWith('&&', i) || source.startsWith('--', i))
        fail('Use plain ranges without nesting, intersections or subtraction.')
      const left = symbol()
      if (source[i] === '-' && source[i + 1] !== ']') {
        i++
        const right = symbol()
        const lo = left[0][0],
          hi = right[0][0]
        if (left.length !== 1 || left[0][1] !== lo || right.length !== 1 || right[0][1] !== hi || hi < lo)
          fail('Expected a range such as A-Z.')
        ranges.push([lo, hi])
      } else ranges.push(...left)
    }
    if (!take(']') || !ranges.length) fail('Expected a non-empty character class ending in ].')
    return invert ? complement(ranges) : ranges
  }
  function repeat(term) {
    if (take('*')) return { term, min: 0, max: Infinity }
    if (take('+')) return { term, min: 1, max: Infinity }
    if (take('?')) return { term, min: 0, max: 1 }
    if (!take('{')) return term
    const m = /^(\d+)(?:,(\d*))?}/.exec(source.slice(i))
    if (!m) fail('Use {n}, {min,max} or {min,}.')
    const min = Number(m[1])
    const max = m[2] === undefined ? min : m[2] === '' ? Infinity : Number(m[2])
    if (min > 255 || (m[2] !== '' && max > 255) || max < min) fail('Use ordered bounds from 0 to 255.')
    i += m[0].length
    return { term, min, max }
  }
  function expression(depth) {
    if (depth > 12) fail('Use at most 12 levels of groups.')
    const options = []
    do {
      const sequence = []
      while (i < source.length && !')|'.includes(source[i])) {
        if (source[i] === '$' && i === source.length - 1 && !depth) break
        let term
        if (take('(')) {
          if (take('?') && !take(':')) fail('Use (...) or (?:...). Assertions and flags are unsupported.')
          term = expression(depth + 1)
          if (!take(')')) fail('Missing closing parenthesis.')
        } else if (take('[')) term = { ranges: bracket() }
        else if (take('.')) term = { ranges: dot }
        else {
          if ('^$*+?{}]'.includes(source[i])) fail('Unexpected punctuation. Escape literal metacharacters.')
          term = { ranges: symbol() }
        }
        sequence.push(repeat(term))
      }
      options.push({ sequence })
    } while (take('|'))
    return { options }
  }
  take('^')
  const result = expression(0)
  take('$')
  if (i !== source.length) fail('Unexpected closing parenthesis.')
  return result
}

export function patternTables(source) {
  const graph = []
  // Both construction paths have explicit limits, even for nested empty
  // groups or a short pattern with exponentially many reachable states.
  let budget = 2_000_000
  function spend(amount = 1) {
    budget -= amount
    if (budget < 0 || graph.length > 2048)
      throw new Error('Pattern is too complex. Simplify the repetition or groups.')
  }
  function state() {
    spend()
    return graph.push({ skip: [], arcs: [] }) - 1
  }
  function connect(tree, from, to) {
    spend()
    if (tree.ranges) {
      for (const [lo, hi] of tree.ranges) graph[from].arcs.push({ lo, hi, to })
    } else if (tree.options) {
      for (const part of tree.options) connect(part, from, to)
    } else if (tree.sequence) {
      for (const [index, part] of tree.sequence.entries()) {
        const next = index + 1 === tree.sequence.length ? to : state()
        connect(part, from, next)
        from = next
      }
      if (!tree.sequence.length) graph[from].skip.push(to)
    } else {
      for (let k = 0; k < tree.min; k++) {
        const next = state()
        connect(tree.term, from, next)
        from = next
      }
      if (tree.max === Infinity) {
        // Keep the loop private to this branch of an alternation.
        const loop = state()
        graph[from].skip.push(loop)
        connect(tree.term, loop, loop)
        from = loop
      } else {
        for (let k = tree.min; k < tree.max; k++) {
          graph[from].skip.push(to)
          const next = state()
          connect(tree.term, from, next)
          from = next
        }
      }
      graph[from].skip.push(to)
    }
  }
  const start = state(),
    accept = state()
  connect(parse(source), start, accept)
  const known = new Map(),
    subsets = [],
    states = [],
    transitions = []
  function intern(reachable) {
    for (const id of reachable) {
      spend(1 + graph[id].skip.length)
      for (const next of graph[id].skip) reachable.add(next)
    }
    const key = [...reachable].sort((a, b) => a - b).join(',')
    if (!known.has(key)) {
      if (subsets.length >= 512) throw new Error('Pattern would require more than 512 states.')
      known.set(key, subsets.length)
      subsets.push(reachable)
    }
    return known.get(key)
  }
  intern(new Set([start]))
  for (const subset of subsets) {
    const first = transitions.length
    const arcs = [...subset].flatMap((id) => graph[id].arcs)
    const points = [...new Set(arcs.flatMap(({ lo, hi }) => [lo, hi + 1]))].sort((a, b) => a - b)
    for (let i = 1; i < points.length; i++) {
      const lo = points[i - 1],
        hi = points[i] - 1
      const reachable = new Set()
      spend(arcs.length)
      for (const arc of arcs) if (arc.lo <= lo && lo <= arc.hi) reachable.add(arc.to)
      if (!reachable.size) continue
      const dest = intern(reachable)
      const prev = transitions.at(-1)
      if (transitions.length > first && prev[1] + 1 === lo && prev[2] === dest) prev[1] = hi
      else transitions.push([lo, hi, dest])
      if (transitions.length > 8192) throw new Error('Pattern would require more than 8192 transitions.')
    }
    states.push([first, transitions.length, Number(subset.has(accept))])
  }
  return { states, transitions }
}

export function compilePattern({ build, source }, at, pattern) {
  build.patterns ??= new Map()
  if (!build.patterns.has(pattern)) {
    let tables
    try {
      tables = patternTables(pattern)
    } catch (error) {
      source.fail(at, error.message)
    }
    const id = build.id('pattern')
    const rows = (items) => items.map((row) => '{' + row.join(',') + '}').join(',') || '{0}'
    build.features.add('PATTERNS')
    build.globals.push(
      `static const PatternState ${id}_states[]={${rows(tables.states)}};`,
      `static const PatternArc ${id}_arcs[]={${rows(tables.transitions)}};`,
      `static const Pattern ${id}={${id}_states,${id}_arcs};`
    )
    build.patterns.set(pattern, '&' + id)
  }
  return build.patterns.get(pattern)
}
