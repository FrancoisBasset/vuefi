import fs from 'node:fs'
import path from 'node:path'
import { parse as parseVue } from '@vue/compiler-dom'
import { parse, parseExpression } from '@babel/parser'
import { pinnedAsset } from '../assets.js'
import { supported } from './font.js'
import { redirectOnly } from './router/meta.js'

export class Diagnostic extends Error {
  constructor(file, code, loc, message) {
    const { line = 1, column = 1 } = loc?.start ?? loc ?? {}
    const source = code.split(/\r?\n/)[line - 1] ?? ''
    const marker = ' '.repeat(Math.max(0, column - 1)) + '^'
    super(`${file}:${line}:${column}  ${message}\n  ${source}\n  ${marker}`)
    this.file = file
    this.line = line
    this.column = column
  }
}

export function projectFile(root, filename) {
  const full = fs.realpathSync(filename)
  const relative = path.relative(root, full)
  if (relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative))
    throw new Error('Keep imports and assets inside the project directory.')
  if (!fs.statSync(full).isFile()) throw new Error('Expected a file at ' + relative)
  return full
}

// Erase only type syntax. Enums, namespaces and other TypeScript constructs
// with runtime behaviour are left for the normal unsupported-syntax diagnostic.
function eraseAnnotations(program) {
  const wrappers = new Set([
    'TSAsExpression',
    'TSTypeAssertion',
    'TSNonNullExpression',
    'TSSatisfiesExpression',
    'TSInstantiationExpression'
  ])
  program.body = program.body.filter((n) => {
    if (n.declare || n.type === 'TSInterfaceDeclaration' || n.type === 'TSTypeAliasDeclaration') return false
    if (n.type !== 'ImportDeclaration') return true
    if (n.importKind === 'type') return false
    if (!n.specifiers.length) return true
    n.specifiers = n.specifiers.filter((s) => s.importKind !== 'type')
    return n.specifiers.length > 0
  })
  const stack = [program]
  while (stack.length) {
    const node = stack.pop()
    for (const key of Object.keys(node)) {
      let child = node[key]
      if (Array.isArray(child)) stack.push(child)
      else if (child?.type) {
        while (wrappers.has(child.type)) child = node[key] = child.expression
        if (!child.type.startsWith('TS')) stack.push(child)
      }
    }
  }
}

