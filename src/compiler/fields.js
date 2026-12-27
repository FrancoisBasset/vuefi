import { attributes, attrName } from './attributes.js'
import { expr, expect, truth } from './expressions.js'
import { choiceContent, choiceFaces, selectionButton } from './choice.js'
import { alphabet } from './font.js'
import { compilePattern } from './pattern.js'

export const inputTypes =
  'text search password tel email url number range color radio checkbox date time datetime-local month week file hidden submit reset button image'.split(
    ' '
  )
const buttons = ['button', 'submit', 'reset', 'image']
export function inputType(ctx, el) {
  if (el.tag !== 'input' && el.tag !== 'button') return el.tag
  const p = el.props.find((p) => attrName(p) === 'type')
  const type = p ? p.value?.content : el.tag === 'button' ? 'submit' : 'text'
  if (!(el.tag === 'input' ? inputTypes : buttons.slice(0, 3)).includes(type))
    ctx.source.fail(
      p,
      `Unsupported ${el.tag} type. Use a static ${el.tag === 'button' ? 'button, submit or reset' : inputTypes.join(', ')}.`
    )
  return type
}
export function inputKind(ctx, el) {
  const type = inputType(ctx, el)
  return buttons.includes(type) ? (type === 'image' ? 'PICTURE' : 'BUTTON') : 'INPUT'
}
const controlName = (type) => 'FIELD_' + type.replace('-', '_').toUpperCase()
function optionList(ctx, children, node, fonts, type, api, group = '0', nested = false) {
  const { source, build } = ctx
  for (const el of children) {
    if (el.type === 3 || (el.type === 2 && !el.content.trim())) continue
    if (!nested && el.tag === 'button' && api.customSelect) {
      api.button = selectionButton(ctx, el, children)
      continue
    }
    if (!['option', 'optgroup'].includes(el.tag) || (nested && el.tag === 'optgroup'))
      source.fail(el, 'Use <option> or <optgroup> in a select.')
    const a = attributes(ctx, el)
    const forProp = el.props.find((p) => p.type === 7 && p.name === 'for')
    const scope = forProp ? api.loop(ctx, forProp) : ctx
    if (forProp) api.keyedLoop(ctx, el, scope)
    const condition = el.props.find((p) => p.type === 7 && p.name === 'if')
    if (el.props.some((p) => p.type === 7 && (p.name === 'else-if' || p.name === 'else')))
      source.fail(el, 'Use v-if or a filtered option list.')
    if (condition) build.view.push(`if(${truth(scope, source.expr(condition.exp))}){`)
    const items = forProp ? attributes(scope, el) : a
    const disabled = `((${group})||(${items.get('disabled', 'boolean', '0')}))`
    const label = items.get('label')
    if (el.tag === 'optgroup') {
      if (!label) source.fail(el, 'An optgroup needs a label.')
      build.view.push(`add_choice(${node},${label},0,0,1,0,1);`)
      optionList(scope, el.children, node, fonts, type, api, disabled, true)
    } else {
      const selected = items.get('selected', 'boolean', '0')
      const raw = items.take('value')
      let value = raw ? items.value(raw, type) : '0'
      if (!raw && type === 'number') source.fail(el, 'Use an explicit integer value with a numeric select.')
      build.view.push('{int choice_start=used;')
      const { rich, labels, props } = choiceContent(scope, el, items, api)
      if (label && !raw && labels.length) {
        // A label changes the caption. The value still comes from the contents.
        api.text(scope, labels, fonts)
        build.view.push('append_char(0);Text choice_value=pool+choice_start;choice_start=used;')
        value = 'choice_value'
      }
      if (label) build.view.push(`append_str(${label});`)
      else if (labels.length) api.text(scope, labels, fonts)
      else if (raw) build.view.push(type === 'number' ? `append_int(${value});` : `append_str(${value});`)
      else source.fail(el, 'Give the option a value or a label.')
      build.view.push(
        `append_char(0);add_choice(${node},pool+choice_start,${type === 'string' ? value : 0},${type === 'number' ? value : 0},${disabled},${selected},0);}`
      )
      if (rich) choiceFaces(scope, el, node, fonts, api, props)
    }
    items.finish()
    if (condition) build.view.push('}')
    if (forProp) build.view.push('}')
  }
}
function findList(el, id) {
  if (el.tag === 'datalist' && el.props.some((p) => p.name === 'id' && p.value?.content === id)) return el
  for (const c of el.children)
    if (c.type === 1) {
      const list = findList(c, id)
      if (list) return list
    }
}

