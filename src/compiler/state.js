// Objects are statically typed records. Their property names never enter C
// source. Lists own an inline buffer so a hot reload can copy one binding
// without retaining addresses from the previous Wasm instance.
import { expr, expect, scalar, cType, property, named } from './expressions.js'

function fields(ctx, obj) {
  const entries = new Map()
  for (const p of obj.properties) {
    const key = p.key?.name ?? p.key?.value
    if (p.type !== 'ObjectProperty' || p.computed || typeof key !== 'string' || entries.has(key))
      ctx.source.fail(p, 'Use unique literal property names in a native record.')
    entries.set(key, p.value)
  }
  if (!entries.size || entries.size > 64) ctx.source.fail(obj, 'Use 1 to 64 fields in a record.')
  return entries
}

export function storeScalar(ctx, name, at, value, mutable, ref = false) {
  const { source, build } = ctx,
    code = build.id('state')
  if (!scalar(value))
    source.fail(at, 'A record field needs text, a boolean, a number, a list or another record.')
  if (value.type === 'string') {
    if (at.value?.length >= build.textCap)
      source.fail(
        at,
        'State strings hold up to ' +
          (build.textCap - 1) +
          ' characters. Increase a textarea maxlength for longer notes.'
      )
    build.globals.push(`static u16 ${code}[TEXT_CAP];`)
    build.init.push(`copy(${code},${value.code},TEXT_CAP);`)
  } else {
    build.globals.push(`static int ${code};`)
    build.init.push(`${code}=${value.code};`)
  }
  if (mutable) build.refs.push({ code, type: value.type, name })
  return { type: value.type, code, mutable, ref, storage: mutable ? code : null }
}
export function container(ctx, name, ast, mutable, ref, depth = 0) {
  if (ctx.loop) ctx.source.fail(ast, 'Keep object and list storage in the parent of a v-for.')
  if (depth > 8) ctx.source.fail(ast, 'Use at most eight nested record levels.')
  if (ast.type === 'ArrayExpression') return list(ctx, name, ast, mutable, ref)
  if (ast.type !== 'ObjectExpression') return storeScalar(ctx, name, ast, expr(ctx, ast), mutable, ref)
  const members = new Map()
  for (const [key, value] of fields(ctx, ast))
    members.set(key, container(ctx, name + '.' + key, value, mutable, false, depth + 1))
  return { type: 'props', fields: members, ref, record: true }
}

// Infer an initially empty list from a literal insertion or replacement.
// A string default also makes ref([]) useful with select multiple.
function inferEmpty(ctx, name) {
  let found,
    assigned = false
  function visit(n) {
    if (!n || typeof n !== 'object' || found) return
    const accepts = (receiver) => {
      if (receiver.type === 'MemberExpression' && property(receiver) === 'value') receiver = receiver.object
      return named(receiver, name)
    }
    let arg
    if (n.type === 'CallExpression' && n.callee.type === 'MemberExpression' && accepts(n.callee.object)) {
      const method = property(n.callee)
      if (['push', 'unshift'].includes(method)) arg = n.arguments[0]
      if (method === 'splice') arg = n.arguments[2]
    }
    if (n.type === 'AssignmentExpression' && accepts(n.left)) {
      if (n.right.type === 'ArrayExpression') arg = n.right.elements[0]
      else assigned = true
    }
    if (arg) {
      if (['NumericLiteral', 'StringLiteral', 'BooleanLiteral'].includes(arg.type)) found = arg
      if (
        arg.type === 'ObjectExpression' &&
        arg.properties.every((p) =>
          ['NumericLiteral', 'StringLiteral', 'BooleanLiteral'].includes(p.value?.type)
        )
      )
        found = arg
      if (arg.type === 'Identifier' && ctx.vars.has(arg.name) && scalar(ctx.vars.get(arg.name))) found = arg
    }
    for (const [k, v] of Object.entries(n)) if (k !== 'loc' && k !== 'extra') visit(v)
  }
  visit(ctx.source.program.body)
  if (!found && assigned) return projectedFields(ctx, name)
  return found
}