export function readComponent(root, filename, build) {
  let base = path.dirname(filename)
  const html = /\.html?$/i.test(filename)
  const file = build.sourceName(filename)
  const code = fs.readFileSync(filename, 'utf8')
  function fail(node, message) {
    const loc = node?.loc ?? node
    // Babel columns are zero-based, Vue and PostCSS columns are one-based.
    const start = loc?.start
    const point = start?.index != null ? { line: start.line, column: start.column + 1 } : loc
    throw new Diagnostic(file, code, point, message)
  }
  function js(text, start, expression = false, typescript = false) {
    try {
      return (expression ? parseExpression : parse)(text, {
        sourceType: 'module',
        plugins: typescript ? ['typescript'] : [],
        startLine: start.line,
        startColumn: start.column - 1,
        startIndex: start.offset,
        createImportExpressions: true
      })
    } catch (error) {
      fail({ line: error.loc.line, column: error.loc.column + 1 }, error.message.replace(/ \(\d+:\d+\)$/, ''))
    }
  }
  function expr(input) {
    if (input?.ast) return input.ast
    if (!input?.content?.trim()) fail(input, 'Expected an expression here.')
    return js(input.content, input.loc.start, true)
  }
  function literal(value, at) {
    let previous = ''
    for (const char of value) {
      if (char === '\ufe0e' || char === '\ufe0f') {
        if (!/\p{Extended_Pictographic}/u.test(previous))
          fail(at, 'Place the variation selector after an emoji or pictograph.')
      } else if (!supported(char, build) && char !== '\n' && char !== '\t')
        fail(
          at,
          `Unsupported character ${JSON.stringify(char)}. Provide a local font with a matching glyph or use an image.`
        )
      previous = char
    }
    // Validate code points above, then emit both UTF-16 units of each
    // supplementary character for the native string and firmware ABI.
    return (
      'L"' +
      value
        .split('')
        .map((c) => '\\x' + c.charCodeAt(0).toString(16))
        .join('') +
      '"'
    )
  }
  function setBase(specifier, at) {
    if (
      !/^(?:\.\.?\/|[\w -])/.test(specifier) ||
      specifier.includes(':') ||
      path.isAbsolute(specifier) ||
      !specifier.endsWith('/')
    )
      fail(at, 'Use a relative local folder ending in /.')
    try {
      const dir = fs.realpathSync(path.resolve(path.dirname(filename), specifier)),
        rel = path.relative(root, dir)
      if (
        rel === '..' ||
        rel.startsWith('..' + path.sep) ||
        path.isAbsolute(rel) ||
        !fs.statSync(dir).isDirectory()
      )
        throw new Error()
      base = dir
    } catch {
      fail(at, 'Use an existing folder inside the project.')
    }
  }
  function resolve(specifier, at, ext, fromImport = false) {
    if (!fromImport && /^\.(?:svg|ttf|otf|woff)$/i.test(ext) && /^https?:\/\//i.test(specifier)) {
      try {
        return projectFile(root, pinnedAsset(root, specifier))
      } catch (error) {
        fail(at, error.message)
      }
    }
    if (
      !specifier ||
      (fromImport && !specifier.startsWith('.')) ||
      /^(?:[a-z][\w+.-]*:|[\\/])/i.test(specifier) ||
      !specifier.toLowerCase().endsWith(ext.toLowerCase())
    )
      fail(at, `Use a local relative ${ext} path.`)
    try {
      return projectFile(root, path.resolve(fromImport ? path.dirname(filename) : base, specifier))
    } catch (error) {
      fail(
        at,
        `Cannot load ${specifier}. ${error.code === 'ENOENT' ? 'Check the file name.' : error.message}`
      )
    }
  }
  const ast = parseVue(code, {
    parseMode: html ? 'html' : 'sfc',
    onError: (e) => fail(e, e.message),
    onWarn: (e) => fail(e, e.message)
  })
  if (html) {
    const children = ast.children.filter((c) => c.type !== 3 && (c.type !== 2 || c.content.trim()))
    if (children.length !== 1 || children[0].type !== 1) fail(null, 'Use one root in a local HTML document.')
    return {
      file,
      filename,
      fail,
      js,
      expr,
      literal,
      resolve,
      setBase,
      program: { body: [] },
      script: '',
      template: children[0]
    }
  }
  const blocks = new Map()
  for (const node of ast.children) {
    if (node.type === 3 || (node.type === 2 && !node.content.trim())) continue
    if (node.type !== 1 || !['script', 'style', 'template'].includes(node.tag))
      fail(node, 'Expected <script setup>, <template> or <style>.')
    if (blocks.has(node.tag)) fail(node, `Only one <${node.tag}> block is supported.`)
    const allowed = { script: 'setup', style: 'scoped' }[node.tag]
    for (const p of node.props) {
      if (
        node.tag === 'script' &&
        p.type === 6 &&
        p.name === 'lang' &&
        ['js', 'ts'].includes(p.value?.content)
      )
        continue
      if (p.name !== allowed || p.value || p.type !== 6) fail(p, `Unsupported attribute in <${node.tag}>.`)
    }
    if (node.tag === 'script' && !node.props.some((a) => a.name === 'setup'))
      fail(node, 'Use <script setup> for native state and handlers.')
    blocks.set(node.tag, node)
  }
  const script = blocks.get('script')?.innerLoc
  const ts = blocks.get('script')?.props.some((a) => a.name === 'lang' && a.value?.content === 'ts')
  const program = script ? js(script.source, script.start, false, ts).program : { body: [] }
  if (ts) eraseAnnotations(program)
  if (program.directives?.length || program.interpreter)
    fail(script, 'Directives and shebangs are not supported.')
  let template = blocks.get('template')
  // A redirect has no mounted view. Give the component traversal an
  // empty root without changing source positions for the script.
  if (!template && path.relative(root, filename).startsWith('pages' + path.sep) && redirectOnly(program))
    template = parseVue('<div/>')
  if (!template) fail(null, 'Add a <template> with one root element.')
  const children = template.children.filter((c) => c.type !== 3 && (c.type !== 2 || c.content.trim()))
  if (children.length !== 1 || children[0].type !== 1)
    fail(template, 'Wrap the template in one root element, for example <main>.')
  return {
    file,
    filename,
    fail,
    js,
    expr,
    literal,
    resolve,
    setBase,
    program,
    script: script?.source ?? '',
    template: children[0],
    style: blocks.get('style')?.innerLoc
  }
}
