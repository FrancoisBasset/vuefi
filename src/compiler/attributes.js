// Typed attribute consumption. Every attribute must have a consumer, even
// on an element hidden by a condition. Attribute values never become C names.
import { bool, expr, expect, num, str, truth } from './expressions.js'
import { validationTarget } from './validity.js'
import { attributeId } from './dataset.js'
import { stringify } from './strings.js'
import { alphabet } from './font.js'
import { defaultFont } from './styles.js'
import { handler } from './script.js'
import { mediaProp } from './media.js'

export const attrName = (p) =>
  p.type === 6 ? p.name : p.name === 'bind' && p.arg?.isStatic && !p.modifiers.length ? p.arg.content : null
export function attributes(ctx, el) {
  const { source } = ctx
  const rest = new Set(
    el.props.filter(
      (p) => !(p.type === 7 && ['if', 'else-if', 'else', 'for'].includes(p.name)) && p.rawName !== ':key'
    )
  )
  const find = (name) => [...rest].find((p) => attrName(p) === name)
  function take(name) {
    const p = find(name)
    if (p) rest.delete(p)
    return p
  }
  function literal(name, fallback) {
    const p = take(name)
    if (!p) return fallback
    if (p.type !== 6 || !p.value) source.fail(p, `Use a literal ${name} value.`)
    return p.value.content
  }
  function value(p, type) {
    if (p.type === 7) {
      const v = expr(ctx, source.expr(p.exp))
      return expect(ctx, p, v, type)
    }
    const text = p.value?.content
    if (type === 'boolean') {
      if (text && text !== p.name) source.fail(p, `Use ${p.name} or :${p.name}="false".`)
      return '1'
    }
    if (type === 'number') {
      if (!/^-?\d+$/.test(text) || Math.abs(Number(text)) > 2147483647)
        source.fail(p, 'Use a signed integer here.')
      const max = el.tag === 'textarea' ? 4095 : 255
      if (['maxlength', 'minlength'].includes(p.name) && (Number(text) < 0 || Number(text) > max))
        source.fail(p, 'Use a field length from 0 to ' + max + '.')
      if (['rows', 'cols', 'size', 'step', 'width', 'height'].includes(p.name) && Number(text) <= 0)
        source.fail(p, 'Use a positive integer.')
      return String(Number(text))
    }
    if (text === undefined) source.fail(p, `Provide a value for ${p.name}.`)
    return source.literal(text, p)
  }
  function get(name, type = 'string', fallback) {
    const p = take(name)
    return p ? value(p, type) : fallback
  }
  function finish() {
    for (const p of rest)
      source.fail(
        p,
        `Unsupported "${p.rawName ?? p.name}" on <${el.tag}>. Check the native attributes in docs/syntax.md.`
      )
  }
  return { rest, find, take, literal, value, get, finish }
}

