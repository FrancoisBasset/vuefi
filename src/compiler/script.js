import { vectorAssignment, vectorAction } from './canvas.js'
import { hook, hookNames } from './lifecycle.js'
import { cType, expect, expr, named, property, scalar, truth } from './expressions.js'
import { mediaAction, mediaAssignment, templateRef } from './media.js'
import { elementAction } from './attributes.js'

function checkName(ctx, id) {
  if (id.type !== 'Identifier') ctx.source.fail(id, 'Use a single identifier here.')
  if (
    ['ref', 'computed', 'uefi', 'Math', ...hookNames, 'defineProps', 'defineEmits', '$event'].includes(
      id.name
    )
  )
    ctx.source.fail(id, `${id.name} is reserved by VueFI.`)
}
function bind(ctx, id, value) {
  checkName(ctx, id)
  ctx.vars.set(id.name, value)
}

function defineProps(ctx, arg) {
  if (arg.type !== 'ObjectExpression') ctx.source.fail(arg, 'Use defineProps({ title: String }).')
  const fields = new Map()
  for (const prop of arg.properties) {
    const name = prop.key?.name
    if (
      prop.type !== 'ObjectProperty' ||
      prop.computed ||
      !name ||
      prop.value.type !== 'Identifier' ||
      !['String', 'Number', 'Boolean'].includes(prop.value.name) ||
      fields.has(name)
    )
      ctx.source.fail(prop, 'Declare each prop once as String, Number or Boolean.')
    if (!ctx.props.has(name)) ctx.source.fail(prop, `Missing required prop "${name}".`)
    const type = prop.value.name.toLowerCase()
    const value = ctx.props.get(name)
    expect(ctx, prop, value, type)
    fields.set(name, { type, code: value.code })
  }
  ctx.propNames = fields
  return { type: 'props', fields }
}

function initial(ctx, init, id) {
  const { build, source } = ctx
  const callee = init.type === 'CallExpression' ? init.callee : null
  const arg = init.arguments?.[0]
  if (
    callee?.type === 'Identifier' &&
    ['setInterval', 'setTimeout', 'requestAnimationFrame'].includes(callee.name)
  ) {
    const code = build.id('timer')
    ctx.hooks.push({ call: init, handle: code })
    return { type: 'timer', code }
  }
  if (callee && init.arguments.length !== 1 && callee.type === 'Identifier')
    source.fail(init, 'Expected one argument.')
  if (named(callee, 'defineProps')) {
    if (ctx.propNames) source.fail(init, 'Declare props once.')
    return defineProps(ctx, arg)
  }
  if (named(callee, 'defineEmits')) {
    if (arg.type !== 'ArrayExpression' || ctx.events) source.fail(init, "Use defineEmits(['change']) once.")
    ctx.events = new Set()
    for (const e of arg.elements) {
      if (e?.type !== 'StringLiteral' || !/^[a-z][\w-]*(?::[a-zA-Z][\w-]*)?$/.test(e.value))
        source.fail(arg, 'Use literal event names.')
      if (ctx.events.has(e.value)) source.fail(e, 'Declare each event only once.')
      ctx.events.add(e.value)
    }
    ctx.emitter = id.name
    return { type: 'emitter' }
  }
  if (named(callee, 'computed')) {
    if (
      arg.type !== 'ArrowFunctionExpression' ||
      arg.async ||
      arg.params.length ||
      arg.body.type === 'BlockStatement'
    )
      source.fail(arg, 'Use computed(() => expression).')
    const value = expr(ctx, arg.body)
    if (!scalar(value)) source.fail(arg, 'A computed value must be a scalar.')
    return { type: value.type, code: value.code, computed: true }
  }
  const code = build.id('state')
  if (init.type === 'ArrayExpression') {
    if (
      !init.elements.length ||
      init.elements.length > 512 ||
      init.elements.some((a) => !a || !['NumericLiteral', 'BooleanLiteral', 'StringLiteral'].includes(a.type))
    )
      source.fail(init, 'Use an array of 1..512 literals of the same type.')
    const list = init.elements.map((a) => expr(ctx, a))
    const item = list[0].type
    const values = list.map((v, i) => expect(ctx, init.elements[i], v, item))
    build.globals.push(`static const ${cType(item)} ${code}[] = {${values.join(',')}};`)
    return { type: 'array', item, length: String(values.length), code }
  }
  const mutable = named(callee, 'ref')
  if (ctx.loop && mutable)
    source.fail(init, 'A component in v-for must be stateless. Keep its refs in the parent.')
  if (mutable && arg.type === 'NullLiteral') return templateRef(ctx, id)
  const value = expr(ctx, mutable ? arg : init)
  if (!mutable && ['context', 'gradient'].includes(value.type)) {
    if (value.init) build.init.push(value.init)
    return { ...value, init: undefined }
  }
  if (!scalar(value)) source.fail(init, 'Expected a scalar initial value or a literal array.')
  if (ctx.loop) {
    if (!['NumericLiteral', 'BooleanLiteral', 'StringLiteral'].includes(init.type))
      source.fail(init, 'Use computed() for values derived from loop props.')
    return value
  }
  if (value.type === 'string') {
    if ((mutable ? arg : init).value?.length >= 256)
      source.fail(init, 'State strings hold up to 255 characters.')
    build.globals.push(`static u16 ${code}[TEXT_CAP];`)
    build.init.push(`copy(${code}, ${value.code}, TEXT_CAP);`)
  } else {
    build.globals.push(`static int ${code};`)
    build.init.push(`${code} = ${value.code};`)
  }
  if (mutable) build.refs.push({ code, type: value.type, name: id.name })
  return { type: value.type, code, mutable, ref: mutable }
}

