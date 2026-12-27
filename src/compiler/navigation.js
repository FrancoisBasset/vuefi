import { attributes, attrName } from './attributes.js'

// One registry per component instance. Resolving both ends before lowering the
// view lets links follow their frame and lets an image map contain a link.
export function collectFrames(ctx) {
  const { build, source } = ctx
  const frames = new Map()
  function visit(el) {
    if (['svg', 'math', 'audio', 'video'].includes(el.tag)) return
    if (el.tag === 'a' || el.tag === 'area') {
      const a = attributes(ctx, el)
      const target = a.find('target')
      if (target) {
        const name = a.literal('target')
        if (!/^[a-zA-Z][\w.-]*$/.test(name))
          source.fail(target, 'Use the name of a local iframe, starting with a letter.')
        const href = a.literal('href')
        if (!href || href.startsWith('#'))
          source.fail(el, 'Use target with a local project file. For a #fragment omit target.')
        const direct = useOriginal(ctx, a)
        if (!frames.has(name)) {
          const choice = build.id('page')
          build.globals.push(`static FrameSource ${choice};`)
          build.features.add('NAVIGATION')
          frames.set(name, { choice, pages: new Map(), links: new Map(), at: target })
        }
        const frame = frames.get(name)
        frame.links.set(target, addPage(ctx, frame, el, href, direct))
      }
    }
    for (const child of el.children) if (child.type === 1) visit(child)
  }
  visit(source.template)
  for (const entry of source.maps.values()) visit(entry.el)
  return frames
}

export function useOriginal({ source }, a) {
  const flag = a.take('direct')
  if (!flag) return false
  if (flag.type !== 6 || (flag.value && !['', 'direct'].includes(flag.value.content)))
    source.fail(flag, 'Use the boolean attribute direct to keep the original file.')
  return true
}

function addPage({ source }, frame, el, spec, direct) {
  const file = source.resolve(spec, el, '')
  const key = Number(direct) + ':' + file
  if (!frame.pages.has(key)) frame.pages.set(key, { el, spec, file, direct, index: frame.pages.size + 1 })
  return frame.pages.get(key)
}

export function bindFrame(ctx, el, node, spec, direct) {
  const name = el.props.find((p) => attrName(p) === 'name')?.value?.content
  const frame = ctx.frames.get(name)
  if (!frame) return
  const { source, build } = ctx
  if (frame.bound || ctx.loop) source.fail(el, 'Use a single iframe named "' + name + '" outside v-for.')
  frame.bound = true
  const initial = spec ? addPage(ctx, frame, el, spec, direct) : null
  const path = spec ? source.literal(spec, el) : '0'
  build.init.push(`${frame.choice}=(FrameSource){${initial?.index ?? 0},${path}};`)
  build.view.push(
    `${node}->link_choice=&${frame.choice};${node}->value=${frame.choice}.path;${node}->link_page=${frame.choice}.page;`
  )
  return { ...frame, initial }
}

export function anchor(ctx, el, a, set) {
  const { source, build } = ctx
  const href = a.literal('href')
  const target = a.find('target')
  if (target) {
    const frame = ctx.frames.get(a.literal('target'))
    const page = frame?.links.get(target)
    if (!page) source.fail(el, 'Place a literal href and target on an a or area element.')
    if (useOriginal(ctx, a) !== page.direct) source.fail(el, 'Write direct as a literal on the link.')
    set('link_choice', '&' + frame.choice)
    set('link_page', page.index)
    set('value', source.literal(href, el))
  } else if (href === undefined) return
  else if (/^#[\w.:-]*$/.test(href)) set('target', source.literal(href.slice(1), el))
  else if (/^\/(?:[\w -]+\/)*[\w .-]+\.efi$/i.test(href) && href.length <= 255) {
    build.features.add('STORAGE')
    set('value', source.literal(href.replaceAll('/', '\\'), el))
  } else
    source.fail(
      el,
      'Use a local #id, an absolute .efi path or target="panel" with a project file and <iframe name="panel" />.'
    )
  set('role', 'ROLE_LINK')
  set('interactive', 1)
}