const keyNames = new Map(
  Object.entries({
    left: 'KEY_LEFT',
    right: 'KEY_RIGHT',
    up: 'KEY_UP',
    down: 'KEY_DOWN',
    enter: 'KEY_ENTER',
    space: 'KEY_SPACE',
    backspace: 'KEY_BACKSPACE',
    tab: 'KEY_TAB',
    delete: 'KEY_DELETE',
    insert: 'KEY_INSERT',
    esc: 'KEY_ESCAPE',
    escape: 'KEY_ESCAPE',
    home: 'KEY_HOME',
    end: 'KEY_END',
    'page-down': 'KEY_PAGE_DOWN',
    'page-up': 'KEY_PAGE_UP'
  })
)
export const supportedEvents = new Set(
  (
    'click dblclick input change focus blur submit reset invalid keydown keyup keypress ' +
    'mouseenter mouseleave mousemove mousedown mouseup wheel scroll contextmenu toggle close cancel select ' +
    'pointerenter pointerleave pointermove pointerdown pointerup pointercancel mouseover mouseout animationstart animationend animationiteration transitionstart transitionend ' +
    'copy cut paste dragstart drag dragenter dragover dragleave drop dragend touchstart touchmove touchend'
  ).split(' ')
)
export function eventObject() {
  const metrics = (key) =>
    ['scrollLeft', 'scrollTop', 'scrollWidth', 'scrollHeight', 'clientWidth', 'clientHeight'].map(
      (field, index) => [field, num(`element_metric(${key},${index})`)]
    )
  const target = {
    type: 'props',
    validationKey: 'ev.target',
    fields: new Map([
      ['value', str('ev.value')],
      ['checked', bool('ev.checked')],
      ['valueAsNumber', num('ev.number')],
      ['id', str('ev.id')],
      ['name', str('ev.name')],
      ['selectedIndex', num('ev.index')],
      ['selectionStart', num('ev.selection_start')],
      ['selectionEnd', num('ev.selection_end')],
      ['dataset', { type: 'dataset', code: 'ev.target' }],
      ...metrics('ev.target')
    ])
  }
  const receiver = {
    type: 'props',
    validationKey: 'event_receiver',
    fields: new Map([
      ['id', str('ev.receiver_id')],
      ['name', str('ev.receiver_name')],
      ['dataset', { type: 'dataset', code: 'event_receiver' }],
      ...metrics('event_receiver')
    ])
  }
  return {
    type: 'props',
    fields: new Map([
      ...target.fields,
      ['target', target],
      ['currentTarget', receiver],
      ['key', str('ev.key')],
      ['keyCode', num('ev.keycode')],
      ['button', num('ev.button')],
      ['buttons', num('ev.buttons')],
      ['shiftKey', bool('((ev.modifiers&MOD_SHIFT)!=0)')],
      ['ctrlKey', bool('((ev.modifiers&MOD_CTRL)!=0)')],
      ['altKey', bool('((ev.modifiers&MOD_ALT)!=0)')],
      ['metaKey', bool('((ev.modifiers&MOD_META)!=0)')],
      ['repeat', bool('ev.repeat')],
      ['pointerType', str('(ev.touch?L"touch":L"mouse")')],
      ['dragId', str('ev.drag_id')],
      [
        'dataTransfer',
        {
          type: 'props',
          fields: new Map([
            ['data', str('ev.drag_value')],
            ['id', str('ev.drag_id')]
          ])
        }
      ],
      ['clientX', num('ev.x')],
      ['clientY', num('ev.y')],
      ['x', num('ev.x')],
      ['y', num('ev.y')],
      ['offsetX', num('ev.local_x')],
      ['offsetY', num('ev.local_y')],
      ['deltaY', num('ev.delta')],
      ['deltaX', num('ev.delta_x')]
    ])
  }
}

