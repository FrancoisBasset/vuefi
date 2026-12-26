import fs from 'node:fs'
import { PNG } from 'pngjs'
import { alphabet, bytes } from './font.js'
import { expr, num, scalar, str, truth } from './expressions.js'
import { handler, setup } from './script.js'
import { defaultFont, styleFor } from './styles.js'
import { compileMedia, mediaProp } from './media.js'

const tags = new Map(
  Object.entries({
    div: 'BOX',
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
    img: 'PICTURE'
  })
)
const keys = new Map(
  ['left', 'right', 'up', 'down', 'enter', 'space', 'backspace'].map((k) => [k, 'KEY_' + k.toUpperCase()])
)
const directive = (el, name) => el.props.find((p) => p.type === 7 && p.name === name)
const branches = ['if', 'else-if', 'else']
const structural = (p) => p.type === 7 && [...branches, 'for'].includes(p.name)

function expression(ctx, p) {
  if (!p.exp?.content) ctx.source.fail(p, 'Provide a value for ' + p.rawName + '.')
  return ctx.source.expr(p.exp)
}

function picture(ctx, p) {
  const { build, source } = ctx
  if (!p?.value) source.fail(p, 'Use <img src="./logo.png" />.')
  const resolved = source.resolve(p.value.content, p, '.png')
  if (build.images.has(resolved)) return build.images.get(resolved)
  const data = fs.readFileSync(resolved)
  if (
    data.length < 24 ||
    data.length > 4 * 1024 * 1024 ||
    data.readUInt32BE(16) > 1024 ||
    data.readUInt32BE(20) > 1024
  )
    source.fail(p, 'Use a PNG up to 1024 × 1024 and 4 MiB.')
  let png
  try {
    png = PNG.sync.read(data)
  } catch {
    source.fail(p, 'This file is not a valid PNG.')
  }
  const id = build.id('picture')
  build.images.set(resolved, id)
  build.assets.push(
    `static const Image ${id} = {${png.width}, ${png.height}, (const u8 *)${bytes(png.data)}};`
  )
  return id
}

function component(ctx, el, parent, fonts, depth) {
  const props = new Map(),
    listeners = new Map()
  if (el.children.some((c) => c.type !== 3))
    ctx.source.fail(el, 'Slots are unsupported. Pass props to a self-closing component.')
  for (const p of el.props) {
    if (structural(p) || p.rawName === ':key') continue
    const name = p.type === 6 ? p.name : p.arg?.content
    if (!name || (p.type === 7 && (!p.arg.isStatic || p.modifiers.length)))
      ctx.source.fail(p, 'Use a static prop or event name.')
    if (p.type === 7 && p.name === 'on' ? listeners.has(name) : props.has(name))
      ctx.source.fail(p, `Duplicate component binding "${name}".`)
    if (p.type === 6 && p.value) props.set(name, str(ctx.source.literal(p.value.content, p)))
    else if (p.name === 'bind') props.set(name, expr(ctx, expression(ctx, p)))
    else if (p.name === 'on') listeners.set(name, { ctx, node: expression(ctx, p) })
    else ctx.source.fail(p, 'Pass a string, a bound prop or an event handler.')
  }
  return instantiate(ctx.build, ctx.imports.get(el.tag), props, listeners, ctx.loop, parent, fonts, depth)
}

function loop(ctx, p) {
  const { source, build } = ctx
  const parsed = p.forParseResult
  if (!parsed?.value || parsed.index || !parsed.source) source.fail(p, 'Use v-for="(item, index) in items".')
  const list = expr(ctx, source.expr(parsed.source))
  const id = build.id('i'),
    end = build.id('limit')
  const vars = new Map(ctx.vars)
  function alias(a, value) {
    if (!/^[a-zA-Z_$][\w$]*$/.test(a.content) || vars.has(a.content) || a.content === 'uefi')
      source.fail(a, 'Pick a fresh identifier for each loop variable.')
    vars.set(a.content, value)
  }
  if (list.type === 'array') alias(parsed.value, { type: list.item, code: `${list.code}[${id}]` })
  else if (list.type === 'number') alias(parsed.value, num(`(${id}+1)`))
  else source.fail(p, 'Iterate over a number, a literal array variable or uefi.files.')
  if (parsed.key) alias(parsed.key, num(id))
  const count = list.type === 'array' ? list.length : `loop_count(${list.code})`
  build.view.push(`for (int ${id}=0, ${end}=${count}; ${id}<${end} && !fault; ++${id}) {`)
  return { ...ctx, vars, loop: build.id('iteration'), index: id }
}

function styles(ctx, el, node, kind, inherited, classes, dynamic, root) {
  const { source, build } = ctx
  const result = new Map()
  function apply(extra) {
    const fields = styleFor(source.rules, el.tag, classes + ' ' + extra, kind, root)
    for (const [k, v] of Object.entries(fields)) build.view.push(`${node}->s.${k} = ${v};`)
    for (const pair of inherited) {
      const [size, bold] = pair.split('/')
      const key = `${fields.size ?? size}/${fields.bold ?? bold}`
      result.set(key, true)
      if (kind !== 'BOX' && kind !== 'PICTURE' && !build.fonts.has(key)) build.fonts.set(key, new Set())
    }
  }
  if (!dynamic) apply('')
  else {
    const n = expression(ctx, dynamic)
    if (
      n.type !== 'ConditionalExpression' ||
      n.consequent.type !== 'StringLiteral' ||
      n.alternate.type !== 'StringLiteral'
    )
      source.fail(dynamic, `Use :class="active ? 'on' : 'off'".`)
    build.view.push(`if (${truth(ctx, n.test)}) {`)
    apply(n.consequent.value)
    build.view.push('} else {')
    apply(n.alternate.value)
    build.view.push('}')
  }
  return result.keys()
}

