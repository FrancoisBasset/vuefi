import { num, str, bool, record, tuple, constant, missing, primitive, numeric, int } from './values.js'
import { callback } from '../script.js'

const date = (code) => ({ type: 'calendar', code })
export function calendar(m, args) {
  if (!args.length) {
    m.build.features.add('TIME')
    return date('mod_date(sys.date,sys.clock)')
  }
  if (args.length === 1) {
    if (args[0].type === 'calendar') return args[0]
    if (args[0].type === 'string') return date('mod_date(' + args[0].code + ',0)')
  }
  throw new Error('Use a civil date as YYYY-MM-DD or YYYY-MM-DDTHH:mm:ss without a time zone.')
}
function format(m, d, pattern, fns) {
  const tokens = fns
    ? { yyyy: 'Y', MM: 'M', dd: 'D', HH: 'h', mm: 'm', ss: 's' }
    : { YYYY: 'Y', MM: 'M', DD: 'D', HH: 'h', mm: 'm', ss: 's' }
  if (!pattern?.known || pattern.type !== 'string' || pattern.value.length > 120)
    throw new Error('Use a literal format up to 120 characters.')
  const translated = pattern.value.replace(/[a-zA-Z]+/g, (part) => {
    let out = ''
    while (part) {
      const k = Object.keys(tokens).find((k) => part.startsWith(k))
      if (!k) throw new Error('Supported date tokens: ' + Object.keys(tokens).join(', ') + '.')
      out += tokens[k]
      part = part.slice(k.length)
    }
    return out
  })
  return str('mod_format(' + d.code + ',' + constant(translated).code + ')')
}
function dateCall(m, key, day, args) {
  if (day && key === 'default') return calendar(m, args)
  if (!day && key === 'parseISO' && args.length === 1) return calendar(m, args)
  const d = day ?? args[0]
  if (d?.type !== 'calendar') throw new Error('Pass a date to ' + key + '.')
  const rest = day ? args : args.slice(1)
  if (key === 'isValid' && !rest.length) return bool('mod_valid_date(' + d.code + ')')
  if (key === 'format' && rest.length === 1) return format(m, d, rest[0], !day)
  const getters = new Map(
    Object.entries(
      day
        ? { year: 'y', month: 'm', date: 'd', hour: 'h', minute: 'min', second: 's' }
        : { getYear: 'y', getMonth: 'm', getDate: 'd', getHours: 'h', getMinutes: 'min', getSeconds: 's' }
    )
  )
  if (getters.has(key) && !rest.length) {
    const field = getters.get(key)
    return num('(' + d.code + '.' + field + (field === 'm' ? '-1' : '') + ')')
  }
  if (
    day
      ? ['add', 'subtract'].includes(key) && rest.length === 2 && ['day', 'days', 'd'].includes(rest[1].value)
      : ['addDays', 'subDays'].includes(key) && rest.length === 1
  )
    return date(
      'mod_shift(' + d.code + ',' + (key.startsWith('sub') ? '-' : '') + '(' + numeric(rest[0]) + '))'
    )
  throw new Error('Unsupported calendar operation "' + key + '". Use local civil time, format or whole days.')
}
function color(code) {
  return { type: 'chroma', code }
}
function channel(value) {
  if (value?.type === 'chroma') return value.code
  if (value?.type === 'string' && !value.known) return 'mod_parse_rgb(' + value.code + ')'
  if (value?.type === 'number') return '(' + int(value) + '&0xffffff)'
  const input = value?.value
  if (typeof input === 'string' && /^#?([\da-f]{3}|[\da-f]{6})$/i.test(input)) {
    const hex = input.replace('#', '')
    return String(Number.parseInt(hex.length === 6 ? hex : hex.replace(/./g, '$&$&'), 16))
  }
  throw new Error('Use a literal #rgb or #rrggbb color, a number or a chroma object.')
}
function chroma(key, instance, args) {
  if (instance) {
    if (key === 'num' && !args.length) return num(instance.code)
    if (key === 'hex' && !args.length) return str('mod_hex(' + instance.code + ')')
    if (key === 'rgb' && !args.length)
      return tuple([16, 8, 0].map((shift) => num('((' + instance.code + '>>' + shift + ')&255)')))
    if (key === 'mix') args = [instance, ...args]
  }
  if (key === 'default' && args.length === 1) return color(channel(args[0]))
  if (['default', 'rgb', 'hsl'].includes(key) && args.length === 3)
    return color('mod_' + (key === 'hsl' ? 'hsl' : 'rgb') + '(' + args.map(numeric).join(',') + ')')
  if (key === 'mix' && args.length >= 2 && args.length <= 4) {
    const mode = args[3] ?? constant('lrgb')
    if (!['lrgb', 'rgb'].includes(mode.value)) throw new Error('Use rgb or lrgb interpolation.')
    return color(
      'mod_mix(' +
        channel(args[0]) +
        ',' +
        channel(args[1]) +
        ',' +
        numeric(args[2] ?? constant(0.5)) +
        ',' +
        Number(mode.value === 'lrgb') +
        ')'
    )
  }
  throw new Error('Unsupported chroma operation "' + key + '".')
}
function validate(schema, v) {
  if (schema.expect === 'object') {
    if (!v.fields) return '0'
    return (
      '(' +
      ([...schema.shape].map(([key, part]) => validate(part, v.fields.get(key) ?? missing)).join('&&') ||
        '1') +
      ')'
    )
  }
  if (v.type !== schema.expect) return '0'
  const code = v.type === 'string' ? 'length(' + v.code + ')' : v.code
  return (
    '(' +
    [
      '1',
      ...schema.rules.map(([key, bound]) =>
        key === 'int'
          ? 'mod_floor(' + code + ')==' + code
          : '(' +
            code +
            ')' +
            { min: '>=', max: '<=', positive: '>', negative: '<', nonnegative: '>=' }[key] +
            numeric(bound)
      )
    ].join('&&') +
    ')'
  )
}
function zod(m, key, schema, args) {
  if (!schema) {
    if (['number', 'string', 'boolean'].includes(key) && !args.length)
      return { type: 'schema', expect: key, rules: [] }
    if (
      key === 'object' &&
      args.length === 1 &&
      args[0].fields &&
      [...args[0].fields.values()].every((v) => v.type === 'schema')
    )
      return { type: 'schema', expect: key, shape: args[0].fields, rules: [] }
  } else {
    if (key === 'safeParse' && args.length === 1)
      return record(new Map([['success', bool(validate(schema, args[0]))]]))
    if (key === 'parse' && args.length === 1 && primitive(args[0]) && schema.expect === args[0].type) {
      m.emit('check(' + validate(schema, args[0]) + ',L"Module validation failed");')
      return args[0]
    }
    if (
      (schema.expect === 'number' &&
        !args.length &&
        ['int', 'positive', 'negative', 'nonnegative'].includes(key)) ||
      (['string', 'number'].includes(schema.expect) &&
        ['min', 'max'].includes(key) &&
        args.length === 1 &&
        args[0].type === 'number')
    )
      return { ...schema, rules: [...schema.rules, [key, args[0] ?? constant(0)]] }
  }
  throw new Error('Use z.string(), z.number(), z.boolean() or z.object({...}) with safeParse(value).success.')
}

