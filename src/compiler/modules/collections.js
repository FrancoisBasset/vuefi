import {
  primitive,
  constant,
  ctype,
  str,
  bool,
  num,
  tuple,
  missing,
  numeric,
  text,
  int,
  condition
} from './values.js'

const typed = new Map([
  ['Uint8Array', 'u8'],
  ['Uint16Array', 'u16'],
  ['Uint32Array', 'u32'],
  ['Int8Array', 'signed char'],
  ['Int16Array', 'short'],
  ['Int32Array', 'int'],
  ['Float32Array', 'float'],
  ['Float64Array', 'double']
])
function dictionary(m, map, name, args) {
  const { set, id } = map
  const [key, value = set ? constant(true) : undefined] = args
  if (name === 'clear' && !args.length) {
    m.emit(id + '=0;')
    return missing
  }
  const inserting = name === (set ? 'add' : 'set')
  if (
    !(inserting || ['has', 'delete'].includes(name) || (!set && name === 'get')) ||
    args.length !== (inserting && !set ? 2 : 1) ||
    !primitive(key) ||
    (inserting && !primitive(value))
  )
    throw new Error('Use scalar keys and values in local Map or Set methods.')
  if (!map.key) {
    if (!inserting) return name === 'get' ? missing : constant(false)
    map.key = key.type
    map.value = value.type
    const storage = (item, tag) => {
      m.build.listBytes = (m.build.listBytes ?? 0) + 64 * (item.type === 'string' ? m.build.textCap * 2 : 8)
      if (m.build.listBytes > 2 * 1024 * 1024) throw new Error('Use at most 2 MiB of native list storage.')
      return item.type === 'string'
        ? 'static u16 ' + id + tag + '[64][TEXT_CAP];'
        : 'static ' + ctype(item) + ' ' + id + tag + '[64];'
    }
    m.build.globals.push(storage(key, 'k') + storage(value, 'v'))
  }
  if (key.type !== map.key || (inserting && value.type !== map.value))
    throw new Error('Keep a single key and value type in each Map or Set.')
  const i = m.id()
  const slot = id + 'k[' + i + ']'
  const store = (tag, kind, code) => {
    const place = id + tag + '[' + i + ']'
    return kind === 'string' ? 'copy(' + place + ',' + code + ',TEXT_CAP);' : place + '=' + code + ';'
  }
  const match = map.key === 'string' ? 'equal(' + slot + ',' + key.code + ')' : slot + '==' + key.code
  m.emit('int ' + i + '=0;for(;' + i + '<' + id + ';' + i + '++)if(' + match + ')break;')
  const hit = i + '<' + id
  if (inserting) {
    m.emit(
      'if(' +
        i +
        '<64){' +
        store('k', map.key, key.code) +
        store('v', map.value, value.code) +
        'if(' +
        i +
        '==' +
        id +
        ')' +
        id +
        '++;}else check(0,L"Module collection exceeds 64 keys");'
    )
    return map
  }
  if (name === 'get') {
    m.emit('check(' + hit + ',L"Missing Map key. Check has() before get().");')
    const code = '(' + hit + '?' + id + 'v[' + i + ']:' + (map.value === 'string' ? 'L""' : '0') + ')'
    return m.local({ type: map.value, code: map.value === 'string' ? 'concat(L"",' + code + ')' : code })
  }
  const ok = m.local(bool('(' + hit + ')'))
  if (name === 'delete')
    m.emit(
      'if(' +
        ok.code +
        '){' +
        id +
        '--;' +
        store('k', map.key, id + 'k[' + id + ']') +
        store('v', map.value, id + 'v[' + id + ']') +
        '}'
    )
  return ok
}

