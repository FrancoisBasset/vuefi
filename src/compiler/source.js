import fs from 'node:fs'
import path from 'node:path'
import { parse as parseVue } from '@vue/compiler-dom'
import { parse, parseExpression } from '@babel/parser'
import { supported } from './font.js'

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

export function readComponent(root, filename) {
  const file = path.relative(root, filename)
  const code = fs.readFileSync(filename, 'utf8')
  function fail(node, message) {
    const loc = node?.loc ?? node
    // Babel columns are zero-based, Vue and PostCSS columns are one-based.
    const start = loc?.start
    const point = start?.index != null ? { line: start.line, column: start.column + 1 } : loc
    throw new Diagnostic(file, code, point, message)
  }
  function js(text, start, expression = false) {
    try {
      return (expression ? parseExpression : parse)(text, {
        sourceType: 'module',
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
    if (!input?.content?.trim()) fail(input, 'Expected an expression here.')
    return js(input.content, input.loc.start, true)
  }
  function literal(value, at) {
    for (const char of value)
      if (!supported(char) && char !== '\n' && char !== '\t')
        fail(at, `Unsupported character ${JSON.stringify(char)}. Use printable Latin-1 text or a PNG image.`)
    // Only numeric escapes cross the source-to-C boundary.
    return 'L"' + Array.from(value, (c) => '\\x' + c.charCodeAt(0).toString(16)).join('') + '"'
  }
  function resolve(specifier, at, ext) {
    if (!specifier.startsWith('.') || !specifier.endsWith(ext)) fail(at, `Use a local relative ${ext} path.`)
    try {
      return projectFile(root, path.resolve(path.dirname(filename), specifier))
    } catch (error) {
      fail(
        at,
        `Cannot load ${specifier}. ${error.code === 'ENOENT' ? 'Check the file name.' : error.message}`
      )
    }
  }
  const ast = parseVue(code, {
    parseMode: 'sfc',
    onError: (e) => fail(e, e.message),
    onWarn: (e) => fail(e, e.message)
  })
  const blocks = new Map()
  for (const node of ast.children) {
    if (node.type === 3 || (node.type === 2 && !node.content.trim())) continue
    if (node.type !== 1 || !['script', 'style', 'template'].includes(node.tag))
      fail(node, 'Expected <script setup>, <template> or <style>.')
    if (blocks.has(node.tag)) fail(node, `Only one <${node.tag}> block is supported.`)
    const allowed = { script: 'setup', style: 'scoped' }[node.tag]
    for (const p of node.props)
      if (p.name !== allowed || p.value || p.type !== 6) fail(p, `Unsupported attribute in <${node.tag}>.`)
    if (node.tag === 'script' && !node.props.length)
      fail(node, 'Use <script setup> for native state and handlers.')
    blocks.set(node.tag, node)
  }
  const template = blocks.get('template')
  if (!template) fail(null, 'Add a <template> with one root element.')
  const children = template.children.filter((c) => c.type !== 3 && (c.type !== 2 || c.content.trim()))
  if (children.length !== 1 || children[0].type !== 1)
    fail(template, 'Wrap the template in one root element, for example <main>.')
  const script = blocks.get('script')?.innerLoc
  const program = script ? js(script.source, script.start).program : { body: [] }
  if (program.directives?.length || program.interpreter)
    fail(script, 'Directives and shebangs are not supported.')
  return {
    file,
    filename,
    fail,
    js,
    expr,
    literal,
    resolve,
    program,
    script: script?.source ?? '',
    template: children[0],
    style: blocks.get('style')?.innerLoc
  }
}