// An empty JSON-backed list has no seed value. Project just the fields the
// template reads. Literal rows still take precedence for typed projections.
function projectedFields(ctx, name) {
  const keys = new Map()
  function scan(n, alias) {
    if (!n || typeof n !== 'object') return
    if (n.type === 'MemberExpression' && named(n.object, alias)) {
      const key = property(n)
      if (key && key !== 'length') keys.set(key, n)
    }
    for (const [k, v] of Object.entries(n)) if (k !== 'loc' && k !== 'extra') scan(v, alias)
  }
  function visit(el, alias) {
    if (el.type === 5 && alias) scan(ctx.source.expr(el.content), alias)
    if (el.type !== 1) return
    const loop = el.props.find((p) => p.name === 'for')?.forParseResult
    if (loop?.source?.content?.trim() === name) alias = loop.value?.content
    else if (loop?.value?.content === alias) alias = undefined
    if (alias)
      for (const p of el.props) {
        if (p.type !== 7 || p.name === 'for' || !p.exp?.content) continue
        if (p.name === 'on') scan(ctx.source.js(p.exp.content, p.exp.loc.start).program, alias)
        else scan(ctx.source.expr(p.exp), alias)
      }
    for (const child of el.children) visit(child, alias)
  }
  visit(ctx.source.template)
  if (!keys.size) return
  return {
    type: 'ObjectExpression',
    properties: [...keys].map(([key, node]) => ({
      type: 'ObjectProperty',
      key: { name: key },
      value: { type: 'StringLiteral', value: '', loc: node.loc }
    }))
  }
}

function recordValues(ctx, ast, expected) {
  if (ast.type !== 'ObjectExpression')
    ctx.source.fail(ast, 'Use an object literal with the same fields as the other list entries.')
  const props = fields(ctx, ast),
    values = []
  if (expected.size !== props.size) ctx.source.fail(ast, 'Each list entry must have the same fields.')
  for (const [key, field] of expected) {
    const p = props.get(key)
    if (!p) ctx.source.fail(ast, 'Missing list field ' + key + '.')
    values.push({ ...field, code: expect(ctx, p, expr(ctx, p), field.type) })
  }
  return values
}
function assignments(ctx, arr, address, ast) {
  const fill = (target, type, value) =>
    type === 'string' ? `copy(${target},${value},TEXT_CAP);` : `${target}=${value};`
  if (arr.shape)
    return recordValues(ctx, ast, arr.shape)
      .map((v) => fill(address + '.' + v.field, v.type, v.code))
      .join('')
  return fill(address, arr.item, expect(ctx, ast, expr(ctx, ast), arr.item))
}

