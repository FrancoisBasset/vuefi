import { collectFrames } from './navigation.js'
import { isOutlet, isLink } from './router/records.js'
import { outlet, routerLink } from './router/views.js'
import { dynamic, spreadBindings } from './dynamic.js'
import { transitionChild } from './transition.js'
import { arrayItem } from './state.js'
import { moduleList } from './modules/bridge.js'
import { mathTree, formula } from './mathml.js'
import { svgNode, importSVG } from './svg.js'
import { canvasNode } from './canvas.js'
import { documentTags, inlineFlow, semantics } from './semantics.js'
import { collectSlots, projectSlot, contentNodes } from './slots.js'
import { area, picture, imageNode, pictureChildren } from './images.js'
import { animatedImage, embedded } from './embedded.js'
import { alphabet } from './font.js'
import { expr, num, scalar, str, truth } from './expressions.js'
import { setup } from './script.js'
import { cascade, matchStyles, generatedNode } from './cascade.js'
import { defaultFont } from './styles.js'
import { classBindings } from './selectors.js'
import { compileMedia } from './media.js'
import { attributes, common } from './attributes.js'
import { compileField, compileRole, inputKind, inputType } from './fields.js'

export const tags = new Map([
  ...documentTags,
  ...Object.entries({
    div: 'BOX',
    html: 'BOX',
    body: 'BOX',
    picture: 'BOX',
    area: 'BOX',
    iframe: 'BOX',
    embed: 'BOX',
    object: 'BOX',
    form: 'BOX',
    fieldset: 'BOX',
    legend: 'LABEL',
    textarea: 'INPUT',
    select: 'INPUT',
    output: 'LABEL',
    details: 'BOX',
    summary: 'BUTTON',
    dialog: 'BOX',
    progress: 'GAUGE',
    meter: 'GAUGE',
    main: 'BOX',
    section: 'BOX',
    header: 'BOX',
    footer: 'BOX',
    nav: 'BOX',
    p: 'LABEL',
    span: 'LABEL',
    label: 'LABEL',
    h1: 'TITLE',
    h2: 'SUBTITLE',
    button: 'BUTTON',
    input: 'INPUT',
    video: 'MEDIA',
    audio: 'MEDIA',
    svg: 'PICTURE',
    canvas: 'PICTURE',
    img: 'PICTURE'
  })
])
const directive = (el, name) => el.props.find((p) => p.type === 7 && p.name === name)
const branches = ['if', 'else-if', 'else']
const structural = (p) => p.type === 7 && [...branches, 'for'].includes(p.name)

function expression(ctx, p) {
  if (!p.exp?.content) ctx.source.fail(p, 'Provide a value for ' + p.rawName + '.')
  return ctx.source.expr(p.exp)
}

function declaresClass(source) {
  return source.program.body.some((n) =>
    n.declarations?.some(({ init }) => {
      if (init?.callee?.name !== 'defineProps') return false
      const arg = init.arguments[0]
      return (
        arg?.properties?.some((p) => p.key.name === 'class') ||
        arg?.elements?.some((p) => p?.value === 'class')
      )
    })
  )
}
function component(ctx, el, parent, fonts, depth) {
  const forwarded = []
  const props = new Map(),
    listeners = new Map()
  const slots = collectSlots(ctx, el)
  for (const p of el.props) {
    if (structural(p) || p.rawName === ':key' || (p.type === 7 && p.name === 'slot')) continue
    if (p.type === 7 && p.name === 'model') {
      if (p.modifiers.length || (p.arg && !p.arg.isStatic))
        ctx.source.fail(p, 'Use an unmodified v-model with a static name.')
      const name = p.arg?.content || 'modelValue'
      const model = expr(ctx, expression(ctx, p))
      if (!model.mutable || !scalar(model) || props.has(name) || listeners.has('update:' + name))
        ctx.source.fail(p, 'Use a unique writable ref for component v-model.')
      props.set(name, model)
      listeners.set('update:' + name, { ctx, node: p, model })
      continue
    }
    const name = p.type === 6 ? p.name : p.arg?.content
    if (!name || (p.type === 7 && (!p.arg.isStatic || p.modifiers.length)))
      ctx.source.fail(p, 'Use a static prop or event name.')
    if (
      name === 'class' &&
      ctx.build.theme &&
      (p.type === 6 || p.name === 'bind') &&
      !declaresClass(ctx.build.load(ctx.imports.get(el.tag)))
    ) {
      forwarded.push(p)
      continue
    }
    if (p.type === 7 && p.name === 'on' ? listeners.has(name) : props.has(name))
      ctx.source.fail(p, `Duplicate component binding "${name}".`)
    if (p.type === 6 && p.value) props.set(name, str(ctx.source.literal(p.value.content, p)))
    else if (p.name === 'bind') props.set(name, expr(ctx, expression(ctx, p)))
    else if (p.name === 'on') listeners.set(name, { ctx, node: expression(ctx, p) })
    else ctx.source.fail(p, 'Pass a string, a bound prop or an event handler.')
  }
  return instantiate(
    ctx.build,
    ctx.imports.get(el.tag),
    props,
    listeners,
    ctx.loop,
    parent,
    fonts,
    depth,
    slots,
    { ctx, forwarded }
  )
}

