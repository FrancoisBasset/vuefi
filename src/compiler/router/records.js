import fs from 'node:fs'
import path from 'node:path'
import { projectFile } from '../source.js'
import { readMeta } from './meta.js'

export const isOutlet = (tag) => tag === 'RouterView' || tag === 'router-view'
export const isLink = (tag) => tag === 'RouterLink' || tag === 'router-link'

function files(root, directory) {
  const result = []
  function scan(dir, depth) {
    if (depth > 32) throw new Error('Use at most 32 levels in ' + directory + '/.')
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name.startsWith('.') || entry.name === 'node_modules') continue
      const file = path.join(dir, entry.name)
      if (entry.isSymbolicLink())
        throw new Error('Use local files, not symbolic links in ' + directory + '/.')
      if (entry.isDirectory()) scan(file, depth + 1)
      else if (entry.isFile() && entry.name.endsWith('.vue')) {
        result.push(projectFile(root, file))
        if (result.length > 256) throw new Error('Use at most 256 Vue files in ' + directory + '/.')
      }
    }
  }
  const folder = path.join(root, directory)
  if (fs.existsSync(folder)) {
    if (!fs.lstatSync(folder).isDirectory()) throw new Error('Use a local directory for ' + directory + '/.')
    scan(folder, 0)
  }
  return result.sort()
}

function segment(source, token, last) {
  if (/^[\p{L}\p{N}_-][\p{L}\p{N}_.-]*$/u.test(token)) return { kind: 0, name: token }
  const double = token.startsWith('[[') && token.endsWith(']]')
  const dynamic = /^\[(\.\.\.)?([a-zA-Z_]\w*)\]$/.exec(double ? token.slice(1, -1) : token)
  if (!dynamic) source.fail(null, 'Use a static file name, [id], [[id]] or [...path] in pages/.')
  if (dynamic[1] && !last) source.fail(null, 'A catch-all [...path] must be the final segment.')
  return { kind: dynamic[1] ? 3 : double ? 2 : 1, name: dynamic[2] }
}

function hasOutlet(el) {
  return isOutlet(el.tag) || el.children.some((c) => c.type === 1 && hasOutlet(c))
}

// Compare segments, not the spelling of a parameter. An exact endpoint
// wins over an optional suffix, and a catch-all is always tried last.
function compare(a, b) {
  for (let i = 0; i < Math.max(a.parts.length, b.parts.length); i++) {
    const d = (a.parts[i]?.kind ?? -1) - (b.parts[i]?.kind ?? -1)
    if (d) return d
  }
  return a.path < b.path ? -1 : a.path > b.path ? 1 : 0
}

export function records(build) {
  const { root } = build
  const layouts = new Map()
  for (const file of files(root, 'layouts')) {
    const name = path.relative(path.join(root, 'layouts'), file).slice(0, -4).split(path.sep).join('/')
    layouts.set(name, file)
  }
  const pages = new Map()
  for (const file of files(root, 'pages')) {
    const source = build.load(file)
    const key = path.relative(path.join(root, 'pages'), file).slice(0, -4).split(path.sep).join('/')
    const tokens = key.split('/')
    const index = tokens.at(-1) === 'index'
    if (index) tokens.pop()
    if (tokens.length > 32) source.fail(null, 'Use at most 32 route segments.')
    const parts = tokens.map((t, i) => segment(source, t, i === tokens.length - 1))
    const params = parts.filter((p) => p.kind).map((p) => p.name)
    if (new Set(params).size !== params.length)
      source.fail(null, 'Give each route parameter a distinct name.')
    const pattern =
      '/' + parts.map((p) => (p.kind ? ':' + p.name + ['', '', '?', '(.*)*'][p.kind] : p.name)).join('/')
    if (encodeURI(pattern).length > 1023)
      source.fail(null, 'Shorten the route to at most 1023 encoded characters.')
    const meta = readMeta(source, params)
    const name = meta.name ?? (parts.map((p) => p.name).join('-') || 'index')
    pages.set(key, {
      file,
      source,
      parts,
      params,
      key,
      index,
      path: pattern,
      meta,
      name,
      outlet: hasOutlet(source.template)
    })
  }
  if (!pages.size) throw new Error('Add pages/index.vue to use <RouterView />.')
  const names = new Map(),
    patterns = new Map(),
    types = new Map()
  const routes = []
  for (const page of pages.values()) {
    const { parts, source, key, index } = page
    // A parent file may own an outlet and a separate index child. Only
    // the child is then an endpoint. Its parent remains mounted.
    const child = pages.get(key + '/index')
    if (!index && child && page.outlet) continue
    const chain = []
    const tokens = key.split('/')
    for (let i = 1; i < tokens.length; i++) {
      const parent = pages.get(tokens.slice(0, i).join('/'))
      if (parent?.outlet) chain.push(parent)
    }
    chain.push(page)
    const sig = JSON.stringify(parts.map((p) => p.kind || p.name))
    if (patterns.has(sig))
      source.fail(
        null,
        'Ambiguous route ' +
          page.path +
          ' also matches ' +
          patterns.get(sig) +
          '. Rename the page or add a parent <RouterView />.'
      )
    patterns.set(sig, source.file)
    if (names.has(page.name))
      source.fail(
        null,
        'Duplicate route name "' +
          page.name +
          '" in ' +
          names.get(page.name).source.file +
          '. Choose a different definePageMeta({ name: ... }).'
      )
    const meta = Object.assign(Object.create(null), ...chain.map((p) => p.meta))
    const layout = meta.layout ?? (layouts.has('default') ? 'default' : false)
    if (layout !== false && !layouts.has(layout))
      source.fail(null, 'Missing layouts/' + layout + '.vue. Create this layout or use layout: false.')
    for (const [field, value] of Object.entries(meta)) {
      if (['name', 'redirect', 'layout'].includes(field)) continue
      if (types.has(field) && types.get(field) !== typeof value)
        source.fail(null, 'Use the same type for route.meta.' + field + ' in every page.')
      types.set(field, typeof value)
    }
    const route = { ...page, chain, layout, meta }
    names.set(route.name, route)
    routes.push(route)
  }
  routes.sort(compare)
  routes.forEach((route, i) => (route.id = i + 1))
  for (const page of pages.values()) {
    if (page.outlet && !routes.some((r) => r.chain.includes(page) && r.file !== page.file))
      page.source.fail(
        page.source.template,
        'Add a child page in pages/' + page.key + '/ or remove its <RouterView />.'
      )
    if (page.outlet && page.meta.redirect)
      page.source.fail(null, 'Use a redirect on the index child, not on the parent outlet.')
  }
  const usedLayouts = new Set(routes.map((r) => r.layout).filter(Boolean))
  const all = [...pages.values()].map((p) => p.file).concat([...usedLayouts].map((n) => layouts.get(n)))
  return {
    routes,
    names,
    types,
    layouts,
    files: all,
    pages: new Set([...pages.values()].map((p) => p.file)),
    scopes: [],
    before: [],
    after: [],
    depart: [],
    disposers: [],
    outlets: 0
  }
}