function includeChars(build, fonts, chars) {
  for (const key of fonts) for (const c of chars) build.fonts.get(key).add(c)
}

function text(ctx, children, fonts) {
  const { source, build } = ctx
  for (let i = 0; i < children.length; i++) {
    const c = children[i]
    if (c.type === 2) {
      let value = c.content.replace(/\s+/g, ' ')
      if (!i) value = value.trimStart()
      if (i === children.length - 1) value = value.trimEnd()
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
  if (ctx.imports.has(el.tag)) return component(ctx, el, parent, inherited, depth)
  let kind = tags.get(el.tag)
  if (!kind) source.fail(el, `Unsupported <${el.tag}>. Use a native tag or import a .vue component.`)
  const children = el.children.filter((c) => c.type !== 3)
  if (kind === 'BOX' && children.some((c) => c.type === 5 || (c.type === 2 && c.content.trim())))
    kind = 'LABEL'
  let classes = '',
    dynamic,
    click,
    model,
    placeholder,
    src
  for (const p of el.props) {
    if (structural(p) || p === key) continue
    if (kind === 'MEDIA' && mediaProp(p)) continue
    if (p.type === 6) {
      if (p.name === 'class' && p.value) {
        classes = p.value.content
        continue
      }
      if (kind === 'INPUT' && p.name === 'placeholder' && p.value) {
        placeholder = p
        continue
      }
      if (kind === 'PICTURE' && p.name === 'src') {
        src = p
        continue
      }
    } else if (p.rawName === ':class') {
      dynamic = p
      continue
    } else if (p.rawName === 'v-model' && kind === 'INPUT') {
      model = p
      continue
    } else if (p.rawName === '@click' && kind === 'BUTTON') {
      click = p
      continue
    } else if (p.rawName === '@keydown' && !parent) {
      const vars = new Map(ctx.vars)
      vars.set('$event', { type: 'props', fields: new Map([['key', str('key_text')]]) })
      const body = handler({ ...ctx, vars }, expression(ctx, p))
      build.keys.push(`if (key > 32 && key <= 65535) { u16 key_text[] = {(u16)key, 0}; ${body} return 1; }`)
      continue
    } else if (p.rawName.startsWith('@keydown.') && !parent && p.modifiers.length === 1) {
      const keyName = keys.get(p.modifiers[0].content)
      if (!keyName) source.fail(p, 'Use left, right, up, down, enter, space or backspace.')
      build.keys.push(`if (key == ${keyName}) { ${handler(ctx, expression(ctx, p))} return 1; }`)
      continue
    }
    source.fail(
      p,
      `Unsupported "${p.rawName ?? p.name}" on <${el.tag}>. Use @click on a button or @keydown.left on the root.`
    )
  }
  if (kind === 'BUTTON' && !click) source.fail(el, 'Add @click to this button.')
  if (kind === 'INPUT' && !model) source.fail(el, 'Bind this input to a string ref with v-model.')
  const node = build.id('node')
  build.view.push(
    `{ Node *${node} = begin_node(${kind}, ${parent || '0'}, ${build.elements}, ${ctx.loop || 0}); if (fault) return;`
  )
  const fonts = [...styles(ctx, el, node, kind, inherited, classes, dynamic, !parent)]
  if (click)
    build.view.push(
      `if (action == count-1 && event_kind==EV_CLICK) { ${handler(ctx, expression(ctx, click))} return; }`
    )
  if (model) {
    includeChars(build, fonts, alphabet)
    const v = expr(ctx, expression(ctx, model))
    if (v.type !== 'string' || !v.mutable) source.fail(model, 'v-model needs a writable string ref.')
    build.view.push(
      `${node}->model = ${v.code}; ${node}->placeholder = ${source.literal(placeholder?.value.content ?? '', el)};`
    )
  }
  if (kind === 'PICTURE') build.view.push(`${node}->image = &${picture(ctx, src)};`)
  if (kind === 'MEDIA') compileMedia(ctx, el, node, picture)
  else if (kind === 'BOX')
    siblings(
      ctx,
      children.filter((c) => c.type === 1),
      node,
      fonts,
      depth + 1
    )
  else if (!['INPUT', 'PICTURE'].includes(kind)) text(ctx, children, fonts)
  else if (children.length) source.fail(el, 'This element cannot have children.')
  build.view.push(`end_node(${node}); }`)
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
    if (forProp) {
      const key = el.props.find((p) => p.rawName === ':key')
      const value = key ? expr(scope, expression(scope, key)) : num(scope.index)
      if (!scalar(value)) ctx.source.fail(key, 'Use a scalar :key on the element with v-for.')
      const code = value.type === 'string' ? `text_key(${value.code})` : `(u32)(${value.code})`
      ctx.build.view.push(`u64 ${scope.loop} = node_key(${ctx.loop || 0}, ${code});`)
    }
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
  depth = 0
) {
  const source = build.load(filename)
  if (build.stack.includes(filename)) source.fail(source.template, 'Circular component import.')
  build.stack.push(filename)
  const ctx = setup(source, build, props, listeners, inLoop)
  siblings(ctx, [source.template], parent, fonts, depth + 1)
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
