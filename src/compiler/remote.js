// A dynamic src is a URL, never permission to read a local file. Keep
// compile-time asset choices like :src="ready ? './a' : './b'" local.
export const onlineURL = (s) => /^https?:\/\//i.test(s)
export const localGIF = (s) => !onlineURL(s) && /\.gif$/i.test(s)
export function checkURL(ctx, at, s) {
  function invalid() {
    ctx.source.fail(
      at,
      'Use an absolute HTTP or HTTPS URL with an ASCII hostname and escaped path, without credentials or a fragment.'
    )
  }
  if (!onlineURL(s) || /[^\x21-\x7e]|[#\\]|%(?![\da-f]{2})/i.test(s) || s.length >= ctx.build.textCap)
    invalid()
  let url
  try {
    url = new URL(s)
  } catch {
    invalid()
  }
  if (
    !url.hostname ||
    url.username ||
    url.password ||
    url.port === '0' ||
    url.hostname.length > 253 ||
    url.hostname.includes(':') ||
    /^https?:\/\/[^/?]*@/i.test(s)
  )
    invalid()
  return url
}
export function onlineSource(ctx, p) {
  if (!p) return false
  function literal(value) {
    if (!onlineURL(value)) return false
    checkURL(ctx, p, value)
    return true
  }
  if (p.type === 6) return literal(p.value?.content)
  function visit(v) {
    if (v.type === 'StringLiteral') return literal(v.value)
    if (v.type === 'ConditionalExpression') {
      const first = visit(v.consequent)
      const second = visit(v.alternate)
      if (
        (v.consequent.type === 'StringLiteral' && !v.consequent.value) ||
        (v.alternate.type === 'StringLiteral' && !v.alternate.value)
      )
        return first || second
      if (first !== second)
        ctx.source.fail(
          p,
          'Keep local asset choices separate from remote URLs. Use v-if for different source types.'
        )
      return first
    }
    return true
  }
  return visit(ctx.source.expr(p.exp))
}