function loop(ctx, p) {
  const { source, build } = ctx
  const parsed = p.forParseResult
  if (!parsed?.value || parsed.index || !parsed.source) source.fail(p, 'Use v-for="(item, index) in items".')
  const list = moduleList(ctx, p, expr(ctx, source.expr(parsed.source)))
  const id = build.id('i'),
    end = build.id('limit')
  const vars = new Map(ctx.vars)
  function alias(a, value) {
    if (!/^[a-zA-Z_$][\w$]*$/.test(a.content) || vars.has(a.content) || a.content === 'uefi')
      source.fail(a, 'Pick a fresh identifier for each loop variable.')
    vars.set(a.content, value)
  }
  if (list.type === 'array') alias(parsed.value, arrayItem(list, id, true))
  else if (list.type === 'number') alias(parsed.value, num(`(${id}+1)`))
  else source.fail(p, 'Iterate over a number, a literal array variable or uefi.files.')
  if (parsed.key) alias(parsed.key, num(id))
  // Only fold literal counts. Runtime expressions keep the normal maximum.
  // The lexical loop ID follows nested components and projected slots.
  const limit = list.type === 'array' ? list.length : list.code
  const factor = /^\d+$/.test(String(limit)) ? Math.max(1, Number(limit)) : 512
  const iteration = build.id('iteration')
  build.loopBounds.set(iteration, Math.min(512, build.occurrences(ctx.loop) * factor))
  const count = list.type === 'array' ? list.length : `loop_count(${list.code})`
  build.view.push(`for (int ${id}=0, ${end}=${count}; ${id}<${end} && !fault; ++${id}) {`)
  return { ...ctx, vars, loop: iteration, index: id }
}

function keyedLoop(ctx, el, scope) {
  const key = el.props.find((p) => p.rawName === ':key')
  const value = key ? expr(scope, expression(scope, key)) : num(scope.index)
  if (!scalar(value)) ctx.source.fail(key, 'Use a scalar :key on the element with v-for.')
  const code = value.type === 'string' ? `text_key(${value.code})` : `(u32)(${value.code})`
  ctx.build.view.push(`u64 ${scope.loop} = node_key(${ctx.loop || 0}, ${code});`)
}

function cased(chars) {
  return typeof chars === 'string' && chars !== alphabet ? chars.toLowerCase() + chars.toUpperCase() : ''
}
function includeChars(build, fonts, chars) {
  for (const key of fonts) for (const c of chars + cased(chars)) build.fonts.get(key).add(c)
}

function text(ctx, children, fonts, preserve = false, inline = false) {
  const { source, build } = ctx
  for (let i = 0; i < children.length; i++) {
    const c = children[i]
    if (c.type === 2) {
      let value = preserve ? c.content.replaceAll('\t', '    ') : c.content.replace(/[\t \n\r\f]+/g, ' ')
      if (!preserve && !inline) {
        if (!i) value = value.trimStart()
        if (i === children.length - 1) value = value.trimEnd()
      }
      includeChars(build, fonts, value)
      build.view.push(`append_str(${source.literal(value, c)});`)
    } else if (c.type === 5) {
      const value = expr(ctx, source.expr(c.content))
      const digits = value.type === 'number' || ['sys.clock', 'sys.date', 'sys.version'].includes(value.code)
      includeChars(build, fonts, digits ? '-0123456789:.' : value.type === 'boolean' ? 'truefalse' : alphabet)
      if (value.type === 'number') build.view.push(`append_int(${value.code});`)
      else if (value.type === 'boolean') build.view.push(`append_str(${value.code} ? L"true" : L"false");`)
      else if (value.type === 'string') build.view.push(`append_str(${value.code});`)
      else source.fail(c, 'Interpolate a string, a number or a boolean.')
    } else source.fail(c, 'This element accepts text and interpolations only. Wrap siblings in a <div>.')
  }
}

