import { onlineSource } from './remote.js'
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { PNG } from 'pngjs'
import { bytes } from './font.js'
import { attributes } from './attributes.js'
import { truth } from './expressions.js'

export const decoders = new Map([
  ['.jpg', 'jpeg_pipe'],
  ['.jpeg', 'jpeg_pipe'],
  ['.webp', 'webp_pipe'],
  ['.bmp', 'bmp_pipe']
])
function decode(filename, fail) {
  const ext = path.extname(filename).toLowerCase()
  if (fs.statSync(filename).size > 8 * 1024 * 1024) fail('Use an image up to 8 MiB.')
  if (ext === '.png') return fs.readFileSync(filename)
  if (!decoders.has(ext)) fail('Use a local PNG, JPEG, BMP or WebP image. Use <video> for animation.')
  // Pin the demuxer. An arbitrary file cannot select a playlist or network protocol.
  const result = spawnSync(
    process.env.VUEFI_FFMPEG || 'ffmpeg',
    [
      '-nostdin',
      '-v',
      'error',
      '-xerror',
      '-protocol_whitelist',
      'file',
      '-max_pixels',
      '4194304',
      '-threads',
      '1',
      '-f',
      decoders.get(ext),
      '-i',
      filename,
      '-frames:v',
      '1',
      '-c:v',
      'png',
      '-threads',
      '1',
      '-pix_fmt',
      'rgba',
      '-f',
      'image2pipe',
      'pipe:1'
    ],
    { stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 20 * 1024 * 1024, timeout: 15000, windowsHide: true }
  )
  if (result.error?.code === 'ENOENT') fail('Install FFmpeg to import JPEG, BMP or WebP, or use PNG.')
  if (result.status !== 0) fail('Could not decode this image. Use an image up to 2048 × 2048.')
  return result.stdout
}
export function picture(ctx, p) {
  const { build, source } = ctx
  if (!p?.value) source.fail(p, 'Use <img src="./logo.png" />.')
  const resolved = source.resolve(p.value.content, p, '')
  if (build.images.has(resolved)) return build.images.get(resolved)
  const data = decode(resolved, (message) => source.fail(p, message))
  if (data.length < 24 || data.readUInt32BE(16) > 2048 || data.readUInt32BE(20) > 2048)
    source.fail(p, 'Use an image up to 2048 × 2048.')
  let png
  try {
    png = PNG.sync.read(data)
  } catch {
    source.fail(p, 'This file is not a valid PNG.')
  }
  build.imageSize += png.data.length
  if (build.imageSize > 32 * 1024 * 1024) source.fail(p, 'Use up to 32 MiB of decoded image data in total.')
  const id = build.id('picture')
  build.images.set(resolved, id)
  build.imageShapes.set(id, [png.width, png.height])
  build.assets.push(`static const Image ${id} = {${png.width},${png.height},(const u8*)${bytes(png.data)}};`)
  return id
}