export function compileField(ctx, el, a, node, fonts, api) {
  const { build, source } = ctx
  build.features.add('FIELDS')
  const type = inputType(ctx, el)
  if (el.tag === 'input') a.take('type')
  for (const key of fonts) for (const c of alphabet) build.fonts.get(key).add(c)
  let model = el.props.find((p) => p.type === 7 && p.name === 'model')
  let numberModel = type === 'number' || type === 'range',
    trim = false,
    lazy = false
  if (model) {
    if (model.arg) source.fail(model, 'Use v-model without an argument on a control.')
    for (const m of model.modifiers) {
      if (m.content === 'number' && ['text', 'number', 'range', 'radio', 'select'].includes(type))
        numberModel = true
      else if (m.content === 'trim' && ['text', 'textarea', 'search', 'email', 'url', 'tel'].includes(type))
        trim = true
      else if (m.content === 'lazy') lazy = true
      else source.fail(m, 'Unknown v-model modifier for this field.')
    }
    a.rest.delete(model)
  }
  const v = model ? expr(ctx, source.expr(model.exp)) : null
  if (v?.type === 'number' && ['select', 'radio'].includes(type)) numberModel = true
  const group = v?.type === 'array'
  const multiple = a.find('multiple')
  if (group) {
    if (
      !v.mutable ||
      !['number', 'string'].includes(v.item) ||
      !(type === 'checkbox' || (type === 'select' && multiple?.type === 6))
    )
      source.fail(model, 'Use a writable list of strings or integers on checkboxes or <select multiple>.')
    numberModel = v.item === 'number'
    if (model.modifiers.length) source.fail(model, 'Use an unmodified v-model for list selection.')
  }
  const expected = group ? v.item : type === 'checkbox' ? 'boolean' : numberModel ? 'number' : 'string'
  if (v && !group && (!v.mutable || v.type !== expected))
    source.fail(model, `v-model needs a writable ${expected} ref for ${type}.`)
  const set = (name, code) => build.view.push(`${node}->field.${name}=${code};`)
  set('type', controlName(type))
  set('numeric', Number(numberModel && !group))
  if (group) {
    if (!v.selection) {
      const id = (v.selection = build.id('selection'))
      build.globals.push(
        `static u8 ${id}_reset[sizeof(${v.storage})];`,
        `static Selection ${id}={${v.code},&${v.length},${v.capacity},${Number(numberModel)},&${v.storage},${id}_reset,sizeof(${v.storage})};`
      )
      build.init.push(`memcpy(${id}_reset,&${v.storage},sizeof(${v.storage}));`)
    }
    set('selection', '&' + v.selection)
  }
  const raw = a.take('value')
  if (raw && model && type !== 'radio' && type !== 'checkbox')
    source.fail(raw, 'Choose v-model or value, not both.')
  const checked = ['checkbox', 'radio'].includes(type) ? a.take('checked') : null
  const value = raw ? a.value(raw, numberModel ? 'number' : 'string') : null
  if (checked && model) source.fail(checked, 'Initialize the checked state in the bound ref.')
  if (group && type === 'checkbox' && !raw)
    source.fail(el, 'Provide a value for a checkbox bound to an array.')
  if (type === 'radio' && !raw && model) source.fail(el, 'A bound radio needs a value.')
  const flag = (name, field = name) => {
    const value = a.get(name, 'boolean')
    if (value !== undefined) set(field, value)
  }
  if (type !== 'hidden') flag('required')
  if (!['checkbox', 'radio', 'select', 'range', 'hidden', 'file'].includes(type)) flag('readonly')
  if (type === 'select' || type === 'email') flag('multiple')
  const pattern = a.find('pattern')
  if (pattern) {
    if (!['text', 'search', 'password', 'tel', 'email', 'url'].includes(type))
      source.fail(pattern, 'Use pattern on text, search, password, tel, email or url fields.')
    set('pattern', compilePattern(ctx, pattern, a.literal('pattern')))
  }
  if (type === 'select') {
    if (raw) set('explicit_value', 1)
    const size = a.take('size')
    if (size) {
      build.features.add('LISTBOX')
      const rows = a.value(size, 'number')
      if (size.type === 6 && Number(rows) > 64) source.fail(size, 'Use a visible list size between 1 and 64.')
      set('rows', rows)
      build.view.push(`check(${node}->field.rows>0&&${node}->field.rows<=64,L"List size must be 1..64");`)
    }
  }
  if (type === 'select' && !group && numberModel && el.props.some((p) => attrName(p) === 'multiple'))
    source.fail(el, 'Use a string model for a multiple select.')
  if (type === 'file') {
    build.features.add('FILES')
    build.features.add('VOLUMES')
    const accept = a.literal('accept', '')
    if (accept && !/^\.[a-z0-9]+(\s*,\s*\.[a-z0-9]+)*$/i.test(accept))
      source.fail(el, 'Use a comma-separated extension list such as .efi,.txt.')
    set('accept', source.literal(accept.toLowerCase(), el))
  }
  if (['date', 'time', 'month', 'week', 'datetime-local'].includes(type)) build.features.add('TIME')
  const typed = [
    'text',
    'search',
    'password',
    'tel',
    'email',
    'url',
    'number',
    'textarea',
    'date',
    'time',
    'month',
    'week',
    'datetime-local',
    'color'
  ].includes(type)
  if (['text', 'search', 'email', 'url', 'tel', 'textarea'].includes(type)) build.features.add('SELECTION')
  const place = typed || type === 'file' ? a.get('placeholder') : null
  build.view.push(`${node}->placeholder=${place ?? 'L""'};`)
  if (typed) {
    set('limit', a.get('maxlength', 'number', '255'))
    set('min_length', a.get('minlength', 'number', '0'))
    const size = a.get(type === 'textarea' ? 'cols' : 'size', 'number')
    if (size)
      build.view.push(
        `if(!${node}->s.width)${node}->s.width=field_length(${node},1,clamp(${size},1,512)*${node}->s.size/2,12);`
      )
  }
  if (type === 'textarea') {
    const rows = a.get('rows', 'number', '3')
    build.view.push(
      `if(!${node}->s.height)${node}->s.height=field_length(${node},0,clamp(${rows},1,100)*line_height(${node}),pad_y(&${node}->s));`
    )
  }
  if (['date', 'time', 'month', 'week', 'datetime-local'].includes(type)) {
    set('earliest', a.get('min', 'string', '0'))
    set('latest', a.get('max', 'string', '0'))
  }
  if (!group && numberModel && type !== 'radio' && type !== 'select') {
    set('lo', a.get('min', 'number', type === 'range' ? '0' : '-2147483647'))
    set('hi', a.get('max', 'number', type === 'range' ? '100' : '2147483647'))
    set('step', a.get('step', 'number', '1'))
  }
  const list = a.literal('list')
  if (list && (!typed || type === 'textarea')) source.fail(el, 'Use list on a text field.')
  if (list || type === 'select') {
    const choices = list ? findList(source.template, list) : el
    if (!choices) source.fail(el, `No datalist with id="${list}".`)
    optionList(ctx, choices.children, node, fonts, expected, { ...api, customSelect: type === 'select' })
  }
  let initial = type === 'color' ? 'L"#000000"' : type === 'checkbox' ? 'L"on"' : 'L""'
  if (type === 'textarea' && el.children.length) {
    if (model || el.children.some((c) => c.type !== 2))
      source.fail(el, 'Initialize a textarea with plain text or v-model.')
    initial = source.literal(el.children.map((c) => c.content).join(''), el)
  }
  if (el.tag === 'input' && el.children.length) source.fail(el, 'Inputs cannot have children.')
  const num = numberModel ? (value ?? (type === 'range' ? `field_middle(${node})` : '0')) : '0'
  const text = numberModel ? '0' : (value ?? initial)
  const textModel = v?.type === 'string' ? v.code : '0'
  const intModel = v && !group && expected !== 'string' ? '&' + v.code : '0'
  const checkedCode = checked ? a.value(checked, 'boolean') : '0'
  const bound = !!(raw?.type === 7 || checked?.type === 7)
  if (trim) set('trim', 1)
  if (lazy) set('lazy', 1)
  build.view.push(
    `bind_field(${node},${textModel},${intModel},${text},${num},${checkedCode},${Number(bound)});`
  )
}
export function compileRole(ctx, el, kind, a, node, api) {
  const { build, source } = ctx
  const set = (field, value) => build.view.push(`${node}->${field}=${value};`)
  if (el.tag === 'button' || (el.tag === 'input' && kind !== 'INPUT')) {
    const type = inputType(ctx, el)
    a.take('type')
    if (type === 'reset') set('role', 'ROLE_RESET')
    if (type === 'submit' || type === 'image') {
      set('role', 'ROLE_SUBMIT')
      set('skip_validation', a.get('formnovalidate', 'boolean', '0'))
    }
    if (el.tag === 'button') {
      const value = a.get('value')
      if (value) set('value', value)
    }
    if (type === 'image') set('interactive', '1')
  }
  if (el.tag === 'form') {
    set('role', 'ROLE_FORM')
    set('skip_validation', a.get('novalidate', 'boolean', '0'))
    const method = a.literal('method', 'dialog')
    if (method !== 'dialog') source.fail(el, 'Forms are local. Handle @submit without an HTTP method.')
  }
  if (el.tag === 'label') {
    set('role', 'ROLE_LABEL')
    const to = a.get('for')
    if (to) set('target', to)
  }
  if (el.tag === 'dialog' || el.tag === 'details') {
    const open = a.take('open')
    const v = open ? a.value(open, 'boolean') : '0'
    set('role', el.tag === 'dialog' ? 'ROLE_DIALOG' : 'ROLE_DETAILS')
    build.view.push(`bind_disclosure(${node},${v},${Number(open?.type === 7)});`)
  }
  if (el.tag === 'summary') {
    set('role', 'ROLE_SUMMARY')
    set('interactive', '1')
  }
  if (el.tag === 'output') {
    const associated = a.get('for')
    if (associated) set('target', associated)
  }
  if (['progress', 'meter'].includes(el.tag)) {
    const value = a.get('value', 'number')
    if (!value && el.tag === 'meter') source.fail(el, 'A meter needs a value.')
    const min = el.tag === 'meter' ? a.get('min', 'number', '0') : '0'
    const max = a.get('max', 'number', '1')
    set('role', el.tag === 'progress' ? 'ROLE_PROGRESS' : 'ROLE_METER')
    set('field.lo', min)
    set('field.hi', max)
    set('field.amount', value ?? 0)
    if (!value) {
      set('field.indeterminate', 1)
      build.features.add('ANIMATION')
      build.features.add('GAUGES')
    }
    if (el.tag === 'meter')
      for (const name of ['low', 'high', 'optimum']) {
        const n = a.get(name, 'number')
        if (n) set('field.' + name, n)
      }
  }
}
