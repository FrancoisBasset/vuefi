import fs from 'node:fs'
import { parse } from '@babel/parser'
import { Diagnostic } from '../source.js'
import { resolveRef, localBytes, remotePackage } from './resolve.js'
import { cachedModule, FetchModule, fillCache } from './remote.js'

// Only these package entry points have explicit native contracts. Everything
// else is compiled from its declarations, including local re-exports.
const adapters = new Map([
  ['nanoid', '5'],
  ['clsx', '2'],
  ['classnames', '2'],
  ['three', '0'],
  ['mitt', '3'],
  ['dayjs', '1'],
  ['chroma-js', '3'],
  ['date-fns', '4'],
  ['zod', '3|4']
])
const nameOf = (n) => n?.name ?? n?.value
export function importedName(n) {
  return n.type === 'ImportNamespaceSpecifier'
    ? '*'
    : n.type === 'ImportDefaultSpecifier'
      ? 'default'
      : nameOf(n.imported)
}
function invalid(unit, n, reason) {
  const at = n?.loc?.start
  throw new Error(
    unit.label +
      (at ? ':' + at.line + ':' + (at.column + 1) : '') +
      '  ' +
      reason +
      '\n  Import chain: ' +
      unit.chain.join(' → ')
  )
}
function requireSpec(n) {
  if (
    n?.type === 'CallExpression' &&
    n.callee.name === 'require' &&
    n.arguments.length === 1 &&
    n.arguments[0].type === 'StringLiteral'
  )
    return n.arguments[0].value
}
function declaration(unit, n, expose) {
  const { locals, exports } = unit
  function add(name, node) {
    if (!name) return
    const from = requireSpec(node)
    locals.set(name, from ? { from, key: 'default', cjs: true } : { node })
    if (expose) exports.set(name, { local: name })
  }
  if (n.type === 'VariableDeclaration') {
    for (const d of n.declarations) {
      if (d.id.type === 'Identifier') add(d.id.name, d.init)
      else if (d.id.type === 'ObjectPattern' && requireSpec(d.init)) {
        for (const p of d.id.properties)
          if (p.value?.type === 'Identifier')
            locals.set(p.value.name, { from: requireSpec(d.init), key: nameOf(p.key), cjs: true })
      } else unit.effect ??= d
    }
  } else if (n.type === 'FunctionDeclaration' || n.type === 'ClassDeclaration') add(n.id?.name, n)
  else if (!n.type.startsWith('TS') && n.type !== 'EmptyStatement') unit.effect ??= n
}
function commonJS(unit, expr) {
  if (expr.type !== 'AssignmentExpression' || expr.operator !== '=') return false
  const root = (n) =>
    n?.type === 'MemberExpression' &&
    !n.computed &&
    n.object.name === 'module' &&
    n.property.name === 'exports'
  const { left, right } = expr
  const all = root(left)
  if (
    !all &&
    (left.type !== 'MemberExpression' ||
      left.computed ||
      !(left.object.name === 'exports' || root(left.object)))
  )
    return false
  const key = all ? 'default' : left.property.name
  unit.exports.set(
    key,
    requireSpec(right) ? { from: requireSpec(right), key: 'default', cjs: true } : { node: right }
  )
  if (all && right.type === 'ObjectExpression') {
    for (const p of right.properties)
      if (['ObjectProperty', 'ObjectMethod'].includes(p.type) && !p.computed)
        unit.exports.set(nameOf(p.key), { node: p.value ?? p })
  }
  return true
}
function declarations(unit, code) {
  let program
  try {
    program = parse(code, {
      sourceType: 'unambiguous',
      createImportExpressions: true,
      plugins: ['typescript', 'importAttributes']
    }).program
  } catch (e) {
    invalid(unit, e.loc ? { loc: { start: e.loc } } : null, 'Module syntax error: ' + e.message)
  }
  // esm.sh splits Three into a side-effect-only core import and an ESM
  // re-export, even for the short /three URL. Recognise only the two-line
  // wrapper for the same version and target. Neither file runs on the host.
  if (unit.kind === 'cdn' && program.body.length === 2) {
    const url = new URL(unit.resolved)
    const [core, entry] = program.body
    const target =
      entry.type === 'ExportAllDeclaration' &&
      entry.source.value.match(/^\/three@(0\.\d+\.\d+)\/(es(?:\d+|next))\/three(?:\.bundle)?\.mjs$/)
    if (
      url.hostname === 'esm.sh' &&
      target &&
      ['/three', '/three@' + target[1]].includes(url.pathname) &&
      core.type === 'ImportDeclaration' &&
      !core.specifiers.length &&
      core.source.value === '/three@' + target[1] + '/' + target[2] + '/build/three.core.mjs'
    ) {
      unit.core = core.source.value
      unit.version = target[1]
      unit.native = unit.name = 'three'
    }
  }
  for (const n of program.body) {
    if (n.importKind === 'type' || n.exportKind === 'type' || n.declare) continue
    if (n.type === 'ImportDeclaration') {
      if (!n.specifiers.length) unit.effect ??= n
      for (const s of n.specifiers)
        if (s.importKind !== 'type')
          unit.locals.set(s.local.name, { from: n.source.value, key: importedName(s) })
    } else if (n.type === 'ExportAllDeclaration') unit.stars.push(n.source.value)
    else if (n.type === 'ExportDefaultDeclaration') {
      const d = n.declaration
      if (d.id) declaration(unit, d, false)
      unit.exports.set('default', { node: d })
    } else if (n.type === 'ExportNamedDeclaration') {
      if (n.declaration) declaration(unit, n.declaration, true)
      for (const s of n.specifiers) {
        if (s.exportKind === 'type') continue
        const local = nameOf(s.local) ?? '*'
        unit.exports.set(nameOf(s.exported), n.source ? { from: n.source.value, key: local } : { local })
      }
    } else if (n.type !== 'ExpressionStatement' || !commonJS(unit, n.expression)) declaration(unit, n, false)
  }
}
function jsonNode(value, depth = 0) {
  if (depth > 32) throw new Error('Use JSON with at most 32 nested levels.')
  if (Array.isArray(value))
    return { type: 'ArrayExpression', elements: value.map((x) => jsonNode(x, depth + 1)) }
  if (!value && value !== 0 && value !== '' && value !== false) return { type: 'NullLiteral' }
  if (typeof value === 'object')
    return {
      type: 'ObjectExpression',
      properties: Object.entries(value).map(([key, v]) => ({
        type: 'ObjectProperty',
        key: { type: 'StringLiteral', value: key },
        value: jsonNode(v, depth + 1)
      }))
    }
  return {
    type:
      typeof value === 'string'
        ? 'StringLiteral'
        : typeof value === 'number'
          ? 'NumericLiteral'
          : 'BooleanLiteral',
    value
  }
}

