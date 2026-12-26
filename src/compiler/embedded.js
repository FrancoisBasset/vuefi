import fs from 'node:fs'
import path from 'node:path'
import { attributes } from './attributes.js'
import { dimensions } from './images.js'
import { str } from './expressions.js'

const meaningful = (c) => c.type !== 3 && (c.type !== 2 || c.content.trim())
const attr = (name, value, loc) => ({
  type: 6,
  name,
  loc,
  value: value === undefined ? undefined : { content: value, loc }
})
const visual = (tag, props, loc) => ({ type: 1, tag, loc, children: [], props })
export function animatedImage(el) {
  if (el.tag !== 'img' || !el.props.some((p) => p.name === 'src' && /\.gif$/i.test(p.value?.content)))
    return el
  const props = el.props.map((p) => {
    if (p.name === 'on' && p.arg?.content === 'load')
      return { ...p, arg: { ...p.arg, content: 'loadedmetadata' } }
    return p.name === 'alt' ? { ...p, name: 'aria-label' } : p
  })
  return {
    ...el,
    tag: 'video',
    styleTag: 'img',
    props: [...props, ...['loop', 'autoplay', 'muted'].map((n) => attr(n, undefined, el.loc))]
  }
}

// Frames are statically bundled native subtrees with their own component scope.
// Resource type is inferred from the local extension, never from active content.
export function embedded(ctx, el, a, node, fonts, depth, api) {
  const { source, build } = ctx
  const key = el.tag === 'object' ? 'data' : 'src'
  const spec = a.literal(key),
    mime = a.literal('type')
  dimensions(a, node, build)
  const children = el.children.filter(meaningful),
    fallback = children.filter((c) => c.tag !== 'param')
  if (!spec) {
    if (el.tag !== 'object' || !fallback.length)
      source.fail(el, `Empty <${el.tag}>. Give a local ${key} path.`)
    api.siblings(ctx, api.contentNodes(fallback), node, fonts, depth + 1)
    return
  }
  const file = source.resolve(spec, el, '')
  const ext = path.extname(file).toLowerCase()
  const props = new Map()
  for (const param of children.filter((c) => c.tag === 'param')) {
    const binding = attributes(ctx, param)
    const name = binding.literal('name'),
      value = binding.get('value')
    if (el.tag !== 'object' || ext !== '.vue' || !name || !value || props.has(name))
      source.fail(param, 'Use unique string params with an embedded .vue object.')
    binding.finish()
    props.set(name, str(value))
  }
  if (['.vue', '.html', '.htm'].includes(ext)) {
    if (mime && !['text/html', 'application/vuefi'].includes(mime))
      source.fail(el, 'Use text/html or application/vuefi for a local document.')
    if (el.tag === 'iframe') build.view.push(`${node}->role=ROLE_FRAME;`)
    api.instantiate(build, file, props, new Map(), ctx.loop, node, fonts, depth + 1)
    return
  }
  if (el.tag === 'iframe') source.fail(el, 'Frames accept local .vue or .html documents.')
  if (ext === '.txt') {
    if (mime && mime !== 'text/plain') source.fail(el, 'Use text/plain with a .txt file.')
    build.dependencies.add(file)
    const content = fs.readFileSync(file, 'utf8').replace(/\r\n?/g, '\n')
    if (content.length > 16000) source.fail(el, 'Use a plain text attachment up to 16000 characters.')
    api.siblings(
      ctx,
      [{ ...visual('pre', [], el.loc), children: [{ type: 2, content, loc: el.loc }] }],
      node,
      fonts,
      depth + 1
    )
    return
  }
  const type = /^\.(?:jpe?g|png|bmp|webp|gif|svg)$/.test(ext)
    ? 'image'
    : /^\.(?:mp4|mov|avi|mkv|m4v|webm|ogv)$/.test(ext)
      ? 'video'
      : /^\.(?:opus|wav|mp3|ogg|oga|aac|flac|m4a)$/.test(ext)
        ? 'audio'
        : null
  if (!type || (mime && !mime.startsWith(type + '/')))
    source.fail(el, 'Choose an image, video, audio, text file or native component. Check its type.')
  const attributesList = [attr('src', spec, el.loc)]
  if (type !== 'image') attributesList.push(attr('controls', undefined, el.loc))
  else
    attributesList.push(
      attr(
        'alt',
        fallback
          .filter((c) => c.type === 2)
          .map((c) => c.content)
          .join(''),
        el.loc
      )
    )
  api.siblings(ctx, [visual(type === 'image' ? 'img' : type, attributesList, el.loc)], node, fonts, depth + 1)
}
