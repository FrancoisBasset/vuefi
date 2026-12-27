// Generated content is a sequence of typed operations, never an expression
// evaluated by the firmware. Attribute values come from the originating node.
import { attributeId } from './dataset.js'
import { alphabet } from './font.js'

export function parseContent(raw, fail) {
  const result = []
  let rest = raw.trim()
  if (/^(none|normal)$/i.test(rest)) return null
  if (!rest) fail('Provide a string, attr(name), normal or none for content.')
  while (rest) {
    if (result.length >= 32) fail('Use at most 32 parts in a content value.')
    const attr = /^attr\(\s*([a-zA-Z][\w-]*)\s*\)/i.exec(rest)
    if (attr) {
      result.push({ name: attr[1] })
      rest = rest.slice(attr[0].length).trimStart()
      continue
    }
    const quote = rest[0]
    if (quote !== '"' && quote !== "'")
      fail(
        'Use a quoted string or attr(name) for content. For an image use background-image on an empty string.'
      )
    let literal = '',
      i = 1
    while (i < rest.length && rest[i] !== quote) {
      const c = rest[i++]
      if (c === '\n' || c === '\r' || c === '\f') fail('Use a CSS escape for a line break in content.')
      if (c !== '\\') {
        literal += c
        continue
      }
      const code = /^([0-9a-f]{1,6})(?:\r\n|[\t \r\n\f])?/i.exec(rest.slice(i))
      if (code) {
        const cp = parseInt(code[1], 16)
        if (!cp || cp > 0xffff || (cp >= 0xd800 && cp <= 0xdfff))
          fail('Use a supported BMP character or an image for this CSS escape.')
        literal += String.fromCharCode(cp)
        i += code[0].length
      } else if (rest[i] === '\r' && rest[i + 1] === '\n') i += 2
      else if (/[\n\r\f]/.test(rest[i])) i++
      else if (i < rest.length) literal += rest[i++]
    }
    if (rest[i] !== quote) fail('Close the string in content.')
    result.push({ literal })
    rest = rest.slice(i + 1).trimStart()
  }
  return result
}

const common = new Map([
  ['id', 'id'],
  ['title', 'title'],
  ['name', 'name'],
  ['lang', 'lang'],
  ['aria-label', 'aria'],
  ['role', 'aria_role']
])

export function emitContent(ctx, origin, tokens, fonts, fail) {
  const { build, source } = ctx
  const { el, node } = origin
  for (const token of tokens) {
    let literal = token.literal,
      code
    if (token.name) {
      const name = token.name
      const p = el.props.find((p) =>
        p.type === 6 ? p.name === name : p.name === 'bind' && p.arg?.content === name
      )
      if (!p) continue
      if (p.type === 6) literal = p.value?.content ?? ''
      else if (name.startsWith('data-')) code = `data_read(${node}->key,${attributeId(ctx, p, name)})`
      else if (common.has(name)) code = `${node}->${common.get(name)}`
      else fail('Use data-* to display a reactive attribute in content, for example attr(data-count).')
    }
    const chars = literal === undefined ? alphabet : literal + literal.toLowerCase() + literal.toUpperCase()
    for (const key of fonts) for (const c of chars) build.fonts.get(key).add(c)
    build.view.push(`append_str(${code ?? source.literal(literal, el)});`)
  }
}