function listen(ctx, el, p, node, listeners) {
  const { build, source } = ctx,
    name = p.arg?.content
  if (
    !p.arg?.isStatic ||
    (!supportedEvents.has(name) &&
      !((el.styleTag || el.tag) === 'img' && ['load', 'error'].includes(name)) &&
      !(el.tag === 'iframe' && name === 'load'))
  )
    source.fail(p, 'Unsupported event. See docs/syntax.md.')
  if (['copy', 'select'].includes(name) && !['input', 'textarea'].includes(el.tag))
    build.features.add('SELECTION')
  if (name === 'scroll') build.features.add('SCROLLING')
  if (name === 'load' && el.tag === 'iframe') {
    build.features.add('FRAME_LOAD')
    build.view.push(`if(action<0)${node}->state=state_for(${node}->key);`)
  }
  const code = 'EV_' + name.toUpperCase()
  const conditions = [],
    effects = ['ev.handled=1;']
  const modifiers = ['shift', 'ctrl', 'alt', 'meta']
  let mask = 0
  for (const m of p.modifiers) {
    const key = m.content
    if (key === 'prevent') effects.push('ev.prevent=1;')
    else if (key === 'stop') effects.push('ev.stop=1;')
    else if (modifiers.includes(key)) mask |= 1 << modifiers.indexOf(key)
    else if (key === 'exact') continue
    else if (key === 'repeat' && name === 'keydown') conditions.push('ev.repeat')
    else if (key === 'self') conditions.push('ev.target==' + node + '->key')
    else if (key === 'once') continue
    else if (
      name.startsWith('key') &&
      (keyNames.has(key) || /^[a-z0-9]$/.test(key) || /^f([1-9]|1[0-2])$/.test(key))
    ) {
      conditions.push(
        `same_key(ev.keycode,${keyNames.get(key) ?? (key.length === 1 ? key.charCodeAt(0) : 'KEY_F1+' + (Number(key.slice(1)) - 1))})`
      )
      // VueFI shortcuts claim the matching key. An unfiltered keydown
      // observer leaves ordinary navigation and text editing available.
      effects.push('ev.prevent=1;')
    } else if (['left', 'right'].includes(key) && !name.startsWith('key'))
      conditions.push('ev.button==' + (key === 'right' ? 2 : 0))
    else source.fail(m, 'Unknown event modifier .' + key)
  }
  if (p.modifiers.some((m) => m.content === 'exact')) conditions.push(`ev.modifiers==${mask}`)
  else if (mask) conditions.push(`(ev.modifiers&${mask})==${mask}`)
  if (p.modifiers.some((m) => m.content === 'once')) {
    if (listeners.once >= 64) source.fail(p, 'Use up to 64 .once listeners on an element.')
    conditions.push(`event_once(${node}->key,${listeners.once++})`)
  }
  const event = eventObject()
  if ((el.styleTag || el.tag) === 'img' && ['load', 'error'].includes(name))
    event.fields.set('error', str(`picture_error(${node}->key)`))
  const vars = new Map(ctx.vars).set('$event', event)
  if (p.exp?.content) {
    const expression = p.exp.content.includes(';')
      ? { ...source.js(p.exp.content, p.exp.loc.start).program, type: 'BlockStatement' }
      : source.expr(p.exp)
    effects.push(handler({ ...ctx, vars }, expression))
  } else if (effects.length === 1) source.fail(p, 'Provide a handler for @' + name + '.')
  if (!listeners.groups.has(code)) listeners.groups.set(code, [])
  const guard = conditions.length ? `if(${conditions.join(' && ')})` : ''
  listeners.groups.get(code).push(`${guard}{ ${effects.join(' ')} }`)
}
export function common(ctx, el, node, kind, a) {
  const { source, build } = ctx
  const push = (field, code) => build.view.push(`${node}->${field}=${code};`)
  for (const [name, type, field] of [
    ['id', 'string', 'id'],
    ['name', 'string', 'name'],
    ['disabled', 'boolean', 'disabled'],
    ['hidden', 'boolean', 'hidden'],
    ['tabindex', 'number', 'tab_index'],
    ['autofocus', 'boolean', 'autofocus'],
    ['title', 'string', 'title'],
    ['aria-label', 'string', 'aria'],
    ['role', 'string', 'aria_role']
  ]) {
    const value = a.get(name, type)
    if (value !== undefined) {
      if (name === 'disabled') build.features.add('COMPOSITE')
      if (name === 'title') for (const c of alphabet) build.fonts.get(defaultFont).add(c)
      if (field === 'hidden' || field === 'disabled') build.view.push(`${node}->${field}|=!!(${value});`)
      else push(field, value)
      if (name === 'tabindex') push('interactive', '1')
    }
  }
  for (const p of el.props) {
    const name = attrName(p)
    if (!name?.startsWith('data-')) continue
    const id = attributeId(ctx, p, name)
    const value =
      p.type === 6
        ? source.literal(p.value?.content ?? '', p)
        : stringify(ctx, p, expr(ctx, source.expr(p.exp)))
    build.view.push(`if(action<0)data_write(${node}->key,${id},${value});`)
    a.rest.delete(p)
  }
  const draggable = a.take('draggable')
  if (draggable) {
    const literal = draggable.value?.content
    const flag =
      draggable.type === 6 && ['true', 'false'].includes(literal)
        ? Number(literal === 'true')
        : a.value(draggable, 'boolean')
    push('draggable', flag)
    const drag = el.props.find((p) => attrName(p) === 'data-drag')
    if (drag) push('drag_value', `data_read(${node}->key,${attributeId(ctx, drag, 'data-drag')})`)
    build.features.add('DRAG')
  }
  if (kind !== 'MEDIA' && a.find('ref')) {
    const name = a.literal('ref')
    const ref = ctx.vars.get(name)
    if (ref?.type !== 'element' || ctx.loop)
      source.fail(el, 'Declare a matching const ' + name + ' = ref(null) outside any loop.')
    build.view.push(`if(action<0) ${ref.code}=${node}->key;`)
  }
  const listeners = { groups: new Map(), once: 0 }
  for (const p of a.rest) {
    if (kind === 'MEDIA' && mediaProp(p)) {
      a.rest.delete(p)
      continue
    }
    if (p.type === 7 && p.name === 'on') {
      listen(ctx, el, p, node, listeners)
      a.rest.delete(p)
    }
    if (p.rawName === 'v-show') {
      build.view.push(`${node}->hidden|=!(${truth(ctx, source.expr(p.exp))});`)
      a.rest.delete(p)
    }
  }
  // One dispatch may match a general observer and several shortcuts.
  if (el.routeClick) {
    push('role', 'ROLE_LINK')
    push('interactive', 1)
    if (!listeners.groups.has('EV_CLICK')) listeners.groups.set('EV_CLICK', [])
    listeners.groups.get('EV_CLICK').push(el.routeClick)
  }
  // .stop affects ancestors, never the remaining handlers on this node.
  if (listeners.once) build.view.push(`if(action<0) state_for(${node}->key);`)
  for (const [code, handlers] of listeners.groups) {
    build.view.push(
      `${node}->listeners|=LISTEN(${code});`,
      `if(action>=0&&${node}->key==event_receiver&&event_kind==${code}){ ${handlers.join(' ')} return; }`
    )
  }
}
export function elementAction(ctx, object, member, args, at) {
  const name = !member.computed && member.property.name
  if (object.fileImage && ['play', 'pause', 'toggle', 'stop'].includes(name)) {
    if (args.length) ctx.source.fail(at, 'Call the image playback method without arguments.')
    return `picture_command(${object.code},GIF_${name.toUpperCase()});`
  }
  if (name === 'setCustomValidity') {
    validationTarget(ctx, object, at)
    if (args.length !== 1)
      ctx.source.fail(at, 'Pass a string to setCustomValidity(). Use an empty string to clear the error.')
    ctx.build.features.add('CUSTOM_VALIDITY')
    for (const c of alphabet) ctx.build.fonts.get(defaultFont).add(c)
    const message = expect(ctx, args[0], expr(ctx, args[0]), 'string')
    return `set_custom_validity(${object.code},${message});`
  }
  if (name === 'checkValidity' || name === 'reportValidity') {
    validationTarget(ctx, object, at, true)
    if (args.length) ctx.source.fail(at, 'Call ' + name + '() without arguments.')
    return `request_action(${object.code},ACT_${name === 'checkValidity' ? 'CHECK' : 'REPORT'});`
  }
  const actions = new Map(
    Object.entries({
      focus: 'FOCUS',
      blur: 'BLUR',
      click: 'CLICK',
      show: 'SHOW',
      showModal: 'MODAL',
      close: 'CLOSE',
      reset: 'RESET',
      requestSubmit: 'SUBMIT',
      select: 'SELECT',
      copy: 'COPY',
      cut: 'CUT',
      paste: 'PASTE',
      scrollIntoView: 'SCROLL'
    })
  )
  if (name === 'scrollBy' || name === 'scrollTo' || name === 'scroll') {
    if (args.length !== 2)
      ctx.source.fail(at, 'Pass horizontal and vertical positions in pixels, for example scrollTo(0, 100).')
    ctx.build.features.add('SCROLLING')
    const bounds = args.map((p) => expect(ctx, p, expr(ctx, p), 'number'))
    return `request_position(${object.code},ACT_SCROLL_${name === 'scrollBy' ? 'BY' : 'TO'},${bounds.join(',')});`
  }
  if ((name === 'select' || name === 'copy') && !['input', 'textarea'].includes(object.tag))
    ctx.build.features.add('SELECTION')
  if (name === 'setSelectionRange' && args.length === 2) {
    const bounds = args.map((p) => expect(ctx, p, expr(ctx, p), 'number'))
    return `request_position(${object.code},ACT_RANGE,${bounds.join(',')});`
  }
  if (args.length || !actions.has(name))
    ctx.source.fail(at, 'Unknown element method or unexpected arguments.')
  return `request_action(${object.code},ACT_${actions.get(name)});`
}