export class Modules {
  constructor(build) {
    this.build = build
    this.units = new Map()
    this.bytes = 0
    this.steps = 0
  }
  read(from, specifier, kind) {
    let ref
    try {
      ref = resolveRef(from, specifier, kind)
    } catch (error) {
      if (from.id) invalid(from, null, error.message)
      throw error
    }
    const previous = this.units.get(ref.id)
    if (previous) return previous
    const unit = {
      ...ref,
      chain: [...from.chain, ref.label],
      locals: new Map(),
      exports: new Map(),
      stars: [],
      used: new Set()
    }
    if (unit.chain.length > 64 || this.units.size >= 2048)
      throw new Error('Module graph exceeds 64 levels or 2048 files.')
    this.units.set(unit.id, unit)
    if (unit.kind === 'native') {
      unit.native = unit.name
      return unit
    }
    let bytes
    if (unit.kind === 'cdn') {
      const cached = cachedModule(this.build.root, unit.id)
      unit.resolved = cached.resolved
      if (unit.resolved !== unit.id) {
        // A redirect can select a version. Only a recognised final CDN path
        // is allowed to supply an adapter, even when the original URL was one.
        unit.adapter = false
        Object.assign(unit, remotePackage(unit.resolved))
      }
      unit.integrity = cached.sha256
      bytes = cached.bytes
    } else {
      bytes = localBytes(unit.file)
      this.build.dependencies.add(unit.file)
      if (unit.config) this.build.dependencies.add(unit.config)
    }
    unit.bytes = bytes.length
    if ((this.bytes += bytes.length) > 32 * 1024 * 1024) throw new Error('Module sources exceed 32 MiB.')
    const code = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    const location = unit.resolved ? new URL(unit.resolved).pathname : unit.file
    if (location.endsWith('.json')) {
      let data
      try {
        data = JSON.parse(code)
      } catch {
        invalid(unit, null, 'Invalid JSON module.')
      }
      unit.exports.set('default', { node: jsonNode(data) })
    } else {
      const native =
        unit.adapter &&
        adapters.has(unit.name) &&
        adapters.get(unit.name).split('|').includes(unit.version.split('.')[0])
      // Download the actual CDN modules behind any ESM wrappers. The adapter
      // replaces the implementation, so don't walk unused DOM or platform code.
      if (native) unit.native = unit.name
      if (!native || unit.kind === 'cdn') declarations(unit, code)
      if (unit.native && unit.kind === 'cdn' && !unit.sub) {
        if (unit.core) this.read(unit, unit.core)
        for (const key of new Set([
          ...unit.stars,
          ...[...unit.exports.values()].map((e) => e.from).filter(Boolean)
        ])) {
          if (key.startsWith('.') || key.startsWith('/')) this.read(unit, key)
        }
      }
    }
    return unit
  }
  follow(unit, link, depth) {
    if (link.from)
      return this.lookup(this.read(unit, link.from, link.cjs ? 'require' : 'import'), link.key, depth + 1)
    if (link.local) return this.local(unit, link.local, depth + 1)
    if (!link.node) invalid(unit, null, 'Module binding has no value.')
    return { type: 'binding', unit, node: link.node }
  }
  local(unit, key, depth = 0) {
    if (depth > 80) invalid(unit, null, 'Cyclic module alias or too many re-exports.')
    const link = unit.locals.get(key)
    if (link) return this.follow(unit, link, depth)
  }
  lookup(unit, key, depth = 0, maybe = false) {
    if (++this.steps > 100000 || depth > 80)
      invalid(unit, null, 'Cyclic re-export or too many module references.')
    if (key === '*') return { type: 'namespace', unit }
    if (unit.native) {
      unit.used.add(key)
      return { type: 'native', library: unit.native, key, unit }
    }
    if (unit.effect)
      invalid(unit, unit.effect, 'Unsupported top-level side effect. Import a pure entry point.')
    let binding
    const link = unit.exports.get(key)
    if (link) binding = this.follow(unit, link, depth)
    else if (key !== 'default') {
      for (const from of unit.stars) {
        const value = this.lookup(this.read(unit, from), key, depth + 1, true)
        if (value && binding && binding.node !== value.node)
          invalid(unit, null, 'Ambiguous export "' + key + '".')
        binding ??= value
      }
    }
    if (!binding) {
      if (maybe) return
      invalid(
        unit,
        null,
        'No static export named "' + key + '". Use a named ESM export or a literal CommonJS assignment.'
      )
    }
    unit.used.add(key)
    return binding
  }
  import(source, n) {
    return this.read(
      { file: source.filename, dir: this.build.root, kind: 'local', chain: [source.file] },
      n.source.value
    )
  }
  report() {
    return [...this.units.values()].map((u) => ({
      kind: u.kind,
      source: u.label,
      version: u.version ?? '',
      adapter: u.native || '',
      bytes: u.bytes ?? 0,
      exports: [...u.used].sort(),
      ...(u.integrity ? { sha256: u.integrity } : {})
    }))
  }
}