export function constructCollection(m, name, args) {
  if (name === 'Map' || name === 'Set') {
    const id = m.id()
    const result = { type: 'dictionary', id, set: name === 'Set' }
    m.build.globals.push('static int ' + id + ';')
    m.emit(id + '=0;')
    if (args.length > 1 || (args.length && !args[0].items))
      throw new Error('Initialize a Map or Set with a fixed array.')
    for (const entry of args[0]?.items ?? [])
      dictionary(m, result, result.set ? 'add' : 'set', result.set ? [entry] : (entry.items ?? []))
    return result
  }
  if (typed.has(name)) {
    const init = args[0],
      value = init?.value
    if (args.length !== 1 || (!init.items && !(Number.isInteger(value) && value >= 1 && value <= 512)))
      throw new Error('Give the typed array a fixed size of 1..512 or a number list.')
    const size = init.items?.length ?? value
    if (!size) throw new Error('Use a nonempty typed array.')
    const id = m.id(),
      type = typed.get(name)
    m.build.globals.push('static ' + type + ' ' + id + '[' + size + '];')
    m.emit('memset(' + id + ',0,sizeof(' + id + '));')
    const result = { type: 'typed', id, element: type, size }
    for (const [i, v] of (init.items ?? []).entries()) writeTyped(m, result, constant(i), v)
    if (type === 'float') result.literalData = init.items
    return result
  }
}
export function writeTyped(m, obj, key, v) {
  if (obj.frozen) throw new Error('A static geometry buffer cannot be mutated.')
  delete obj.literalData
  const at = 'mod_at(' + int(key) + ',' + obj.size + ')'
  const code =
    obj.element === 'double' || obj.element === 'float' ? numeric(v) : 'mod_i32(' + numeric(v) + ')'
  m.emit(obj.id + '[' + at + ']=(' + obj.element + ')(' + code + ');')
  return v
}
export function propertyOf(m, obj, key) {
  const name = key.known ? String(key.value) : null
  if (name === 'size' && obj.type === 'dictionary') return num(obj.id)
  if (name === 'length') {
    if (obj.items) return constant(obj.items.length)
    if (obj.type === 'array') return num(obj.length)
    if (obj.type === 'typed') return constant(obj.size)
    if (obj.type === 'string') return obj.known ? constant(obj.value.length) : num('length(' + obj.code + ')')
  }
  if (key.type !== 'number') return
  const i = int(key)
  if (obj.items) {
    if (key.known) return obj.items[key.value] ?? missing
    const sample = obj.items[0]
    if (!sample || !primitive(sample) || obj.items.some((x) => x.type !== sample.type))
      throw new Error('Use a homogeneous array with a dynamic index.')
    return {
      type: sample.type,
      code:
        '((' +
        ctype(sample) +
        '[]){' +
        obj.items.map((x) => x.code).join(',') +
        '})[mod_at(' +
        i +
        ',' +
        obj.items.length +
        ')]'
    }
  }
  if (obj.type === 'string') return str('mod_char(' + obj.code + ',' + i + ')')
  if (obj.type === 'typed') return num(obj.id + '[mod_at(' + i + ',' + obj.size + ')]')
  if (obj.type === 'array') {
    if (!['number', 'string', 'boolean'].includes(obj.item))
      throw new Error('Pass a list of scalars to the module.')
    return {
      type: obj.item,
      code:
        '((' +
        obj.length +
        ')?' +
        obj.code +
        '[mod_at(' +
        i +
        ',' +
        obj.length +
        ')]:(' +
        (obj.item === 'string' ? 'L""' : '0') +
        '))'
    }
  }
}
export function methods(m, obj, name, args, n) {
  if (obj.type === 'dictionary') return dictionary(m, obj, name, args)
  if (obj.type === 'global') {
    if (obj.name === 'Array' && name === 'isArray' && args.length === 1)
      return constant(['array', 'tuple'].includes(args[0].type))
    if (obj.name === 'Number' && name === 'isInteger' && args.length === 1)
      return args[0].type !== 'number'
        ? constant(false)
        : bool('(mod_floor(' + args[0].code + ')==' + args[0].code + ')')
    if (obj.name === 'Object' && args[0]?.fields) {
      const fields = [...args[0].fields]
      if (name === 'keys') return tuple(fields.map(([key]) => constant(key)))
      if (name === 'values') return tuple(fields.map(([, v]) => v))
      if (name === 'entries') return tuple(fields.map(([key, v]) => tuple([constant(key), v])))
    }
  }
  if (obj.type === 'string') {
    const s = obj.code
    if (!args.length) {
      if (name === 'trim') return str('text_trim(' + s + ')')
      if (['toUpperCase', 'toLowerCase'].includes(name))
        return str('text_case(' + s + ',' + Number(name === 'toUpperCase') + ')')
    }
    if (['slice', 'substring'].includes(name) && args.length <= 2)
      return str(
        'text_range(' +
          s +
          ',' +
          (args.length ? int(args[0]) : 0) +
          ',' +
          (args[1] ? int(args[1]) : 'length(' + s + ')') +
          ',' +
          Number(name === 'substring') +
          ')'
      )
    if (name === 'charAt' && args.length === 1) return str('mod_char(' + s + ',' + int(args[0]) + ')')
    if (['includes', 'startsWith', 'endsWith', 'indexOf'].includes(name) && args.length === 1) {
      const pos =
        'text_search(' +
        s +
        ',' +
        text(args[0]) +
        ',0,' +
        (name === 'startsWith' ? 1 : name === 'endsWith' ? 2 : 0) +
        ')'
      return name === 'indexOf' ? num(pos) : bool('(' + pos + '>=0)')
    }
  }
  if (primitive(obj) && name === 'toString' && !args.length) return str(text(obj))
  if (obj.items) {
    if (name === 'join' && args.length < 2) {
      const sep = args.length ? text(args[0]) : 'L","'
      return str(
        obj.items
          .map(text)
          .reduce((a, b, i) => (i ? 'concat(concat(' + a + ',' + sep + '),' + b + ')' : b), 'L""')
      )
    }
    if (name === 'map' && args.length === 1)
      return tuple(obj.items.map((v, i) => m.call(args[0], [v, constant(i), obj], n)))
    if (name === 'reduce' && (args.length === 2 || (args.length === 1 && obj.items.length))) {
      let out = args[1] ?? obj.items[0]
      for (let i = args.length === 2 ? 0 : 1; i < obj.items.length; i++)
        out = m.local(m.call(args[0], [out, obj.items[i], constant(i), obj], n))
      return out
    }
    if ((name === 'some' || name === 'every') && args.length === 1) {
      const test = obj.items
        .map((v, i) => condition(m.call(args[0], [v, constant(i), obj], n)))
        .join(name === 'some' ? '||' : '&&')
      return test ? bool('(' + test + ')') : constant(name === 'every')
    }
  }
}
