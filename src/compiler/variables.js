// Expand a finite cascade of custom properties on the host. The EFI gets
// normal typed declarations guarded by the conditions it already evaluates
// for classes, pseudo-classes and media queries. It never parses CSS text.
function parseCall(raw, start, fail) {
  let quote = '',
    depth = 1,
    comma = -1
  for (let i = start + 4; i < raw.length; i++) {
    const c = raw[i]
    if (quote) {
      if (c === quote && raw[i - 1] !== '\\') quote = ''
    } else if (c === '"' || c === "'") quote = c
    else if (c === '(') depth++
    else if (c === ',' && depth === 1 && comma < 0) comma = i
    else if (c === ')' && --depth === 0) {
      const key = raw.slice(start + 4, comma < 0 ? i : comma).trim()
      if (!/^--[\w-]+$/.test(key)) fail('Use var(--name) or var(--name, fallback).')
      return { key, end: i + 1, fallback: comma < 0 ? undefined : raw.slice(comma + 1, i).trim() }
    }
  }
  fail('Unclosed var() in CSS declaration.')
}

function decide(test, known) {
  if (test === '1') return true
  if (test === '0') return false
  if (known.has(test)) return known.get(test)
  // boundDeclaration emits matching positive and negative expressions for
  // a ternary. Recognize them as one choice, even for nested expressions.
  if (test.startsWith('!(') && test.endsWith(')') && known.has(test.slice(2, -1)))
    return !known.get(test.slice(2, -1))
  const opposite = '!(' + test + ')'
  if (known.has(opposite)) return !known.get(opposite)
}
// A quoted caption such as "var(--label)" is literal CSS text.
function variableStart(raw) {
  let quote = ''
  for (let i = 0; i < raw.length; i++) {
    const c = raw[i]
    if (c === '\\') i++
    else if (quote) {
      if (c === quote) quote = ''
    } else if (c === "'" || c === '"') quote = c
    else if (raw.startsWith('var(', i)) return i
  }
  return -1
}
function resolve(raw, vars, known, fail, chain = [], budget = { remaining: 64 }) {
  if (chain.length > 16 || raw.length > 16384) fail('CSS variable expansion is too large.')
  let result = raw
  for (let start = variableStart(result); start >= 0; start = variableStart(result)) {
    if (--budget.remaining < 0) fail('Too many var() substitutions.')
    const { key, end, fallback } = parseCall(result, start, fail)
    if (chain.includes(key)) fail('Circular CSS variable ' + key + '.')
    let value = fallback
    for (const entry of vars.get(key) || []) {
      const on = decide(entry.when, known)
      if (on === undefined) return { branch: entry.when }
      if (on) {
        value = entry.raw
        break
      }
    }
    if (value === undefined)
      fail('Unknown CSS variable ' + key + '. Declare a base value or a var() fallback.')
    const nested = resolve(value, vars, known, fail, [...chain, key], budget)
    if (nested.branch) return nested
    result = result.slice(0, start) + nested.raw + result.slice(end)
    if (result.length > 16384) fail('CSS variable expansion is too large.')
  }
  return { raw: result }
}

export function* resolveDeclarations(entries, vars) {
  for (const d of entries)
    if (d.custom) {
      if (!/^--[\w-]+$/.test(d.prop)) d.fail('Use a CSS variable name such as --accent.')
      const earlier = d.when === '1' ? [] : (vars.get(d.prop) || []).filter((e) => e.when !== d.when)
      vars.set(d.prop, [{ when: d.when, raw: d.raw }, ...earlier])
    }
  for (const d of entries) {
    if (d.custom) continue
    if (d.fields || !d.raw.includes('var(')) {
      yield d
      continue
    }
    const pending = [new Map([[d.when, true]])]
    let states = 0
    while (pending.length) {
      if (++states > 63) d.fail('Use at most 32 conditional variable combinations per CSS declaration.')
      const known = pending.pop()
      const outcome = resolve(d.raw, vars, known, d.fail)
      if (outcome.branch) {
        pending.push(new Map(known).set(outcome.branch, true), new Map(known).set(outcome.branch, false))
        continue
      }
      const guards = [...known]
        .filter(([test]) => test !== '1')
        .map(([test, ok]) => (ok ? '' : '!') + '(' + test + ')')
      yield { ...d, raw: outcome.raw, when: guards.join('&&') || '1' }
    }
  }
}