function list(ctx, name, ast, mutable, ref) {
  const { build, source } = ctx,
    count = ast.elements.length
  if (count > 512 || (!count && !mutable) || ast.elements.some((e) => !e || e.type === 'SpreadElement'))
    source.fail(ast, 'Use up to 512 list entries with no holes or spreads.')
  const first = ast.elements[0] ?? inferEmpty(ctx, name)
  const shape = first?.type === 'ObjectExpression' ? new Map() : null
  const code = build.id('list'),
    entry = build.id('Entry')
  let item, bytes
  if (shape) {
    let def = '',
      size = 0
    for (const [key, p] of fields(ctx, first)) {
      const v = expr(ctx, p)
      if (!scalar(v)) source.fail(p, 'Use scalar fields in a list of records.')
      const field = 'field' + shape.size
      shape.set(key, { type: v.type, field })
      def += v.type === 'string' ? `u16 ${field}[TEXT_CAP];` : `int ${field};`
      size += v.type === 'string' ? build.textCap * 2 : 4
    }
    build.globals.push(`typedef struct{${def}}${entry};`)
    item = 'props'
    bytes = size
  } else {
    item = first ? expr(ctx, first).type : 'string'
    if (!['number', 'string', 'boolean'].includes(item))
      source.fail(ast, 'Use a homogeneous list of scalars or records.')
    bytes = item === 'string' ? build.textCap * 2 : 4
    build.globals.push(
      item === 'string' ? `typedef u16 ${entry}[TEXT_CAP];` : `typedef ${cType(item)} ${entry};`
    )
  }
  const listBudget = build.networkText ? 262144 : 65536
  const capacity = mutable ? Math.max(count, Math.min(512, Math.floor(listBudget / bytes))) : count
  if (!capacity) source.fail(ast, 'This record cannot fit into a single list entry. Use fewer string fields.')
  build.listBytes = (build.listBytes || 0) + capacity * bytes
  if (build.listBytes > 2 * 1024 * 1024) source.fail(ast, 'Use at most 2 MiB of native list storage.')
  build.globals.push(`static struct{int count;${entry} items[${capacity}];}${code};`)
  const arr = {
    type: 'array',
    item,
    shape,
    code: code + '.items',
    length: code + '.count',
    capacity,
    entry,
    mutable,
    ref,
    storage: mutable ? code : null
  }
  build.init.push(`${code}.count=${count};`)
  for (const [i, p] of ast.elements.entries())
    build.init.push(assignments(ctx, arr, `${code}.items[${i}]`, p))
  if (mutable)
    build.refs.push({
      code,
      name,
      type: 'array',
      item,
      capacity,
      bytes: 4 + capacity * bytes,
      fields: shape ? [...shape] : null
    })
  return arr
}
export function arrayItem(arr, index, alias = false) {
  const code = `${arr.code}[${index}]`
  if (!arr.shape) return { type: arr.item, code, mutable: !alias && arr.mutable, storage: arr.storage }
  const fields = new Map()
  for (const [key, v] of arr.shape)
    fields.set(key, { type: v.type, code: code + '.' + v.field, mutable: arr.mutable, storage: arr.storage })
  return { type: 'props', fields, record: true }
}
export function arrayChange(ctx, arr, method, args, at) {
  const { source, build } = ctx
  if (!arr.mutable) source.fail(at, 'Use ref([...]) or reactive([...]) for a writable list.')
  const { length: n, capacity, code, entry } = arr
  let index = '0',
    remove = '0',
    add = args
  const integer = (p) => expect(ctx, p, expr(ctx, p), 'number')
  if (method === 'reverse' && !args.length) return `reverse_list(${code},sizeof(${entry}),${n});`
  if (['pop', 'shift'].includes(method) && !args.length) {
    index = method === 'pop' ? `${n}-1` : '0'
    remove = '1'
  } else if (['push', 'unshift'].includes(method)) index = method === 'push' ? n : '0'
  else if (method === 'splice' && args.length) {
    index = integer(args[0])
    remove = args.length > 1 ? integer(args[1]) : n
    add = args.slice(2)
  } else if (method === 'replace') {
    index = '0'
    remove = n
  } else source.fail(at, 'Use push, pop, unshift, shift, splice or reverse on a reactive list.')
  if (add.length > capacity) source.fail(at, 'Too many inserted items. List capacity is ' + capacity + '.')
  const temp = build.id('insert')
  const prepare = add.length
    ? `static ${entry} ${temp}[${add.length}];` +
      add
        .map((arg, i) => {
          if (!arg || arg.type === 'SpreadElement')
            source.fail(at, 'Use individual values when inserting list items.')
          return assignments(ctx, arr, `${temp}[${i}]`, arg)
        })
        .join('')
    : ''
  return `{${prepare}change_list(${code},sizeof(${entry}),&${n},${capacity},${index},${remove},${add.length ? temp : '0'},${add.length});}`
}
