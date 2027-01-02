export const pageMeta = (n) =>
  n.type === 'ExpressionStatement' &&
  n.expression.type === 'CallExpression' &&
  n.expression.callee.name === 'definePageMeta'

// Static locations get a diagnostic at their source. All locations,
// including computed strings, go through the native parser at runtime.
export function internalPath(source, at, value) {
  if (!/^(?:\/(?!\/)|[?#])/.test(value) || value.length > 1023)
    source.fail(at, 'Use an internal path beginning with /, ? or #, up to 1023 encoded characters.')
  const path = value.split(/[?#]/, 1)[0]
  const parts = path.slice(1).replace(/\/$/, '').split('/')
  let decoded
  try {
    decoded = decodeURIComponent(value)
    encodeURIComponent(decoded)
  } catch {
    source.fail(at, 'Use valid percent-encoded UTF-8 in the route URL.')
  }
  if (
    /[\u0000-\u001f\u007f]/.test(decoded) ||
    path.includes('//') ||
    parts.length > 32 ||
    parts.some((part) => ['.', '..'].includes(decodeURIComponent(part)))
  )
    source.fail(
      at,
      'Use up to 32 non-empty route segments. Dot segments and control characters are unsupported.'
    )
}

export function redirectOnly(program) {
  return program.body.some(
    (n) =>
      pageMeta(n) &&
      n.expression.arguments[0]?.properties?.some((p) => (p.key?.name ?? p.key?.value) === 'redirect')
  )
}

export function readMeta(source, params) {
  const calls = source.program.body.filter(pageMeta)
  const meta = Object.create(null)
  if (!calls.length) return meta
  const call = calls[0].expression
  if (calls.length > 1 || call.arguments.length !== 1 || call.arguments[0].type !== 'ObjectExpression')
    source.fail(call, 'Use definePageMeta({ title: "..." }) once in a page.')
  for (const p of call.arguments[0].properties) {
    const key = p.key?.name ?? p.key?.value
    if (
      p.type !== 'ObjectProperty' ||
      p.computed ||
      typeof key !== 'string' ||
      !/^[a-zA-Z_]\w*$/.test(key) ||
      key in meta
    )
      source.fail(p, 'Use unique, static property names in definePageMeta().')
    const value = p.value.value
    if (
      !['string', 'boolean'].includes(typeof value) &&
      !(Number.isInteger(value) && value >= 0 && value <= 2147483647)
    )
      source.fail(p, 'Use literal strings, booleans or positive integers in definePageMeta().')
    if (typeof value === 'string' && value.length > 1023)
      source.fail(p, 'Keep page metadata within 1023 characters.')
    meta[key] = value
  }
  if ('name' in meta && (typeof meta.name !== 'string' || !/^[\w.-]+$/.test(meta.name)))
    source.fail(call, 'Choose a non-empty route name with letters, digits, dots, underscores or hyphens.')
  if ('layout' in meta && meta.layout !== false && typeof meta.layout !== 'string')
    source.fail(call, 'Select a layout by name or use layout: false.')
  if ('redirect' in meta && (typeof meta.redirect !== 'string' || !/^\/(?!\/)/.test(meta.redirect)))
    source.fail(call, 'A redirect must be an internal path beginning with /.')
  if (meta.redirect) {
    internalPath(source, call, meta.redirect)
    for (const token of meta.redirect.split(/[?#]/, 1)[0].split('/')) {
      if (token.startsWith(':') && !params.includes(token.slice(1)))
        source.fail(call, 'Unknown redirect parameter "' + token + '". Use a parameter from this page.')
    }
    const root = source.template
    const hasView =
      root.props.length ||
      !['div', 'main'].includes(root.tag) ||
      root.children.some((c) => c.type !== 3 && (c.type !== 2 || c.content.trim()))
    if (source.program.body.length !== 1 || source.style || hasView)
      source.fail(
        call,
        'A redirect never mounts. Keep only <script setup>definePageMeta({ redirect: ... })</script> in this page.'
      )
  }
  return meta
}