export function setup(source, build, props, listeners, loop) {
  build.instances.push([source.file, source.script, [...props]])
  const ctx = {
    source,
    build,
    props,
    listeners,
    loop,
    vars: new Map(),
    hooks: [],
    surfaces: new Map(),
    methods: new Map(),
    imports: new Map()
  }

  for (const n of source.program.body) {
    if (n.type === 'ImportDeclaration') {
      if (n.attributes?.length) source.fail(n, 'Import attributes are unsupported.')
      if (n.source.value === 'vue' || n.source.value === 'vuefi') {
        if (
          !n.specifiers.length ||
          n.specifiers.some(
            (s) =>
              s.type !== 'ImportSpecifier' ||
              !['ref', 'computed', 'uefi', ...hookNames].includes(s.imported.name) ||
              s.local.name !== s.imported.name
          )
        )
          source.fail(n, 'Use the implicit ref, computed, uefi and onTick helpers.')
      } else {
        const s = n.specifiers[0]
        if (n.specifiers.length !== 1 || s.type !== 'ImportDefaultSpecifier' || !/^[A-Z]/.test(s.local.name))
          source.fail(n, "Import a local component with import Card from './Card.vue'.")
        checkName(ctx, s.local)
        ctx.imports.set(s.local.name, source.resolve(n.source.value, n, '.vue', true))
      }
    } else if (n.type === 'VariableDeclaration' && n.kind === 'const') {
      for (const d of n.declarations) {
        if (!d.init) source.fail(d, 'Initialize each variable.')
        bind(ctx, d.id, initial(ctx, d.init, d.id))
      }
    } else if (n.type === 'FunctionDeclaration' && !n.async && !n.generator) {
      checkName(ctx, n.id)
      if (n.params.some((p) => p.type !== 'Identifier')) source.fail(n, 'Use simple event parameters.')
      ctx.methods.set(n.id.name, { node: n, ctx, used: false })
    } else if (
      n.type === 'ExpressionStatement' &&
      n.expression.type === 'CallExpression' &&
      n.expression.callee.type === 'Identifier' &&
      hookNames.includes(n.expression.callee.name)
    ) {
      ctx.hooks.push({ call: n.expression })
    } else
      source.fail(
        n,
        'Use const, ref(), computed(), function declarations and local .vue imports in <script setup>.'
      )
  }
  for (const name of props.keys())
    if (!ctx.propNames?.has(name)) source.fail(source.template, `Unknown prop "${name}".`)
  for (const name of listeners.keys())
    if (!ctx.events?.has(name)) source.fail(source.template, `Undeclared event "${name}".`)
  for (const entry of ctx.hooks) hook(ctx, entry.call, entry.handle)
  return ctx
}

