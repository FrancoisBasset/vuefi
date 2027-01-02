// Resolution is data-only. Never import(), require(), launch npm, or run a
// package's loader hooks. Local packages can resolve their own nested versions.
import fs from 'node:fs'
import path from 'node:path'
import { isBuiltin } from 'node:module'
import { maxBytes, remoteURL } from './remote.js'
const suffixes = ['.mjs', '.js', '.cjs', '.ts', '.mts', '.cts', '.json']
const inside = (dir, file) => {
  const rel = path.relative(dir, file)
  return rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel)
}
function canonical(dir, file) {
  if (!inside(dir, file) || !inside(dir, fs.realpathSync(file)))
    throw new Error('Keep each module inside its package or project.')
  return fs.realpathSync(file)
}
export function localBytes(file) {
  const stat = fs.statSync(file)
  if (!stat.isFile() || stat.size > maxBytes) throw new Error('Use regular module files up to 4 MiB.')
  return fs.readFileSync(file)
}
function fileOf(dir, file) {
  if (!inside(dir, file)) throw new Error('Keep each module inside its package or project.')
  const list = [file, ...suffixes.map((x) => file + x), ...suffixes.map((x) => path.join(file, 'index' + x))]
  for (const candidate of list) {
    if (!fs.statSync(candidate, { throwIfNoEntry: false })?.isFile()) continue
    const name = canonical(dir, candidate)
    const rel = path.relative(dir, name)
    if (
      !suffixes.includes(path.extname(name)) ||
      rel.split(path.sep).some((p) => p.startsWith('.') || p === 'node_modules')
    )
      throw new Error(
        'Use a regular .js, .mjs, .cjs, .ts, .mts, .cts or .json module. Use a package name for npm.'
      )
    return name
  }
  throw new Error('Module not found: ' + path.relative(dir, file))
}
function selected(value, kind) {
  if (typeof value === 'string') return value
  if (Array.isArray(value)) {
    for (const entry of value) {
      const match = selected(entry, kind)
      if (match) return match
    }
  } else if (value && typeof value === 'object') {
    for (const [condition, target] of Object.entries(value)) {
      if (!['vuefi', kind, 'default'].includes(condition)) continue
      const match = selected(target, kind)
      if (match) return match
    }
  }
}
function exported(pkg, sub, kind) {
  const e = pkg.exports
  if (e === undefined) return sub || (kind === 'import' && pkg.module) || pkg.main || 'index.js'
  const key = sub ? './' + sub : '.'
  let target
  if (e && typeof e === 'object' && Object.keys(e).some((k) => k.startsWith('.'))) {
    if (Object.hasOwn(e, key)) target = selected(e[key], kind)
    else
      for (const pattern of Object.keys(e)
        .filter((k) => k.includes('*'))
        .sort((a, b) => b.length - a.length)) {
        const [prefix, suffix] = pattern.split('*')
        if (key.startsWith(prefix) && key.endsWith(suffix) && key.length >= prefix.length + suffix.length) {
          const part = key.slice(prefix.length, key.length - suffix.length)
          target = selected(e[pattern], kind)?.replaceAll('*', () => part)
          break
        }
      }
  } else if (!sub) target = selected(e, kind)
  if (!target?.startsWith('./'))
    throw new Error('No compatible ' + kind + ' export for ' + key + ' in ' + pkg.name + '.')
  return target
}
function packageRef(from, specifier, kind) {
  if (isBuiltin(specifier)) throw new Error('Node.js module "' + specifier + '" is unavailable in firmware.')
  const match = /^((?:@[\w-][\w.-]*\/)?[\w-][\w.-]*)(?:\/(.+))?$/.exec(specifier)
  if (!match || specifier.split('/').some((s) => s.startsWith('.') || !s))
    throw new Error('Use a local path, npm package name or HTTPS module URL.')
  const [, name, sub = ''] = match
  for (let base = path.dirname(from.file); ; base = path.dirname(base)) {
    const candidate = path.join(base, 'node_modules', name)
    const manifest = path.join(candidate, 'package.json')
    if (fs.existsSync(manifest)) {
      const dir = fs.realpathSync(candidate)
      // Resolve the package directory first for workspaces, npm link and pnpm.
      // The manifest and all of its exports must still belong to that package.
      const config = canonical(dir, path.join(dir, 'package.json'))
      let pkg
      try {
        pkg = JSON.parse(localBytes(config))
      } catch {
        throw new Error('Invalid package.json for ' + name + '.')
      }
      const entry = exported(pkg, sub, kind)
      if (typeof entry !== 'string' || path.isAbsolute(entry) || entry.includes('\\'))
        throw new Error('Invalid package entry point.')
      const file = fileOf(dir, path.resolve(dir, entry))
      const version =
        typeof pkg.version === 'string' && /^[\w.+-]{1,80}$/.test(pkg.version) ? pkg.version : '?'
      return {
        id: file,
        file,
        dir,
        config,
        name,
        version,
        sub,
        kind: 'npm',
        label: name + '@' + version + '/' + path.relative(dir, file).split(path.sep).join('/'),
        adapter: pkg.name === name && (!sub || (name === 'three' && sub === 'addons/loaders/GLTFLoader.js'))
      }
    }
    if (path.dirname(base) === base) break
  }
  throw new Error(
    'Cannot resolve "' +
      name +
      '". Import a local file with ./ or run npm install ' +
      name +
      ' in the project.'
  )
}