function element(ctx, el, parent, inherited, depth) {
  const { source, build } = ctx
  if (depth > 40 || ++build.elements > 2048) source.fail(el, 'Too many nested or expanded elements.')
  const key = el.props.find((p) => p.rawName === ':key')
  if (key && !directive(el, 'for')) source.fail(key, 'Use a scalar :key on the element with v-for.')
  el = spreadBindings(ctx, el)
  if (ctx.imports.has(el.tag)) return component(ctx, el, parent, inherited, depth)
  if (isOutlet(el.tag)) return outlet(ctx, el, parent, inherited, depth, instantiate, element)
  if (isLink(el.tag)) el = routerLink(ctx, el)
  if (el.tag === 'component' || el.tag === 'Component')
    return dynamic(ctx, el, parent, inherited, depth, element)
  if (el.tag === 'Transition' || el.tag === 'transition')
    return transitionChild(ctx, el, parent, inherited, depth, element)
  if (el.tag === 'slot') return projectSlot(ctx, el, parent, inherited, depth, siblings)
  if (el.tag === 'template') {
    const a = attributes(ctx, el)
    a.finish()
    if (!parent) source.fail(el, 'Place a template fragment inside a native root.')
    return siblings(ctx, contentNodes(el.children), parent, inherited, depth + 1)
  }
  if (el.tag === 'datalist') {
    const name = el.props.find((p) => p.type === 6 && p.name === 'id')?.value?.content
    if (!name || el.props.length !== 1) source.fail(el, 'Provide a single static id for this datalist.')
    function refers(node) {
      return (
        (node.tag === 'input' && node.props.some((p) => p.name === 'list' && p.value?.content === name)) ||
        node.children.some((c) => c.type === 1 && refers(c))
      )
    }
    if (!refers(source.template))
      source.fail(el, 'Reference this datalist with list="' + name + '" on an input.')
    return
  }
  if (el.tag === 'math' && !el.formula) el = mathTree(ctx, el)
  el = importSVG(ctx, animatedImage(el))
  const external = ['object', 'iframe', 'embed'].includes(el.tag)
  let kind = el.choice ? 'LABEL' : el.formula ? (el.formula.token ? 'LABEL' : 'BOX') : tags.get(el.tag)
  if (!kind) source.fail(el, `Unsupported <${el.tag}>. Use a native tag or import a .vue component.`)
  if (el.tag === 'input') kind = inputKind(ctx, el)
  const children = el.tag === 'picture' ? pictureChildren(ctx, el) : el.children.filter((c) => c.type !== 3)
  const a = attributes(ctx, el)
  const node = build.id('node')
  const container =
    !el.choice &&
    !el.formula &&
    !external &&
    ['BOX', 'LABEL', 'BUTTON', 'TITLE', 'SUBTITLE'].includes(kind) &&
    ![
      'input',
      'area',
      'br',
      'wbr',
      'hr',
      'col',
      'colgroup',
      'ruby',
      'rt',
      'rp',
      'table',
      'thead',
      'tbody',
      'tfoot',
      'tr',
      'picture'
    ].includes(el.tag)
  const styles = matchStyles(ctx, el, a, node, container)
  const decorated = styles.before.length || styles.after.length
  if (decorated) {
    const content = el.props.find((p) => p.rawName === 'v-text')
    if (content) {
      a.rest.delete(content)
      if (children.length) source.fail(content, 'Choose v-text or child content.')
      children.push({ type: 5, content: content.exp, loc: content.loc })
    }
  }
  const nested = decorated || children.some((c) => c.type === 1)
  if (
    !external &&
    kind === 'BOX' &&
    !nested &&
    children.some((c) => c.type === 5 || (c.type === 2 && c.content.trim()))
  )
    kind = 'LABEL'
  if (['LABEL', 'BUTTON', 'TITLE', 'SUBTITLE'].includes(kind) && nested) kind = 'BOX'
  build.nodes += build.occurrences(ctx.loop)
  build.view.push(
    `{Node *${node}=begin_node(${kind},${parent || 0},${build.elements},${ctx.loop || 0});if(fault)return;`
  )
  if (parent && el.tag !== 'summary')
    build.view.push(`if(${parent}->role==ROLE_DETAILS&&!${parent}->state->open)${node}->hidden=1;`)
  const flow = !external && kind === 'BOX' && (el.choice || inlineFlow(el, children))
  const preserve = ctx.preserve || el.tag === 'pre'
  const draw = el.tag === 'canvas' && el.props.find((p) => p.name === 'on' && p.arg?.content === 'draw')
  if (draw) a.rest.delete(draw)
  common(ctx, el, node, kind, a)
  if (el.choice) build.view.push(`${node}->disabled|=choices[choice_count-1].disabled;${node}->s.inert=1;`)
  const { fonts, cssParent } = cascade(
    ctx,
    el,
    a,
    node,
    kind,
    inherited,
    !parent,
    el.tag === 'input' ? inputType(ctx, el) : '',
    styles
  )
  // Text runs, including those wrapped to make room for a pseudo-element,
  // dispatch to the element which owns them.
  if (el.implicit) build.view.push(`${node}->s.inert=1;`)
  if (el.transition) build.view.push(`if(!${el.transition.id}.show)${node}->s.inert=1;`)
  ctx = { ...ctx, cssParent }
  semantics(ctx, el, a, node, kind, flow)
  if (el.formula) formula(ctx, el, a, node)
  const api = { loop, text, picture, keyedLoop, element, depth }
  compileRole(ctx, el, kind, a, node, api)
  if ((el.tag === 'button' || el.tag === 'label') && kind === 'BOX')
    build.view.push(`${node}->interactive=1;`)
  if (external) embedded(ctx, el, a, node, fonts, depth, { siblings, instantiate, contentNodes })
  else if (el.tag === 'svg') svgNode(ctx, el, a, node, api)
  else if (el.tag === 'canvas') canvasNode(ctx, el, a, node, draw)
  else if (el.tag === 'area') area(ctx, el, a, node)
  else if (kind === 'INPUT') compileField(ctx, el, a, node, fonts, api)
  else if (kind === 'MEDIA') compileMedia(ctx, el, node, picture)
  else if (kind === 'PICTURE') imageNode(ctx, el, a, node, fonts, depth, siblings)
  else if (kind === 'BOX') {
    const list = contentNodes(children, flow)
    if (el.tag === 'q') {
      list.unshift({
        type: 1,
        tag: 'span',
        props: [],
        children: [{ type: 2, content: '“', loc: el.loc }],
        loc: el.loc
      })
      list.push({
        type: 1,
        tag: 'span',
        props: [],
        children: [{ type: 2, content: '”', loc: el.loc }],
        loc: el.loc
      })
    }
    generatedNode(ctx, styles.before, fonts)
    siblings({ ...ctx, preserve, phrased: flow && !el.choice }, list, node, fonts, depth + 1)
    generatedNode(ctx, styles.after, fonts)
  } else if (kind === 'BUTTON' && el.tag === 'input') {
    const type = inputType(ctx, el)
    const value = a.get(
      'value',
      'string',
      source.literal(type === 'reset' ? 'Reset' : type === 'submit' ? 'Submit' : 'Button', el)
    )
    includeChars(build, fonts, alphabet)
    build.view.push(`${node}->value=${value};append_str(${node}->value);`)
  } else if (kind !== 'GAUGE') {
    if (el.tag === 'q') {
      includeChars(build, fonts, '“”')
      build.view.push('append_char(0x201c);')
    }
    const content = el.props.find((p) => p.rawName === 'v-text')
    if (content) {
      a.rest.delete(content)
      if (children.length) source.fail(content, 'Choose v-text or child content.')
      text(ctx, [{ type: 5, content: content.exp }], fonts)
    } else text(ctx, children, fonts, preserve, el.implicit || ctx.phrased)
    if (el.tag === 'q') build.view.push('append_char(0x201d);')
  } else if (children.some((c) => c.type === 1)) source.fail(el, 'Put a progress label outside the control.')
  a.finish()
  build.view.push(`end_node(${node});}`)
}

