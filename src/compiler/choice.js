// Choice faces are non-interactive fragments. The select owns focus,
// state, keyboard search and the single value submitted to its form.
import { localGIF } from './remote.js'
import { attrName } from './attributes.js'

const content = new Set(
  'span div b strong i em s u small mark sub sup ins del kbd samp code q abbr img svg'.split(' ')
)
const display = (p) => ['class', 'style'].includes(attrName(p))
const real = (c) => c.type !== 3 && (c.type !== 2 || c.content.trim())
function stylesTag(source, tag) {
  const mentions = (part) =>
    part.tests.some(
      (t) => (t.kind === 'tag' && t.name === tag) || (t.kind === 'any' && t.parts.some(mentions))
    )
  return source.rules.some((rule) => rule.terms.some(mentions))
}

function inspect(ctx, children, labels, vector = false) {
  for (const el of children) {
    if (el.type === 3) continue
    if (el.type !== 1) {
      if (!vector) labels.push(el)
      continue
    }
    if ((!vector && !content.has(el.tag)) || ctx.imports.has(el.tag))
      ctx.source.fail(el, 'In a styled option use text, non-interactive spans, an image or SVG.')
    for (const p of el.props) {
      if (
        (p.type === 7 && ((!p.arg && p.name === 'bind') || !['bind', 'show'].includes(p.name))) ||
        ['ref', 'tabindex', 'autofocus', 'draggable', 'usemap'].includes(attrName(p)) ||
        (attrName(p) === 'id' && !vector) ||
        (el.tag === 'img' && attrName(p) === 'src' && localGIF(p.value?.content || ''))
      )
        ctx.source.fail(
          p,
          'Options are display-only. Keep events, refs and interactive controls on the select.'
        )
    }
    inspect(ctx, el.children, labels, vector || el.tag === 'svg')
  }
}

export function selectionButton(ctx, el, children) {
  const inner = el.children.filter(real)
  const slots = inner.filter((c) => c.tag === 'selectedcontent')
  if (
    el !== children.find((c) => c.type === 1) ||
    el.props.length ||
    slots.length !== 1 ||
    slots[0].props.some((p) => !display(p)) ||
    slots[0].children.some(real)
  )
    ctx.source.fail(el, 'Use <button><selectedcontent /></button> first to display the active option.')
  const slot = slots[0]
  inspect(
    ctx,
    inner.filter((c) => c !== slot),
    []
  )
  return {
    slot,
    children: el.children,
    decorated: inner.length > 1 || slot.props.length > 0 || stylesTag(ctx.source, 'selectedcontent')
  }
}

export function choiceContent(ctx, el, items, api) {
  const labels = []
  const props = [...items.rest].filter(display)
  const rich =
    el.children.some((c) => c.type === 1) ||
    props.length > 0 ||
    api.button?.decorated ||
    (api.customSelect && stylesTag(ctx.source, 'option'))
  if (rich && !api.customSelect) ctx.source.fail(el, 'Use text-only suggestions in a datalist.')
  for (const p of props) items.rest.delete(p)
  inspect(ctx, el.children, labels)
  return { labels, rich, props }
}

export function choiceFaces(ctx, el, node, fonts, api, props) {
  const { source, build } = ctx
  const children = el.children.filter((c) => c.type !== 3)
  if (!children.some(real)) {
    const p = el.props.find((p) => attrName(p) === 'label') || el.props.find((p) => attrName(p) === 'value')
    if (!p) source.fail(el, 'Put a label or an image inside a styled option.')
    children.push(
      p.type === 6
        ? { type: 2, content: p.value.content, loc: p.loc }
        : { type: 5, content: p.exp, loc: p.loc }
    )
  }
  build.features.add('RICH_CHOICES')
  const face = { ...el, choice: true, children, props, optionAttrs: el.props }
  function emit(key, fragment) {
    build.view.push(`if(fault)return;choices[choice_count-1].${key}=count;`)
    api.element(ctx, fragment, node, fonts, api.depth + 1)
  }
  emit('face', face)
  if (!api.button) return
  const { slot, decorated } = api.button
  if (!decorated) {
    build.view.push('choices[choice_count-1].trigger=choices[choice_count-1].face;')
    return
  }
  const projection = { ...slot, choice: true, children }
  const body = api.button.children.map((c) => (c === slot ? projection : c))
  emit('trigger', { ...face, tag: 'span', props: [], children: body })
}