export function remotePackage(address) {
  const { hostname, pathname } = new URL(address)
  const file =
    hostname === 'cdn.jsdelivr.net'
      ? pathname.match(/^\/npm\/(.+)$/)?.[1]
      : ['esm.sh', 'unpkg.com'].includes(hostname)
        ? pathname.slice(1)
        : null
  const match = file?.match(/^((?:@[\w.-]+\/)?[\w.-]+)@(\d+\.\d+\.\d+)(?:\/(.*))?$/)
  if (!match) return {}
  const [, name, version, sub = ''] = match
  const loader =
    name === 'three' && ['addons/loaders/GLTFLoader.js', 'examples/jsm/loaders/GLTFLoader.js'].includes(sub)
  // An esm.sh launcher can re-export the versioned implementation.
  const direct =
    hostname === 'esm.sh' &&
    /^es(?:\d+|next)\//.test(sub) &&
    [name + '.mjs', name + '.bundle.mjs'].includes(sub.slice(sub.indexOf('/') + 1))
  return {
    name,
    version,
    sub,
    adapter:
      !sub ||
      loader ||
      direct ||
      /^(?:\+esm|(?:dist|build)\/(?:three\.module|clsx)(?:\.min)?\.[cm]?js)$/.test(sub)
  }
}

export function resolveRef(from, specifier, kind = 'import') {
  if (!specifier || specifier.length > 2048 || /[\0-\x1f\x7f\\]/.test(specifier))
    throw new Error('Invalid module specifier.')
  if (from.kind === 'cdn' || /^https?:/i.test(specifier)) {
    if (from.kind === 'npm') throw new Error('Declare CDN imports explicitly in project files.')
    if (from.kind === 'cdn' && !/^(?:https:\/\/|\.{1,2}\/|\/)/i.test(specifier))
      throw new Error('A CDN module cannot import local packages. Use an ESM CDN with URL imports.')
    const url = remoteURL(specifier, from.resolved)
    return { id: url, kind: 'cdn', label: url, ...remotePackage(url) }
  }
  if (specifier === 'vuefi/three')
    return {
      id: specifier,
      kind: 'native',
      label: specifier,
      name: 'three',
      adapter: true,
      version: 'built-in'
    }
  if (!/^\.{1,2}\//.test(specifier)) return packageRef(from, specifier, kind)
  const file = fileOf(from.dir, path.resolve(path.dirname(from.file), specifier))
  const rel = path.relative(from.dir, file).split(path.sep).join('/')
  const prefix = from.kind === 'npm' ? from.name + '@' + from.version + '/' : ''
  return {
    id: file,
    file,
    dir: from.dir,
    kind: from.kind,
    name: from.name,
    version: from.version,
    label: prefix + rel
  }
}