function firmwareCall(ctx, n) {
  const field = property(n.callee),
    args = n.arguments
  const { features } = ctx.build
  if (field === 'exit' && !args.length) return 'if (!fault) sys.exit_requested = 1;'
  if (field === 'launch' && args.length === 1) {
    const path = args[0].value
    if (
      args[0].type !== 'StringLiteral' ||
      !/^\/(?:[\w -]+\/)*[\w .-]+\.efi$/i.test(path) ||
      path.length > 255
    )
      ctx.source.fail(n, "Use a literal absolute .efi path, for example uefi.launch('/EFI/Tools/Demo.efi').")
    features.add('STORAGE')
    return `if (!fault) launch(${ctx.source.literal(path.replaceAll('/', '\\'), n)});`
  }
  features.add('FILES')
  if (field === 'up' && !args.length) return 'if (!fault) parent_dir();'
  if (field === 'refresh' && !args.length) return 'if (!fault) read_dir();'
  if (field === 'open' && args.length === 1)
    return `if (!fault) open_entry(${expect(ctx, args[0], expr(ctx, args[0]), 'number')});`
  ctx.source.fail(n, 'Expected uefi.exit(), open(index), up(), refresh() or launch(path).')
}

function local(ctx, id, value, mutable = false) {
  const code = ctx.build.id('local')
  if (['context', 'gradient'].includes(value.type)) {
    if (mutable) ctx.source.fail(id, 'Declare drawing handles with const.')
    bind(ctx, id, { ...value, init: undefined })
    return value.init || ''
  }
  if (!scalar(value)) ctx.source.fail(id, 'Only scalar arguments and local values are supported.')
  bind(ctx, id, { code, type: value.type, mutable })
  // Handlers are synchronous and non-recursive. Each expanded local has its
  // own storage, keeping arbitrarily many 512-byte buffers off the EFI stack.
  if (value.type === 'string') return `static u16 ${code}[TEXT_CAP]; copy(${code}, ${value.code}, TEXT_CAP);`
  return `int ${code} = ${value.code};`
}
function call(ctx, n, fn, args) {
  const method = ctx.methods.get(fn)
  if (!method) ctx.source.fail(n, `Unknown handler "${fn}". Declare a function in <script setup>.`)
  const { build } = ctx
  if (++build.expandedCalls > 4096)
    ctx.source.fail(n, 'Too many expanded handler calls. Simplify the call tree.')
  if (build.calls.includes(method) || build.calls.length >= 16)
    ctx.source.fail(n, 'Recursive or deeply nested handler calls are unsupported.')
  if (method.node.params.length !== args.length)
    ctx.source.fail(n, `${fn} expects ${method.node.params.length} argument(s).`)
  const scope = { ...method.ctx, vars: new Map(method.ctx.vars) }
  const params = method.node.params.map((p, i) => {
    if (args[i].type !== 'props') return local(scope, p, args[i])
    bind(scope, p, args[i])
    return ''
  })
  method.used = true
  build.calls.push(method)
  const body = statement(scope, method.node.body)
  build.calls.pop()
  return `do { ${params.join(' ')} ${body} } while (0);`
}