function events(m, bus, key, args) {
  const name = args[0]?.value
  if (typeof name !== 'string' || !name || name === '*')
    throw new Error('Use a literal, non-wildcard event name with mitt.')
  const group = bus.events.get(name) ?? []
  const handler = args[1]
  if (key === 'on' && args.length === 2 && ['handler', 'function'].includes(handler.type)) {
    const id = m.id()
    m.build.globals.push('static int ' + id + ';')
    m.build.init.push(id + '=0;')
    m.build.unmount.push(id + '=0;')
    group.push({ id, node: handler.node, ctx: m.ctx })
    bus.events.set(name, group)
    m.emit(id + '=1;')
    return missing
  }
  if (key === 'off' && args.length <= 2) {
    if (handler && handler.type !== 'handler')
      throw new Error('Pass the original named mitt handler or omit it.')
    for (const entry of group) if (!handler || handler.node.name === entry.node.name) m.emit(entry.id + '=0;')
    return missing
  }
  if (key === 'emit' && args.length <= 2 && (!handler || primitive(handler))) {
    if (!group.length) throw new Error('Register a mitt listener before emitting "' + name + '".')
    const arg = handler?.type === 'number' ? num(int(handler)) : handler
    for (const { id, node, ctx } of group) {
      const body = callback(ctx, node, arg ? [arg] : [])
      m.emit('if(' + id + '){' + body + '}')
    }
    return missing
  }
  throw new Error('Use on, off or emit with a named event and one optional scalar payload.')
}

export function libraryCall(m, fn, args) {
  if (fn.type === 'native') {
    if (fn.library === 'nanoid' && fn.key === 'nanoid' && args.length <= 1) {
      const size = args[0] ?? constant(21)
      if (size.known && (!Number.isInteger(size.value) || size.value < 1 || size.value > 128))
        throw new Error('Use nanoid with a length of 1..128.')
      m.build.features.add('NANOID')
      return m.local(str('mod_nanoid(' + int(size) + ')'))
    }
    if (fn.library === 'dayjs' && fn.key === 'default') return calendar(m, args)
    if (fn.library === 'date-fns') return dateCall(m, fn.key, null, args)
    if (fn.library === 'chroma-js') return chroma(fn.key, null, args)
    if (fn.library === 'mitt' && fn.key === 'default' && !args.length)
      return { type: 'bus', events: new Map() }
    if (fn.library === 'zod') return zod(m, fn.key, null, args)
  }
  const { obj, name } = fn
  if (obj?.type === 'calendar') return dateCall(m, name, obj, args)
  if (obj?.type === 'chroma' || obj?.library === 'chroma-js')
    return chroma(name, obj.type === 'chroma' ? obj : null, args)
  if (obj?.type === 'schema' || (obj?.library === 'zod' && ['z', 'default'].includes(obj.key)))
    return zod(m, name, obj.type === 'schema' ? obj : null, args)
  if (obj?.type === 'bus') return events(m, obj, name, args)
}