function imageValue(ctx, p) {
  if (p?.type === 7) {
    const value = ctx.source.expr(p.exp)
    function get(v) {
      if (v.type === 'StringLiteral') return '&' + picture(ctx, { loc: p.loc, value: { content: v.value } })
      if (v.type === 'ConditionalExpression')
        return `(${truth(ctx, v.test)}?${get(v.consequent)}:${get(v.alternate)})`
      ctx.source.fail(p, `Bind image paths as :src="ready ? './a.png' : './b.png'".`)
    }
    return get(value)
  }
  return '&' + picture(ctx, p)
}
export function mediaQuery(query, fail) {
  function feature(term) {
    if (['screen', 'all'].includes(term)) return '1'
    const orientation = /^\(\s*orientation\s*:\s*(portrait|landscape)\s*\)$/.exec(term)
    if (orientation)
      return orientation[1] === 'portrait' ? '(sys.height>=sys.width)' : '(sys.width>sys.height)'
    const match =
      /^\(\s*(?:(min|max)-)?(width|height|aspect-ratio)\s*:\s*(\d{1,5})(px|\s*\/\s*(\d{1,5}))\s*\)$/.exec(
        term
      )
    if (!match)
      fail('Use a screen width, height, aspect ratio or orientation, for example (min-width: 800px).')
    const [, bound, dimension, a, unit, b] = match
    const op = bound === 'min' ? '>=' : bound === 'max' ? '<=' : '=='
    if (dimension === 'aspect-ratio') {
      if (!Number(a) || !Number(b)) fail('Use two positive numbers, for example (min-aspect-ratio: 16/9).')
      return `((u64)sys.width*${Number(b)}${op}(u64)sys.height*${Number(a)})`
    }
    if (unit !== 'px') fail('Use px for screen dimensions.')
    return `(sys.${dimension}${op}${Number(a)})`
  }
  // Commas separate alternatives. A "not" inverts the entire conjunction.
  const tests = query
    .toLowerCase()
    .split(',')
    .map((raw) => {
      const q = raw.trim()
      const expr = q
        .replace(/^(not|only)\s+/, '')
        .split(/\s+and\s+/)
        .map((term) => feature(term.trim()))
        .join('&&')
      return /^not\s/.test(q) ? `(!(${expr}))` : `(${expr})`
    })
  return '(' + tests.join('||') + ')'
}
function srcset(ctx, p, fallback) {
  if (p?.type !== 6 || !p.value) ctx.source.fail(p, 'Use a static srcset.')
  const entries = p.value.content
    .split(',')
    .map((spec) => {
      const m = /^(.+?)(?:\s+([1-9]\d{0,4})w|\s+1x)?$/.exec(spec.trim())
      if (!m || /\s+\d+x$/.test(m[1]))
        ctx.source.fail(p, 'Use width descriptors, for example srcset="./small.png 400w, ./big.png 800w".')
      return { image: picture(ctx, { loc: p.loc, value: { content: m[1] } }), width: Number(m[2] || 0) }
    })
    .sort((a, b) => a.width - b.width)
  if (entries.length > 1 && entries.some((e) => !e.width))
    ctx.source.fail(p, 'Give each srcset candidate a width descriptor.')
  let code = fallback || '&' + entries.at(-1).image
  for (const entry of entries.slice().reverse())
    code = !entry.width ? '&' + entry.image : `(sys.width<=${entry.width}?&${entry.image}:${code})`
  return code
}
export function pictureChildren(ctx, el) {
  const children = el.children.filter((c) => c.type !== 3 && (c.type !== 2 || c.content.trim()))
  const img = children.pop()
  if (img?.tag !== 'img' || children.some((c) => c.tag !== 'source'))
    ctx.source.fail(el, 'Place <source> alternatives before one fallback <img>.')
  return [{ ...img, alternatives: children }]
}
export function imageNode(ctx, el, a, node, fonts, depth, siblings) {
  const { build, source } = ctx
  const file = a.take('file')
  const src = a.take('src'),
    set = a.take('srcset'),
    alt = a.get('alt')
  if (!set && !src && !file) source.fail(el, 'Use a local image src or srcset.')
  const remote = onlineSource(ctx, src)
  if (remote && (set || file || el.alternatives?.length))
    source.fail(
      el,
      'Use one remote src with an optional local fallback. Keep srcset, picture and :file for local images.'
    )
  const placeholder = remote ? a.take('fallback') : null
  let image = placeholder ? imageValue(ctx, placeholder) : !remote && src ? imageValue(ctx, src) : null
  if (set) image = srcset(ctx, set, null)
  for (const c of (el.alternatives || []).slice().reverse()) {
    const args = attributes(ctx, c)
    const type = args.literal('type')
    if (type && !/^image\/(?:png|jpeg|webp|bmp)$/.test(type)) source.fail(c, 'Use a native image type.')
    const query = mediaQuery(args.literal('media', 'all'), (m) => source.fail(c, m))
    const path = args.take('srcset')
    const selected = path ? srcset(ctx, path) : imageValue(ctx, args.take('src'))
    image = `((${query})?${selected}:${image || 0})`
    args.finish()
  }
  if (alt) build.view.push(`${node}->aria=${alt};`)
  if (remote) {
    const referenced = el.props.some((p) => p.name === 'ref')
    if (ctx.loop && referenced)
      source.fail(el, 'Use an image ref outside v-for or listen to @load and @error on each image.')
    build.onlineImages += build.occurrences(ctx.loop)
    build.view.push(
      `if(action<0)picture_queue(${node},${a.value(src, 'string')},${image || 0},${Number(referenced)});`
    )
  } else bindImage(ctx, el, a, node, image, file)
  dimensions(a, node, build)
  if (el.children.length) source.fail(el, 'This element cannot have children.')
  const map = a.literal('usemap')
  if (map) {
    const entry = map.startsWith('#') && source.maps.get(map.slice(1))
    if (!entry) source.fail(el, 'Use # followed by a map name in this component.')
    entry.used = true
    siblings({ ...ctx, inMap: true }, entry.children, node, fonts, depth + 1)
  }
}
export function dimensions(a, node, build) {
  for (const field of ['width', 'height']) {
    const value = a.get(field, 'number')
    if (value) build.view.push(`if(!${node}->s.${field})${node}->s.${field}=clamp(${value},1,8192);`)
  }
}
export function area(ctx, el, a, node) {
  const { source, build } = ctx
  if (!ctx.inMap) source.fail(el, 'Place area in a map referenced by an image.')
  const alt = a.get('alt')
  if (alt) build.view.push(`${node}->aria=${alt};`)
  const shape = a.literal('shape', 'rect')
  const coords = a
    .literal('coords', '')
    .trim()
    .split(/[\s,]+/)
    .filter(Boolean)
  const valid =
    (shape === 'rect' && coords.length === 4) ||
    (shape === 'circle' && coords.length === 3) ||
    (shape === 'poly' && coords.length >= 6 && coords.length <= 128 && coords.length % 2 === 0) ||
    (shape === 'default' && coords.length === 0)
  if (!valid || coords.some((v) => !/^\d+$/.test(v) || Number(v) > 8192))
    source.fail(
      el,
      'Use rect (x1,y1,x2,y2), circle (x,y,r), poly (3..64 points) or default without coordinates.'
    )
  const points = coords.map(Number)
  if (
    (shape === 'rect' && (points[0] >= points[2] || points[1] >= points[3])) ||
    (shape === 'circle' && !points[2])
  )
    source.fail(el, 'Give the area a positive size.')
  const id = build.id('region')
  build.assets.push(`static const int ${id}[]={${points.length},${points.join(',')}};`)
  build.view.push(`${node}->region=${id};`)
}

export function bindImage(ctx, el, a, node, image, file) {
  const { build, source } = ctx
  const watched = el.props.some(
    (p) => p.name === 'ref' || (p.name === 'on' && ['load', 'error'].includes(p.arg?.content))
  )
  if (file || watched) {
    if (ctx.loop)
      source.fail(el, 'Place a single image with a file binding, ref or load event outside v-for.')
    if (file && file.type !== 7) source.fail(file, 'Bind a path from the picker with :file="path".')
    if (file && build.bitmapCount >= 4) source.fail(file, 'Use at most four dynamic images at a time.')
    if (file) {
      build.features.add('VOLUMES')
      build.features.add('ANIMATION')
    }
    const path = file ? a.value(file, 'string') : '0'
    const slot = build.pictureCount++,
      id = file ? build.bitmapCount++ : -1
    build.view.push(`if(action<0)picture_bind(${node},${slot},${id},${path},${image || 0});`)
  } else build.view.push(`${node}->image=${image};`)
}