function siblings(ctx, children, parent, fonts, depth) {
  let previous
  for (const el of children) {
    const branch = el.props.filter((p) => p.type === 7 && branches.includes(p.name))
    const b = branch[0],
      forProp = directive(el, 'for')
    if (branch.length > 1 || (b && forProp))
      ctx.source.fail(el, 'Separate the condition and loop using a wrapper element.')
    if (!parent && (b || forProp))
      ctx.source.fail(el, 'Keep a stable root. Put conditions or loops inside it.')
    for (const p of [b, forProp])
      if (p && (p.modifiers.length || p.arg)) ctx.source.fail(p, 'Unsupported structural modifier.')
    if (b) {
      if (b.name !== 'if' && !['if', 'else-if'].includes(previous))
        ctx.source.fail(b, 'Place this branch immediately after v-if.')
      if (b.name === 'else' && b.exp) ctx.source.fail(b, 'v-else takes no expression.')
      const test = b.name === 'else' ? '' : `if (${truth(ctx, expression(ctx, b))})`
      ctx.build.view.push((b.name === 'if' ? '' : 'else ') + test + ' {')
    }
    previous = b?.name
    const scope = forProp ? loop(ctx, forProp) : ctx
    if (forProp) keyedLoop(ctx, el, scope)
    element(scope, el, parent, fonts, depth)
    if (forProp || b) ctx.build.view.push('}')
  }
}

