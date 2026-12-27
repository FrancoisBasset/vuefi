// Values mirror runtime/layout.h. Store overflow policy in the same integer
// so a conditional style can change the edge and overflow rule together.
const positions = { 'flex-start': 0, center: 1, 'flex-end': 2, start: 9, end: 10 }
const relative = { 'self-start': 12, 'self-end': 13 }
const physical = { left: 14, right: 15 }
const overflow = { safe: 16, unsafe: 32 }
const baselines = { baseline: 8, 'first baseline': 8, 'last baseline': 11 }
const distributed = { 'space-between': 4, 'space-around': 6, 'space-evenly': 7 }
const properties = {
  'align-content': 'content_align',
  'justify-content': 'justify',
  'align-items': 'align',
  'justify-items': 'justify_items',
  'align-self': 'self',
  'justify-self': 'justify_self'
}

function field(prop, terms, invalid) {
  const horizontal = prop.startsWith('justify')
  const content = prop.endsWith('content')
  const self = prop.endsWith('self')
  const edges = { ...positions, ...(!content && relative), ...(horizontal && physical) }
  const policy = Object.hasOwn(overflow, terms[0]) ? overflow[terms.shift()] : 0
  let value = terms.shift()
  if (Object.hasOwn(edges, value)) return { [properties[prop]]: edges[value] | policy }
  if (policy) invalid('safe or unsafe followed by a position')
  if (value === 'first' || value === 'last') value += ' ' + terms.shift()
  const choices = {
    ...edges,
    stretch: 3,
    normal: prop === 'align-items' ? 5 : 3,
    ...(content ? distributed : baselines),
    ...(self && { auto: 5 })
  }
  if (!Object.hasOwn(choices, value)) invalid(Object.keys(choices).join(' / '))
  return { [properties[prop]]: choices[value] }
}

export function alignment(prop, value, invalid) {
  const terms = value.split(/\s+/)
  if (prop.startsWith('place-')) {
    const suffix = prop.slice(5)
    const first = field('align' + suffix, terms, invalid)
    const second = field('justify' + suffix, terms.length ? terms : value.split(/\s+/), invalid)
    if (terms.length) invalid('one or two alignment values')
    return { ...first, ...second }
  }
  const result = field(prop, terms, invalid)
  if (terms.length) invalid('a single alignment value')
  return result
}