function effect(ctx, n) {
  const { source } = ctx
  if (n.type === 'UpdateExpression' || n.type === 'AssignmentExpression') {
    if (n.left?.type === 'MemberExpression') {
      const object = expr(ctx, n.left.object)
      if (object.type === 'context') return vectorAssignment(ctx, object, n)
      if (object.type === 'player' && property(n.left) !== 'value') return mediaAssignment(ctx, object, n)
    }
    const left = expr(ctx, n.left ?? n.argument)
    if (!left.mutable) source.fail(n, 'Only refs and local let variables can change.')
    const op = n.operator
    if (n.type === 'UpdateExpression') {
      expect(ctx, n, left, 'number')
      return `${left.code}${op};`
    }
    const right = expect(ctx, n.right, expr(ctx, n.right), left.type)
    if (left.type === 'string' && ['=', '+='].includes(op))
      return `copy(${left.code}, ${op === '=' ? right : `concat(${left.code}, ${right})`}, TEXT_CAP);`
    if (op === '=' || (left.type === 'number' && ['+=', '-=', '*='].includes(op)))
      return `${left.code} ${op} ${right};`
    source.fail(n, 'Unsupported assignment for this type.')
  }
  if (n.type === 'CallExpression') {
    if (
      n.callee.type === 'Identifier' &&
      ['clearInterval', 'clearTimeout', 'cancelAnimationFrame'].includes(n.callee.name)
    ) {
      const handle = n.arguments.length === 1 && expr(ctx, n.arguments[0])
      if (handle?.type !== 'timer') source.fail(n, 'Pass a timer handle.')
      return `${handle.code}=0;`
    }
    if (n.callee.type === 'MemberExpression' && named(n.callee.object, 'uefi')) return firmwareCall(ctx, n)
    if (n.callee.type === 'MemberExpression') {
      const object = expr(ctx, n.callee.object)
      if (['context', 'gradient'].includes(object.type)) return vectorAction(ctx, object, n)
      if (object.type === 'element') return elementAction(ctx, object, n.callee, n.arguments, n)
      if (object.type === 'player') return mediaAction(ctx, object, n.callee, n.arguments, n)
    }
    if (ctx.emitter && named(n.callee, ctx.emitter)) {
      const [event, payload] = n.arguments
      if (event?.type !== 'StringLiteral' || !ctx.events.has(event.value) || n.arguments.length > 2)
        source.fail(n, "Use emit('name', value) with a declared event and at most one scalar value.")
      const v = payload ? expr(ctx, payload) : null
      if (v && !scalar(v)) source.fail(payload, 'Use a scalar event value.')
      const target = ctx.listeners.get(event.value)
      if (!target) return ''
      target.used = true
      if (target.model) {
        if (!v) source.fail(event, 'Provide the new value for component v-model.')
        const code = expect(ctx, payload, v, target.model.type)
        return v.type === 'string'
          ? `copy(${target.model.code},${code},TEXT_CAP);`
          : `${target.model.code}=${code};`
      }
      const vars = new Map(target.ctx.vars)
      if (v) vars.set('$event', v)
      return handler({ ...target.ctx, vars }, target.node)
    }
    if (n.callee.type === 'Identifier')
      return call(
        ctx,
        n,
        n.callee.name,
        n.arguments.map((a) => expr(ctx, a))
      )
  }
  source.fail(n, 'Expected an assignment, increment or handler call.')
}
function statement(ctx, n) {
  switch (n.type) {
    case 'BlockStatement': {
      if (n.directives.length) ctx.source.fail(n, 'Directives are unsupported.')
      const nested = { ...ctx, vars: new Map(ctx.vars) }
      return '{\n' + n.body.map((s) => statement(nested, s)).join('\n') + '\n}'
    }
    case 'IfStatement': {
      const yes = statement(ctx, n.consequent)
      const no = n.alternate ? ' else { ' + statement(ctx, n.alternate) + ' }' : ''
      return `if (${truth(ctx, n.test)}) { ${yes} }${no}`
    }
    case 'ReturnStatement':
      if (!n.argument) return 'break;'
      break
    case 'ExpressionStatement':
      return effect(ctx, n.expression)
    case 'VariableDeclaration':
      if (n.kind !== 'var' && n.declarations.every((d) => d.init))
        return n.declarations.map((d) => local(ctx, d.id, expr(ctx, d.init), n.kind === 'let')).join('\n')
      break
  }
  ctx.source.fail(n, `Unsupported statement (${n.type}). Use if/else, local values and assignments.`)
}
export function callback(ctx, n, args) {
  if (n.type === 'Identifier') {
    const arity = ctx.methods.get(n.name)?.node.params.length ?? 0
    return call(ctx, n, n.name, args.slice(0, arity))
  }
  if (
    !['ArrowFunctionExpression', 'FunctionExpression'].includes(n.type) ||
    n.async ||
    n.generator ||
    n.params.length > args.length
  )
    ctx.source.fail(n, 'Use a synchronous function with up to ' + args.length + ' parameter(s).')
  const scope = { ...ctx, vars: new Map(ctx.vars) }
  for (const [i, p] of n.params.entries()) bind(scope, p, args[i])
  return n.body.type === 'BlockStatement'
    ? 'do ' + statement(scope, n.body) + ' while(0);'
    : effect(scope, n.body)
}
export function handler(ctx, n) {
  const event = ctx.vars.get('$event')
  if (n.type === 'Identifier')
    return call(ctx, n, n.name, event && ctx.methods.get(n.name)?.node.params.length === 1 ? [event] : [])
  if (n.type === 'ArrowFunctionExpression' && !n.async && n.params.length < 2) {
    const scope = { ...ctx, vars: new Map(ctx.vars) }
    if (n.params.length) {
      if (!event) ctx.source.fail(n, 'No event argument is available here.')
      bind(scope, n.params[0], event)
    }
    return n.body.type === 'BlockStatement'
      ? 'do ' + statement(scope, n.body) + ' while(0);'
      : effect(scope, n.body)
  }
  if (n.type === 'SequenceExpression') return n.expressions.map((e) => effect(ctx, e)).join(' ')
  if (n.type === 'BlockStatement') return 'do ' + statement(ctx, n) + ' while(0);'
  return effect(ctx, n)
}
