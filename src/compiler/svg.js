import fs from 'node:fs'
import { colorLiteral } from './colors.js'
import { parse } from '@vue/compiler-dom'
import { attributes, attrName, common } from './attributes.js'
import { expr, scalar, truth } from './expressions.js'
import { allocateSurface, fontForDrawing, vectorBuffer } from './canvas.js'
import { presentation, paintPath, geometry, literalNumber } from './svg-style.js'
import { numericList, pathPoints } from './svgpath.js'
import { boundContour } from './svg-bindings.js'
import { bindImage } from './images.js'

const children = (el) => el.children.filter((c) => c.type !== 3 && (c.type !== 2 || c.content.trim()))
const attr = (el, name) => el.props.find((p) => p.type === 6 && p.name === name)
const eventNode = (el) =>
  el.props.some((p) => (p.type === 7 && p.name === 'on') || ['tabindex', 'title'].includes(p.name))
const group = (tag) => ['g', 'symbol', 'template'].includes(tag)

export function importSVG(ctx, el) {
  if (el.tag !== 'img') return el
  const p = attr(el, 'src'),
    spec = p?.value?.content
  if (!spec || (!/\.svg$/i.test(spec) && !/^https?:\/\/[^?#]+\.svg[?#]/i.test(spec))) return el
  const path = ctx.source.resolve(spec, p, '.svg')
  if (fs.statSync(path).size > 1024 * 1024) ctx.source.fail(p, 'Use an SVG file up to 1 MiB.')
  ctx.build.dependencies.add(path)
  const data = fs.readFileSync(path, 'utf8').replace(/^\s*<\?xml[^?]*\?>/, '')
  if (/<!DOCTYPE|<!ENTITY/i.test(data))
    ctx.source.fail(p, 'Export a plain SVG without a document type or custom entities.')
  const fail = (e) => ctx.source.fail(p, spec + ' · ' + e.message)
  const elements = children(parse(data, { parseMode: 'html', onError: fail, onWarn: fail }))
  const root = elements[0]
  if (elements.length !== 1 || root.tag !== 'svg') ctx.source.fail(p, 'Use one SVG root in ' + spec + '.')
  // An image file is data. It cannot bind to the surrounding component.
  function validate(node, depth) {
    if (depth > 32 || node.type === 5 || node.props?.some((a) => a.type !== 6) || node.tag === 'image')
      ctx.source.fail(p, 'External SVGs must be static and self-contained.')
    for (const child of node.children || []) validate(child, depth + 1)
  }
  validate(root, 0)
  const props = el.props
    .filter((a) => a !== p)
    .map((a) => (a.name === 'alt' ? { ...a, name: 'aria-label' } : a))
  const explicit = new Set(props.map(attrName))
  for (const a of root.props) if (!explicit.has(a.name)) props.push(a)
  return { ...el, props, tag: 'svg', styleTag: 'img', children: root.children }
}

function contour(ctx, el, a, scene) {
  const { source, build } = ctx,
    { s, box } = scene
  const need = (name, fallback) => geometry(ctx, a, name, fallback, /y|height/.test(name) ? box[3] : box[2])
  const fail = (msg) => source.fail(el, msg)
  const out = (cmd) => build.view.push(cmd)
  if (el.tag === 'rect') {
    const x = need('x', 0),
      y = need('y', 0),
      w = need('width'),
      h = need('height')
    const rx = need('rx', ''),
      ry = need('ry', rx)
    out(`v_svg_rect(${s},${x},${y},${w},${h},${rx || ry || 0},${ry || rx || 0});`)
  } else if (['circle', 'ellipse'].includes(el.tag)) {
    const x = need('cx', 0),
      y = need('cy', 0),
      rx = need(el.tag === 'circle' ? 'r' : 'rx')
    const ry = el.tag === 'circle' ? rx : need('ry')
    out(`v_ellipse(${s},${x},${y},${rx},${ry},0,0,2*V_PI,0);v_close(${s});`)
  } else if (el.tag === 'line') {
    out(`v_move(${s},${need('x1', 0)},${need('y1', 0)});v_line(${s},${need('x2', 0)},${need('y2', 0)});`)
  } else if (['path', 'polyline', 'polygon'].includes(el.tag)) {
    const binding = el.tag === 'path' ? 'd' : 'points'
    if (a.find(binding)?.type === 7) return boundContour(ctx, el, a.take(binding), s)
    let points
    if (el.tag === 'path') points = pathPoints(a.literal('d', ''), fail)
    else {
      const data = numericList(a.literal('points', ''), fail)
      if (data.length % 2 || data.length < (el.tag === 'polygon' ? 6 : 4))
        fail('Provide SVG coordinates in x,y pairs.')
      points = []
      for (let j = 0; j < data.length; j += 2) points.push([data[j], data[j + 1], Number(j === 0)])
      if (el.tag === 'polygon') points.push([data[0], data[1], 0, 1])
    }
    if (points.length > 2048) fail('Use at most 2048 points in one shape.')
    const name = build.id('contour')
    build.assets.push(
      `static const Vertex ${name}[]={${points.map(([x, y, m, closed = 0]) => `{${+x.toFixed(5)},${+y.toFixed(5)},${m},${closed}}`).join(',')}};`
    )
    out(`v_path(${s},${name},COUNT(${name}));`)
  } else fail(`Unsupported SVG <${el.tag}>. See docs/graphics.md.`)
}
// A layer lives for one SVG subtree. Siblings at the same nesting level
// share it. The source of a mask never contributes interactive hit regions.
function masks(ctx, el, a, scene, depth) {
  const { s, box } = scene
  const { source, build } = ctx
  const push = (code) => build.view.push(code)
  let layer = scene.layer
  function start(mode) {
    if (scene.maskMode) source.fail(el, 'Apply nested SVG masks to separate groups, outside the mask source.')
    if (layer >= 8) source.fail(el, 'Use at most eight nested SVG coverage layers.')
    const bytes = scene.area
    const id = (scene.buffers[layer] ??= vectorBuffer(ctx, el, bytes, 'svg_mask'))
    layer++
    push(`{Brush subject=v_mask_start(${s},${id},${mode});`)
    return () => push(`v_mask_end(${s},subject,${id});}`)
  }
  for (const [prop, kind] of [
    ['clip-path', 'clipPath'],
    ['mask', 'mask']
  ]) {
    const raw = a.literal(prop, 'none')
    if (raw === 'none') continue
    const ref = /^url\(#([-\w.]+)\)$/.exec(raw)
    const def = ref && scene.defs.get(ref[1])
    if (def?.tag !== kind) source.fail(el, `Use ${prop}="url(#name)" referencing a local <${kind}> in defs.`)
    const p = attributes(ctx, def)
    p.take('id')
    const clip = kind === 'clipPath'
    const type = clip ? 'clip' : p.literal('mask-type', 'luminance')
    const mode = clip ? 3 : type === 'alpha' ? 1 : type === 'luminance' ? 2 : 0
    if (!mode) source.fail(def, 'Use mask-type="alpha" or "luminance".')
    const units = clip ? 'clipPathUnits' : 'maskContentUnits'
    if (p.literal(units, 'userSpaceOnUse') !== 'userSpaceOnUse')
      source.fail(def, `Use ${units}="userSpaceOnUse".`)
    if (!clip) {
      const region = p.literal('maskUnits', 'objectBoundingBox')
      if (!['objectBoundingBox', 'userSpaceOnUse'].includes(region))
        source.fail(def, 'Invalid SVG maskUnits.')
      if (def.props.some((k) => ['x', 'y', 'width', 'height'].includes(attrName(k)))) {
        if (region !== 'userSpaceOnUse')
          source.fail(def, 'Set maskUnits="userSpaceOnUse" to set mask bounds.')
        const end = start(3)
        const rect = ['x', 'y', 'width', 'height'].map((name, i) =>
          geometry(ctx, p, name, box[i], box[(i % 2) + 2])
        )
        push(`${s}->path.count=0;v_rect(${s},${rect.join(',')});v_fill(${s},0,0);`)
        end()
      }
    }
    const end = start(mode)
    const maskScene = { ...scene, maskMode: mode }
    const state = presentation(ctx, def, p, maskScene, { fill: '0xff000000u', stroke: null })
    p.finish()
    paintChildren(ctx, children(def), maskScene, state, depth + 1)
    end()
  }
  return layer === scene.layer ? scene : { ...scene, layer }
}
function shape(ctx, el, scene, parent, depth) {
  const { source, build } = ctx,
    { s, node, api } = scene
  if (++build.elements > 2048 || depth > 14) source.fail(el, 'Too many nested or expanded SVG shapes.')
  const a = attributes(ctx, el)
  const push = (code) => build.view.push(code)
  const variable = eventNode(el) ? build.id('shape') : null
  if (scene.maskMode && variable)
    source.fail(el, 'Put events on the visible shape, outside a mask or clipPath.')
  push(`{v_save(${s});`)
  if (variable) {
    build.nodes += build.occurrences(ctx.loop)
    push(
      `Node *${variable}=begin_node(BOX,${node},${build.elements},${ctx.loop || 0});if(fault)return;${variable}->s.outline_width=1;`
    )
    common(ctx, el, variable, 'BOX', a)
    push(`int target=${s}->target;v_region(${s},${variable});`)
    push('if(!' + variable + '->hidden){')
  } else a.take('id')
  const state = presentation(ctx, el, a, scene, parent)
  scene = masks(ctx, el, a, scene, depth)
  const tag = el.tag
  const kids = children(el).filter((c) => !['title', 'desc'].includes(c.tag))
  if (group(tag)) paintChildren(ctx, kids, scene, state, depth + 1)
  else if (tag === 'use') {
    const href = a.literal('href') || a.literal('xlink:href')
    const ref = href?.startsWith('#') && scene.defs.get(href.slice(1))
    if (!ref || ['mask', 'clipPath', 'linearGradient', 'radialGradient'].includes(ref.tag))
      source.fail(el, 'Reference a local shape in defs with href="#name".')
    push(`v_translate(${s},${geometry(ctx, a, 'x', 0)},${geometry(ctx, a, 'y', 0)});`)
    shape(ctx, ref, scene, state, depth + 1)
  } else if (tag === 'image') {
    if (scene.maskMode === 3) source.fail(el, 'Use vector shapes or text in clipPath.')
    const href = a.take('href') || a.take('xlink:href')
    const id = api.picture(ctx, href)
    const coords = ['x', 'y', 'width', 'height'].map((name, i) =>
      geometry(ctx, a, name, i < 2 ? 0 : id + '.' + name)
    )
    push(`v_bitmap(${s},&${id},0,0,0,${id}.width,${id}.height,${coords.join(',')},0);`)
  } else if (tag === 'text') {
    const bold = Number(['bold', '700'].includes(state.weight)),
      size = state.size
    fontForDrawing(build, size, bold)
    const anchor = ['start', 'middle', 'end'].indexOf(state.anchor)
    push(`int text_start=used;v_font(${s},${size},${bold});${s}->brush.align=${anchor};`)
    api.text(ctx, kids, [size + '/' + bold])
    push('append_char(0);')
    paintPath(ctx, state, scene, { x: geometry(ctx, a, 'x', 0), y: geometry(ctx, a, 'y', 0) })
    push('used=text_start;')
  } else {
    if (kids.length) source.fail(el, 'Put shapes inside <g>.')
    push(`${s}->path.count=0;`)
    contour(ctx, el, a, scene)
    paintPath(ctx, state, scene)
  }
  a.finish()
  if (variable) push(`}${s}->target=target;end_node(${variable});`)
  push(`v_restore(${s});}`)
}
function paintChildren(ctx, list, scene, state, depth) {
  const { source, build } = ctx
  let branch = false
  for (const el of list) {
    if (el.type !== 1) source.fail(el, 'Place SVG text inside a text element.')
    if (['defs', 'title', 'desc'].includes(el.tag)) continue
    const structural = el.props.filter(
      (p) => p.type === 7 && ['for', 'if', 'else-if', 'else'].includes(p.name)
    )
    const [p] = structural
    if (structural.length > 1 || (p && (p.modifiers.length || p.arg)))
      source.fail(el, 'Use a single unmodified structural directive per SVG element.')
    let scope = ctx
    if (p?.name === 'for') {
      scope = scene.api.loop(ctx, p)
      const key = el.props.find((p) => p.rawName === ':key')
      const v = key ? expr(scope, source.expr(key.exp)) : { type: 'number', code: scope.index }
      if (!scalar(v)) source.fail(el, 'Use a scalar SVG shape key.')
      build.view.push(
        `u64 ${scope.loop}=node_key(${ctx.loop || 0},${v.type === 'string' ? 'text_key(' + v.code + ')' : '(u32)(' + v.code + ')'});`
      )
    } else if (p) {
      if (p.name !== 'if' && !branch) source.fail(el, 'Place v-else next to v-if.')
      build.view.push(
        (p.name === 'if' ? '' : 'else ') +
          (p.name === 'else' ? '' : `if(${truth(ctx, source.expr(p.exp))})`) +
          '{'
      )
    }
    branch = p?.name === 'if' || p?.name === 'else-if'
    shape(scope, el, scene, state, depth)
    if (p) build.view.push('}')
  }
}

export function svgNode(ctx, el, a, node, api) {
  const { source, build } = ctx
  const push = (code) => build.view.push(code)
  const raw = a.literal('viewBox')
  const box = raw ? numericList(raw, (m) => source.fail(el, m)) : null
  if (box && (box.length !== 4 || box[2] <= 0 || box[3] <= 0))
    source.fail(el, 'Use a viewBox with positive width and height.')
  for (const name of ['xmlns', 'xmlns:xlink', 'version']) a.literal(name)
  function size(name, base) {
    const p = a.take(name)
    if (!p) return Math.max(1, Math.round(base))
    if (p.type === 7 || /^\d+%$/.test(p.value?.content)) {
      const value =
        p.type === 7
          ? `clamp(${a.value(p, 'number')},1,8192)`
          : String(-literalNumber(ctx, p, p.value.content, 100))
      if (p.type === 6 && (Number(value) >= 0 || Number(value) < -100))
        source.fail(p, 'Use a size from 1% to 100%.')
      push(`if(!${node}->s.${name})${node}->s.${name}=${value};`)
      return Math.max(1, Math.round(base))
    }
    return Math.round(literalNumber(ctx, p, p.value?.content))
  }
  const width = size('width', box?.[2] || 300),
    height = size('height', box?.[3] || 150)
  const defs = new Map()
  const list = children(el)
  for (const c of list) {
    if (c.tag === 'title' || c.tag === 'desc') {
      if (c.children.some((k) => k.type !== 2)) source.fail(c, 'Use plain SVG metadata.')
      const key = c.tag === 'title' ? 'title' : 'aria'
      push(
        `if(!${node}->${key})${node}->${key}=${source.literal(c.children.map((k) => k.content).join(''), c)};`
      )
      if (key === 'title') fontForDrawing(build, 16)
    }
    if (c.tag !== 'defs') continue
    for (const entry of children(c)) {
      const id = entry.props && attr(entry, 'id')?.value?.content
      if (!id || defs.has(id)) source.fail(entry, 'Give each item in defs a unique id.')
      if (
        ![
          'symbol',
          'g',
          'path',
          'circle',
          'line',
          'ellipse',
          'rect',
          'polygon',
          'polyline',
          'clipPath',
          'mask',
          'linearGradient',
          'radialGradient'
        ].includes(entry.tag)
      )
        source.fail(entry, 'Unsupported SVG definition.')
      defs.set(id, entry)
    }
  }
  const interactive = (el) => el.type === 1 && (eventNode(el) || el.children.some(interactive))
  const hits = list.some(interactive)
  const { code: s } = allocateSurface(ctx, el, width, height, hits)
  const scene = {
    node,
    s,
    defs,
    api,
    box: box || [0, 0, width, height],
    buffers: [],
    layer: 0,
    area: width * height
  }
  const fit = a.literal('preserveAspectRatio', 'xMidYMid meet')
  if (!['none', 'xMidYMid', 'xMidYMid meet', 'xMidYMid slice', 'xMinYMin meet'].includes(fit))
    source.fail(el, 'Use none, xMidYMid meet or xMidYMid slice.')
  if (el.styleTag === 'img') bindImage(ctx, el, a, node, `&${s}->image`, a.take('file'))
  else push(`${node}->image=&${s}->image;${node}->mask=${s}->hits;`)
  // Shape nodes own the same identities during render and event routing.
  // Non-interactive vectors never need to be redrawn in an action pass.
  const staticFile = el.styleTag === 'img' && !hits
  if (staticFile) push(`{static int ready;if(action<0&&!ready){ready=1;`)
  else if (!hits) push('if(action<0){')
  push(`v_reset(${s},1);`)
  if (box) {
    const sx = width / box[2],
      sy = height / box[3],
      k = fit.endsWith('slice') ? Math.max(sx, sy) : Math.min(sx, sy)
    const x = fit === 'none' ? sx : k,
      y = fit === 'none' ? sy : k,
      center = fit.startsWith('xMid')
    if (!Number.isFinite(x + y) || x > 65536 || y > 65536) source.fail(el, 'SVG viewBox scale is too large.')
    const tx = (center ? (width - x * box[2]) / 2 : 0) - x * box[0],
      ty = (center ? (height - y * box[3]) / 2 : 0) - y * box[1]
    push(`v_transform(${s},(Affine){${x},0,0,${y},${tx},${ty}});`)
  }
  const color = a.take('color')
  if (color) {
    if (!color.value) source.fail(color, 'Use a literal currentColor base.')
    push(`${node}->s.color=${colorLiteral(color.value.content, (m) => source.fail(color, m))}&0xffffff;`)
  }
  const state = presentation(ctx, el, a, scene, { fill: '0xff000000u', stroke: null })
  paintChildren(ctx, list, masks(ctx, el, a, scene, 0), state, 1)
  if (!hits) push(staticFile ? '}}' : '}')
}
