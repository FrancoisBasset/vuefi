// Document-only inputs are resolved once on the host. No DOM, script engine,
// HTTP client or stylesheet parser is linked into the firmware.
import fs from 'node:fs'
import { parseStyles } from './styles.js'
import { str, num, bool } from './expressions.js'
import { Diagnostic } from './source.js'
import path from 'node:path'
import { attachmentName } from '../media/attachments.js'

const record = (fields) => ({ type: 'props', fields })
const elements = (el) => el.children.filter((c) => c.type !== 3 && (c.type !== 2 || c.content.trim()))
function staticProps(source, el, allowed) {
  const values = new Map()
  for (const p of el.props) {
    if (p.type !== 6 || !allowed.includes(p.name) || !p.value)
      source.fail(p, `Use static ${allowed.join(', ')} on <${el.tag}>.`)
    values.set(p.name, p.value.content)
  }
  return Object.fromEntries(values)
}
function plain(source, el) {
  if (el.children.some((c) => c.type !== 2)) source.fail(el, 'Use literal text here.')
  return el.children.map((c) => c.content).join('')
}
function jsonValue(source, el, value, depth = 0) {
  if (depth > 8) source.fail(el, 'Limit JSON values to eight levels.')
  if (typeof value === 'string') return str(source.literal(value, el))
  if (typeof value === 'boolean') return bool(value ? '1' : '0')
  if (Number.isInteger(value) && Math.abs(value) <= 2147483647) return num(String(value))
  if (!value || typeof value !== 'object' || Array.isArray(value))
    source.fail(el, 'Use JSON objects containing integers, text or booleans.')
  const fields = new Map()
  for (const [name, v] of Object.entries(value)) {
    if (!/^[a-zA-Z_$][\w$]*$/.test(name)) source.fail(el, 'Use identifier names in JSON objects.')
    fields.set(name, jsonValue(source, el, v, depth + 1))
  }
  return record(fields)
}

export function prepareDocument(source, build) {
  const root = source.template,
    meta = new Map(),
    data = new Map(),
    sheets = []
  const lang = root.props.find((p) => p.name === 'lang')?.value?.content || ''
  const { fail } = source
  let title = '',
    base = false,
    head = false
  source.maps = new Map()
  function consume(el) {
    const tag = el.tag
    if (tag === 'head') {
      if (head) fail(el, 'Use a single head.')
      head = true
      staticProps(source, el, [])
      for (const child of elements(el))
        if (!consume(child)) fail(child, 'Only local document metadata can go in head.')
    } else if (tag === 'title') {
      staticProps(source, el, [])
      if (title) fail(el, 'Use one title per document.')
      title = plain(source, el).trim()
    } else if (tag === 'meta') {
      const { charset, name, content } = staticProps(source, el, ['name', 'charset', 'content'])
      if (charset) {
        if (!/^utf-?8$/i.test(charset) || name || content)
          fail(el, 'VueFI reads UTF-8. Use <meta charset="utf-8">.')
        meta.set('charset', str('L"utf-8"'))
      } else {
        if (!name || content === undefined) fail(el, 'Provide a meta name and content.')
        meta.set(name, str(source.literal(content, el)))
      }
    } else if (tag === 'base') {
      const { href } = staticProps(source, el, ['href'])
      if (base || !href) fail(el, 'Set the local base folder once with href.')
      base = true
      source.setBase(href, el)
    } else if (tag === 'style') {
      const { type } = staticProps(source, el, ['type'])
      if (type && type !== 'text/css') fail(el, 'Use native CSS.')
      sheets.push({
        style: { source: plain(source, el), start: el.children[0]?.loc.start || el.loc.start },
        fail
      })
    } else if (tag === 'link') {
      const { rel, href, type } = staticProps(source, el, ['href', 'rel', 'type'])
      if (rel === 'attachment') {
        if (!href || type) fail(el, 'Use a local <link rel="attachment" href="./asset.wav" />.')
        const file = source.resolve(href, el, '')
        const name = path.basename(file).toUpperCase()
        if (!attachmentName.test(name))
          fail(
            el,
            'Attach WAV, MP3, AAC, M4A, MP4, M4V, MOV, OGG, OGA, BMP, PNG, JPEG, GIF, AVI or VFM files with 1 to 25 ASCII letters, numbers or underscores in the name.'
          )
        const other = build.attachments.get(name)
        if (other && other.file !== file) fail(el, 'Another attachment already uses ' + name)
        if (!other) {
          const size = fs.statSync(file).size
          if (!size || size > 256 * 1024 * 1024) fail(el, 'Use a nonempty attachment up to 256 MiB.')
          build.dependencies.add(file)
          build.attachments.set(name, { file, id: build.id('attached'), size })
        }
        return true
      }
      if (rel !== 'stylesheet' || !href || (type && type !== 'text/css'))
        fail(el, 'Link a local CSS file using rel="stylesheet".')
      const file = source.resolve(href, el, '.css')
      build.dependencies.add(file)
      const css = fs.readFileSync(file, 'utf8')
      sheets.push({
        style: { source: css, start: { line: 1, column: 1 } },
        fail: (position, message) => {
          throw new Diagnostic(path.relative(build.root, file), css, position, message)
        }
      })
    } else if (tag === 'script') {
      const { id, type } = staticProps(source, el, ['id', 'type'])
      if (type !== 'application/json' || !id || !/^[a-zA-Z_$][\w$]*$/.test(id) || data.has(id))
        fail(
          el,
          'Use <script setup> for logic, or a JSON data block with a unique id and type="application/json".'
        )
      const text = plain(source, el)
      if (text.length > 65536) fail(el, 'Use up to 64 KiB of embedded JSON.')
      let json
      try {
        json = JSON.parse(text)
      } catch {
        fail(el, 'Invalid JSON data.')
      }
      data.set(id, jsonValue(source, el, json))
    } else if (tag === 'map') {
      const { name, id } = staticProps(source, el, ['name', 'id'])
      if (!name || source.maps.has(name) || (id && id !== name))
        fail(el, 'Provide a unique map name. If id is present, match it to name.')
      if (!elements(el).length || elements(el).some((c) => c.tag !== 'area'))
        fail(el, 'Use one or more area elements in map.')
      source.maps.set(name, { el, children: elements(el) })
    } else return false
    return true
  }
  function visit(el) {
    if (['svg', 'math', 'video', 'audio'].includes(el.tag)) return
    el.children = el.children.filter((child) => {
      if (child.type !== 1) return true
      if (consume(child)) return false
      visit(child)
      return true
    })
  }
  visit(root)
  source.document = record(
    new Map([
      ['title', str(source.literal(title, root))],
      ['lang', str(source.literal(lang, root))],
      ['meta', record(meta)],
      ['data', record(data)]
    ])
  )
  if (source.style) sheets.push(source)
  source.families = new Map()
  source.keyframes = new Map()
  source.rules = sheets.flatMap((sheet) => parseStyles(sheet, source, build))
  source.rules.sort((a, b) => a.score - b.score)
}