export function instantiate(
  build,
  filename,
  props = new Map(),
  listeners = new Map(),
  inLoop = false,
  parent = null,
  fonts = [defaultFont],
  depth = 0,
  slots = new Map(),
  host
) {
  const source = build.load(filename)
  if (build.stack.includes(filename)) source.fail(source.template, 'Circular component import.')
  build.stack.push(filename)
  const ctx = setup(source, build, props, listeners, inLoop)
  ctx.slots = slots
  if (host && build.theme) {
    const outer = host.ctx
    ctx.styleHost = outer.cssParent ?? outer.styleHost
    const parentClass = !outer.cssParent && outer.forwardClass
    if (host.forwarded.length || parentClass) {
      const match = classBindings(outer, host.forwarded)
      ctx.forwardClass = parentClass
        ? (name) => {
            const a = match(name),
              b = parentClass(name)
            return a === '0' ? b : b === '0' ? a : a === '1' || b === '1' ? '1' : '((' + a + ')||(' + b + '))'
          }
        : match
      // Only generated utility rules cross the component boundary.
      // Shared classes occur once, in the compiler's canonical order.
      const all = new Map()
      for (const rule of [...(outer.forwardRules ?? outer.source.utilities), ...source.utilities])
        all.set(rule.order, rule)
      ctx.forwardRules = [...all.values()].sort((a, b) => a.order - b.order)
      ctx.rootRules = [...ctx.forwardRules, ...source.rules.slice(source.utilities.length)]
    }
  }
  ctx.frames = collectFrames(ctx)
  siblings(ctx, [source.template], parent, fonts, depth + 1)
  for (const [name, frame] of ctx.frames)
    if (!frame.bound)
      source.fail(frame.at, 'Add <iframe name="' + name + '" /> to the same component as this link.')
  for (const { el, used } of source.maps.values())
    if (!used) source.fail(el, 'Reference the map with usemap="#name" on an image.')
  for (const [name, slot] of slots)
    if (!slot.used) slot.ctx.source.fail(slot.at, `No slot "${name}" in ${source.file}.`)
  for (const [name, listener] of listeners)
    if (!listener.used)
      listener.ctx.source.fail(
        listener.node,
        `Event "${name}" is declared but never emitted by ${source.file}.`
      )
  for (const [name, method] of ctx.methods)
    if (!method.used)
      source.fail(method.node, `Handler "${name}" is unused. Bind it to an event or remove it.`)
  build.stack.pop()
}