export function moduleIssue(ctx, node, err) {
  if (err instanceof Diagnostic) throw err
  if (err instanceof FetchModule && ctx.build.asyncModules) {
    err.source ??= ctx.source
    err.node ??= node
    throw err
  }
  ctx.source.fail(node, err.message)
}
export function importModule(ctx, n) {
  if (!n.specifiers.length) ctx.source.fail(n, 'Side-effect imports are unsupported. Import a named export.')
  const graph = ctx.build.modules
  try {
    const unit = graph.import(ctx.source, n)
    for (const s of n.specifiers) ctx.vars.set(s.local.name, { type: 'module', unit, key: importedName(s) })
  } catch (error) {
    moduleIssue(ctx, n, error)
  }
}

// Compilation is otherwise synchronous. Resume with a fresh build after a
// cache miss so imports in unreachable code never trigger a download.
export async function compileWithCDN(project, options, run) {
  let downloaded = 0
  for (let i = 0; ; i++) {
    try {
      return await run()
    } catch (e) {
      if (!(e instanceof FetchModule)) throw e
      try {
        if (i >= 96 || downloaded >= 32 * 1024 * 1024) throw new Error('Too many CDN modules in one build.')
        downloaded += await fillCache(fs.realpathSync(project), e.url, options)
      } catch (error) {
        e.source.fail(e.node, 'CDN ' + e.url + ' · ' + error.message)
      }
    }
  }
}
