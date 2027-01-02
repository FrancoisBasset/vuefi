import { Lowerer, rooted, scopeFor } from './lower.js'
import { moduleIssue } from './graph.js'
import { primitive, int } from './values.js'
import { container } from '../state.js'

function finish(m, expression) {
  const labels = m.labels.length ? '__label__ ' + m.labels.join(',') + ';' : ''
  const result = labels + m.lines.join('') + expression
  if (result.length > 524288) throw new Error('Generated module expression is too large.')
  return result
}
export function importedValue(ctx, n) {
  if (!rooted(ctx, n)) return
  const m = new Lowerer(ctx, n)
  try {
    let v = m.read(scopeFor(), n)
    if (primitive(v)) {
      if (v.known && v.type === 'string') ctx.source.literal(v.value, n)
      const code = v.type === 'number' ? int(v) : v.code
      return { type: v.type, code: m.lines.length ? '({' + finish(m, code + ';') + '})' : code }
    }
    if (['method', 'undefined', 'null', 'void', 'global'].includes(v.type))
      throw new Error('Expected a supported module result, got ' + (v.name || v.type) + '.')
    v = m.capture(v)
    return { ...v, moduleHandle: true, init: m.lines.length ? '{' + finish(m, '') + '}' : '' }
  } catch (e) {
    moduleIssue(ctx, n, e)
  }
}
// Convert a fixed-length imported list only at its point of iteration. Tuple
// arguments passed to math functions keep their original floating-point values.
export function moduleList(ctx, at, value) {
  if (value.type !== 'tuple') return value
  const { build, source } = ctx
  const loc = at.loc
  const entry = (v) => {
    if (!primitive(v)) source.fail(at, 'Iterate over a flat list of scalars or records with scalar fields.')
    if (v.known && v.type === 'string') source.literal(v.value, at)
    return {
      type: 'VueFIResolved',
      loc,
      value: { type: v.type, code: v.type === 'number' ? int(v) : v.code }
    }
  }
  const elements = value.items.map((v) =>
    v.fields
      ? {
          type: 'ObjectExpression',
          loc,
          properties: [...v.fields].map(([key, item]) => ({
            type: 'ObjectProperty',
            loc,
            key: { value: key },
            value: entry(item)
          }))
        }
      : entry(v)
  )
  const start = build.init.length
  const list = container(ctx, 'module list', { type: 'ArrayExpression', elements, loc }, false, false)
  if (value.init || !value.items.every((v) => v.known || v.stable))
    build.view.push(value.init ?? '', ...build.init.splice(start))
  return list
}
export function importedAction(ctx, n) {
  if (!rooted(ctx, n.left ?? n.argument ?? n)) return
  const m = new Lowerer(ctx, n)
  try {
    const v = m.read(scopeFor(), n)
    return '{' + finish(m, primitive(v) ? '(void)(' + v.code + ');' : '') + '}'
  } catch (e) {
    moduleIssue(ctx, n, e)
  }
}
