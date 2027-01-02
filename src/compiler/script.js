import { importedAction } from './modules/bridge.js'
import { importModule } from './modules/graph.js'
import { startAsync } from './async.js'
import { pageMeta } from './router/meta.js'
import { navigate, routeHelpers, useRouting } from './router/bindings.js'
import { navigationHook, registerNavigation } from './router/guards.js'
import { assignJSON } from './web.js'
import { networkObject, networkAction } from './network.js'
import { container, storeScalar, arrayChange, arrayItem } from './state.js'
import { vectorAssignment, vectorAction, localExpression } from './canvas.js'
import { hook, hookNames, scheduleFrame } from './lifecycle.js'
import { cType, expect, expr, named, property, scalar, truth } from './expressions.js'
import { mediaAction, mediaAssignment, templateRef } from './media.js'
import { elementAction } from './attributes.js'

function checkName(ctx, id) {
  if (id.type !== 'Identifier') ctx.source.fail(id, 'Use a single identifier here.')
  if (
    [
      'useNetwork',
      ...routeHelpers,
      'useRadio',
      'useDownload',
      'JSON',
      'fetch',
      'AbortController',
      'ref',
      'reactive',
      'computed',
      'uefi',
      'Math',
      'String',
      'Number',
      'Boolean',
      ...hookNames,
      'defineProps',
      'defineEmits',
      '$event'
    ].includes(id.name)
  )
    ctx.source.fail(id, `${id.name} is reserved by VueFI.`)
}
export function bind(ctx, id, value) {
  checkName(ctx, id)
  ctx.vars.set(id.name, value)
}

function defineProps(ctx, arg) {
  const fields = new Map()
  function add(prop, name, declared) {
    if (fields.has(name)) ctx.source.fail(prop, `Duplicate prop "${name}".`)
    if (!ctx.props.has(name)) ctx.source.fail(prop, `Missing required prop "${name}".`)
    const value = ctx.props.get(name)
    if (declared) expect(ctx, prop, value, declared)
    if (value.type === 'array') {
      // Reuse the parent's storage and item layout. Indexed and v-for fields
      // inherit this read-only flag through arrayItem().
      fields.set(name, { ...value, mutable: false, ref: false })
    } else {
      if (!scalar(value)) ctx.source.fail(prop, 'Pass a string, number, boolean or list as a prop.')
      const { type, code, storage, derive } = value
      fields.set(name, { type, code, storage, derive })
    }
  }
  if (arg.type === 'ArrayExpression') {
    for (const prop of arg.elements) {
      if (prop?.type !== 'StringLiteral' || !/^[a-zA-Z_$][\w$-]*$/.test(prop.value))
        ctx.source.fail(prop ?? arg, "Use literal prop names, e.g. defineProps(['title', 'items']).")
      add(prop, prop.value)
    }
  } else if (arg.type === 'ObjectExpression') {
    for (const prop of arg.properties) {
      if (
        prop.type !== 'ObjectProperty' ||
        prop.computed ||
        !prop.key.name ||
        prop.value.type !== 'Identifier' ||
        !['String', 'Number', 'Boolean', 'Array'].includes(prop.value.name)
      )
        ctx.source.fail(prop, 'Declare each prop as String, Number, Boolean or Array.')
      add(prop, prop.key.name, prop.value.name.toLowerCase())
    }
  } else ctx.source.fail(arg, "Use defineProps({ title: String }) or defineProps(['title']).")
  ctx.propNames = fields
  return { type: 'props', fields }
}

function initial(ctx, init, id) {
  const { build, source } = ctx
  if (init.type === 'NewExpression' && named(init.callee, 'AbortController') && !init.arguments.length) {
    const code = build.id('abort')
    build.globals.push(`static int ${code};`)
    build.init.push(`${code}=0;`)
    return { type: 'abort', code }
  }
  const callee = init.type === 'CallExpression' ? init.callee : null
  if (named(callee, 'useRoute') || named(callee, 'useRouter')) return useRouting(ctx, init)
  const arg = init.arguments?.[0]
  if (
    callee?.type === 'Identifier' &&
    ['setInterval', 'setTimeout', 'requestAnimationFrame'].includes(callee.name)
  ) {
    const code = build.id('timer')
    ctx.hooks.push({ call: init, handle: code })
    return { type: 'timer', code, animation: callee.name === 'requestAnimationFrame' }
  }
  if (
    callee &&
    init.arguments.length !== 1 &&
    callee.type === 'Identifier' &&
    ['ref', 'reactive', 'computed', 'defineProps', 'defineEmits'].includes(callee.name)
  )
    source.fail(init, 'Expected one argument.')
  if (named(callee, 'useDownload')) {
    if (init.arguments.length) source.fail(init, 'Use useDownload() then download.prepare(url).')
    for (const feature of ['DOWNLOAD', 'VOLUMES', 'NETWORK', 'WEB']) build.features.add(feature)
    return { type: 'download', firmware: true }
  }
  if (named(callee, 'useRadio')) {
    if (init.arguments.length) source.fail(init, 'Use useRadio() then radio.play(url).')
    for (const feature of ['RADIO', 'MP3', 'AUDIO', 'OUTPUTS', 'NETWORK', 'WEB']) build.features.add(feature)
    return { type: 'radio', firmware: true }
  }
  if (named(callee, 'useNetwork')) {
    if (init.arguments.length)
      source.fail(init, 'Use useNetwork() and set network options in vuefi.config.json.')
    return networkObject(ctx)
  }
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
    return {
      type: value.type,
      code: value.code,
      computed: true,
      derive: (track) => expr({ ...ctx, track }, arg.body)
    }
  }
  const record = named(callee, 'reactive')
  const mutable = named(callee, 'ref')
  const at = mutable || record ? arg : init
  if (mutable && arg.type === 'ArrayExpression' && !arg.elements.length) {
    const group = templateRef(ctx, id, true)
    if (group) return group
  }
  if (
    at.type === 'ObjectExpression' ||
    (at.type === 'ArrayExpression' && (mutable || record || at.elements[0]?.type === 'ObjectExpression'))
  )
    return container(ctx, id.name, at, mutable || record, mutable)
  if (record) source.fail(at, 'Use reactive() with an object or array literal.')
  if (init.type === 'ArrayExpression') {
    const code = build.id('state')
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
  if (ctx.loop && mutable)
    source.fail(init, 'A component in v-for must be stateless. Keep its refs in the parent.')
  if (mutable && arg.type === 'NullLiteral') return templateRef(ctx, id)
  const value = expr(ctx, mutable ? arg : init)
  if (!mutable && value.moduleHandle) {
    if (value.init) build.init.push(value.init)
    return { ...value, init: undefined }
  }
  if (!mutable && value.firmware) return value
  if (!mutable && ['context', 'gradient', 'imagedata', 'channels'].includes(value.type)) {
    if (value.init) build.init.push(value.init)
    return { ...value, code: value.handle || value.code, init: undefined }
  }
  if (!scalar(value)) source.fail(init, 'Expected a scalar initial value or a literal array.')
  if (ctx.loop) {
    if (!['NumericLiteral', 'BooleanLiteral', 'StringLiteral'].includes(init.type))
      source.fail(init, 'Use computed() for values derived from loop props.')
    return value
  }
  return storeScalar(ctx, id.name, at, value, mutable, mutable)
}

function moduleSetupAction(ctx, n) {
  if (!['CallExpression', 'AssignmentExpression', 'UpdateExpression'].includes(n.type)) return false
  const code = importedAction(ctx, n)
  if (code === undefined) return false
  ctx.build.init.push(code)
  return true
}

// A frame callback can close over a handler's local bindings long after the
// handler has returned. Reserve per-instance storage only for components that
// schedule callbacks. A comment or a text literal should not change the ABI.
function schedulesFrames(program) {
  const pending = [program]
  while (pending.length) {
    const node = pending.pop()
    if (
      node.type === 'CallExpression' &&
      (named(node.callee, 'requestAnimationFrame') ||
        (node.callee.type === 'MemberExpression' && property(node.callee) === 'setAnimationLoop'))
    )
      return true
    for (const child of Object.values(node)) if (Array.isArray(child) || child?.type) pending.push(child)
  }
  return false
}

export function setup(source, build, props, listeners, loop) {
  build.instances.push([source.file, source.script, [...props]])
  const ctx = {
    source,
    build,
    props,
    listeners,
    loop,
    routeScope: build.routeScope,
    routeTasks: build.router && new Map(),
    vars: new Map(),
    hooks: [],
    frameSites: new Map(),
    frameLocals: schedulesFrames(source.program),
    surfaces: new Map(),
    methods: new Map(),
    imports: new Map()
  }

  // Function declarations are hoisted. Collect them before lowering any
  // initializer, while leaving const bindings in source order.
  for (const n of source.program.body) {
    if (
      n.type === 'ImportDeclaration' &&
      !['vue', 'vuefi', 'vue-router'].includes(n.source.value) &&
      !n.source.value.endsWith('.vue')
    ) {
      for (const s of n.specifiers) checkName(ctx, s.local)
      importModule(ctx, n)
    }
    if (n.type !== 'FunctionDeclaration' || n.generator) continue
    checkName(ctx, n.id)
    if (n.params.some((p) => p.type !== 'Identifier')) source.fail(n, 'Use simple event parameters.')
    ctx.methods.set(n.id.name, { node: n, ctx, used: false })
  }
  for (const n of source.program.body) {
    if (n.type === 'ImportDeclaration') {
      if (
        n.attributes?.length &&
        !(
          n.source.value.endsWith('.json') &&
          n.attributes.length === 1 &&
          n.attributes[0].key.name === 'type' &&
          n.attributes[0].value.value === 'json'
        )
      )
        source.fail(n, 'Use only with { type: "json" } on a JSON file.')
      if (n.source.value === 'vue-router') {
        if (
          !n.specifiers.length ||
          n.specifiers.some(
            (s) =>
              s.type !== 'ImportSpecifier' ||
              s.local.name !== s.imported.name ||
              ![...routeHelpers, 'RouterLink', 'RouterView'].includes(s.local.name)
          )
        )
          source.fail(n, 'Use the built-in useRoute, useRouter, RouterView and RouterLink helpers.')
      } else if (n.source.value === 'vue' || n.source.value === 'vuefi') {
        if (
          !n.specifiers.length ||
          n.specifiers.some(
            (s) =>
              s.type !== 'ImportSpecifier' ||
              ![
                'ref',
                'reactive',
                'computed',
                'uefi',
                'useNetwork',
                ...routeHelpers,
                'useRadio',
                'useDownload',
                ...hookNames
              ].includes(s.imported.name) ||
              s.local.name !== s.imported.name
          )
        )
          source.fail(n, 'Use the implicit ref, computed, uefi and onTick helpers.')
      } else if (n.source.value.endsWith('.vue')) {
        const s = n.specifiers[0]
        if (n.specifiers.length !== 1 || s.type !== 'ImportDefaultSpecifier' || !/^[A-Z]/.test(s.local.name))
          source.fail(n, "Import a local component with import Card from './Card.vue'.")
        checkName(ctx, s.local)
        ctx.imports.set(s.local.name, source.resolve(n.source.value, n, '.vue', true))
      }
    } else if (n.type === 'VariableDeclaration' && n.kind === 'const') {
      for (const d of n.declarations) {
        if (!d.init) source.fail(d, 'Initialize each variable.')
        if (['ArrowFunctionExpression', 'FunctionExpression'].includes(d.init.type)) {
          checkName(ctx, d.id)
          if (d.init.id || d.init.generator || d.init.params.some((p) => p.type !== 'Identifier'))
            source.fail(d, 'Use a function with simple parameters.')
          ctx.methods.set(d.id.name, { node: d.init, ctx, used: false })
        } else bind(ctx, d.id, initial(ctx, d.init, d.id))
      }
    } else if (n.type === 'FunctionDeclaration' && !n.generator) {
      continue
    } else if (
      n.type === 'ExpressionStatement' &&
      ctx.build.modules?.units.size &&
      moduleSetupAction(ctx, n.expression)
    ) {
      continue
    } else if (pageMeta(n)) {
      if (!build.router?.pages.has(source.filename))
        source.fail(n, 'definePageMeta() belongs in a .vue file under pages/.')
    } else if (
      n.type === 'ExpressionStatement' &&
      n.expression.type === 'CallExpression' &&
      registerNavigation(ctx, n.expression)
    ) {
      ctx.hooks.push({ call: n.expression, navigation: registerNavigation(ctx, n.expression) })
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
        'Use const, ref(), computed(), function declarations and static imports in <script setup>.'
      )
  }
  for (const name of props.keys())
    if (!ctx.propNames?.has(name)) source.fail(source.template, `Unknown prop "${name}".`)
  for (const name of listeners.keys())
    if (!ctx.events?.has(name)) source.fail(source.template, `Undeclared event "${name}".`)
  for (const entry of ctx.hooks) {
    if (entry.navigation) navigationHook(ctx, entry.call, entry.navigation)
    else hook(ctx, entry.call, entry.handle)
  }
  return ctx
}

function firmwareCall(ctx, n) {
  const field = property(n.callee),
    args = n.arguments
  const { features } = ctx.build
  if (field === 'detectNetworkDrivers') {
    if (args.length) ctx.source.fail(n, 'Call uefi.detectNetworkDrivers() without arguments.')
    features.add('DEVICES')
    return 'if (!fault) detect_network_drivers();'
  }
  if (field === 'exportDiagnostics' && args.length === 1) {
    for (const f of ['DEVICES', 'REPORT', 'VOLUMES', 'AUDIO']) features.add(f)
    return `export_report(${expect(ctx, args[0], expr(ctx, args[0]), 'number')});`
  }
  if (field === 'setPointerSpeed' && args.length === 2) {
    const settings = args.map((p) => expect(ctx, p, expr(ctx, p), 'number'))
    return `pointer_tune(${settings.join(',')});`
  }
  if (field === 'copy' && args.length === 1)
    return `copy(clipboard,${expect(ctx, n, expr(ctx, args[0]), 'string')},TEXT_CAP);`
  if (field === 'exit' && !args.length) return 'if (!fault) sys.exit_requested = 1;'
  // Package a separate EFI application. The Vue caller keeps its ordinary
  // lifecycle if the user cancels or the platform check rejects this PC.
  if (field === 'launchWifiStation') {
    if (args.length !== 1 || args[0].type !== 'StringLiteral' || args[0].value !== 'acer9560')
      ctx.source.fail(n, "Use uefi.launchWifiStation('acer9560') for the Acer PH317-52 station.")
    features.add('STORAGE')
    ctx.build.acer9560 = true
    return 'if (!fault) launch(L"\\\\EFI\\\\ACER9560.EFI");'
  }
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
  if (field === 'refresh' && !args.length) return 'if (!fault) refresh_files();'
  if (field === 'nextFiles' && !args.length) return 'page_files(1);'
  if (field === 'previousFiles' && !args.length) return 'page_files(-1);'
  if (field === 'selectVolume' && args.length === 1) {
    features.add('VOLUMES')
    return `choose_volume(${expect(ctx, args[0], expr(ctx, args[0]), 'number')});`
  }
  if (field === 'open' && args.length === 1)
    return `if (!fault) open_entry(${expect(ctx, args[0], expr(ctx, args[0]), 'number')});`
  ctx.source.fail(
    n,
    'Expected uefi.exit(), open(index), up(), refresh(), selectVolume(index), nextFiles(), previousFiles() or launch(path).'
  )
}

function local(ctx, id, value, mutable = false) {
  const code = ctx.build.id('local')
  if (value.moduleHandle) {
    if (mutable) ctx.source.fail(id, 'Declare module objects with const.')
    bind(ctx, id, { ...value, init: undefined })
    return value.init || ''
  }
  if (['context', 'gradient', 'imagedata', 'channels'].includes(value.type)) {
    if (mutable) ctx.source.fail(id, 'Declare drawing handles with const.')
    bind(ctx, id, { ...value, code: value.handle || value.code, init: undefined })
    return value.init || ''
  }
  if (value.type === 'coordinate') {
    if (mutable) ctx.source.fail(id, 'Declare fractional drawing coordinates with const.')
    bind(ctx, id, { type: 'coordinate', code })
    if (ctx.frameLocals) {
      ctx.build.globals.push('static double ' + code + ';')
      return code + '=' + value.code + ';'
    }
    return `double ${code}=${value.code};`
  }
  if (!scalar(value)) ctx.source.fail(id, 'Only scalar arguments and local values are supported.')
  bind(ctx, id, { code, type: value.type, mutable })
  // Handlers are synchronous and non-recursive. Each expanded local has its
  // own storage, keeping arbitrarily many 512-byte buffers off the EFI stack.
  if (ctx.frameLocals) {
    ctx.build.globals.push(
      value.type === 'string' ? 'static u16 ' + code + '[TEXT_CAP];' : 'static int ' + code + ';'
    )
    return value.type === 'string'
      ? 'copy(' + code + ',' + value.code + ',TEXT_CAP);'
      : code + '=' + value.code + ';'
  }
  if (value.type === 'string') return `static u16 ${code}[TEXT_CAP]; copy(${code}, ${value.code}, TEXT_CAP);`
  return `int ${code} = ${value.code};`
}
function methodScope(ctx, n, fn, args, asValue = false) {
  const method = ctx.methods.get(fn)
  if (!method) ctx.source.fail(n, `Unknown handler "${fn}". Declare a function in <script setup>.`)
  const { build } = ctx
  if (++build.expandedCalls > 4096)
    ctx.source.fail(n, 'Too many expanded handler calls. Simplify the call tree.')
  if (build.calls.includes(method) || build.calls.length >= 16)
    ctx.source.fail(n, 'Recursive or deeply nested handler calls are unsupported.')
  if (method.node.params.length !== args.length)
    ctx.source.fail(n, `${fn} expects ${method.node.params.length} argument(s).`)
  const scope = { ...method.ctx, track: ctx.track, vars: new Map(method.ctx.vars) }
  if (method.node.async) {
    if (asValue) ctx.source.fail(n, 'An async handler cannot return a synchronous value.')
    method.used = true
    build.calls.push(method)
    return { scope, asyncNode: method.node }
  }
  const params = method.node.params.map((p, i) => {
    if (!asValue && args[i].type !== 'props') return local(scope, p, args[i])
    bind(scope, p, args[i])
    return ''
  })
  method.used = true
  build.calls.push(method)
  return { scope, body: method.node.body, params: params.join(' ') }
}
export function pureCall(ctx, n) {
  const args = n.arguments.map((p) => expr(ctx, p))
  const { scope, body } = methodScope(ctx, n, n.callee.name, args, true)
  const value =
    body.type !== 'BlockStatement'
      ? body
      : body.body.length === 1 && body.body[0].type === 'ReturnStatement' && body.body[0].argument
  if (!value || body.directives?.length)
    ctx.source.fail(n, 'A value function must be a single expression or a single return statement.')
  const v = expr(scope, value)
  ctx.build.calls.pop()
  if (!scalar(v)) ctx.source.fail(n, 'Return a string, integer or boolean.')
  return { type: v.type, code: v.code }
}
function call(ctx, n, fn, args) {
  const { scope, body, params, asyncNode } = methodScope(ctx, n, fn, args)
  const code = asyncNode ? startAsync(scope, asyncNode, args) : block(scope, body, params)
  ctx.build.calls.pop()
  return code
}
function block(ctx, body, params = '') {
  const exit = ctx.build.id('done'),
    scope = { ...ctx, exit, nestedLoop: false }
  const code = body.type === 'BlockStatement' ? statement(scope, body) : effect(scope, body)
  return `do { ${params} ${code} ${exit}:; }while(0);`
}

function effect(ctx, n) {
  const { source } = ctx
  if (ctx.build.modules?.units.size) {
    const imported = importedAction(ctx, n)
    if (imported !== undefined) return imported
  }
  if (n.type === 'UpdateExpression' || n.type === 'AssignmentExpression') {
    if (n.left?.type === 'MemberExpression') {
      const object = expr({ ...ctx, track: null }, n.left.object)
      if (object.type === 'context') return vectorAssignment(ctx, object, n)
      if (object.type === 'player' && property(n.left) !== 'value') return mediaAssignment(ctx, object, n)
    }
    const left = expr({ ...ctx, track: null }, n.left ?? n.argument)
    if (left.scrollKey) {
      if (!['=', '+=', '-=', '++', '--'].includes(n.operator))
        source.fail(n, 'Assign a scroll offset with =, +=, -=, ++ or --.')
      const axis = left.scrollAxis
      const value = n.right ? expect(ctx, n.right, expr(ctx, n.right), 'number') : '1'
      if (n.operator === '=')
        return `request_position(${left.scrollKey},ACT_SCROLL_${axis ? 'TOP' : 'LEFT'},${value},0);`
      const delta = n.operator.startsWith('-') ? `-((unsigned)(${value}))` : value
      return `request_position(${left.scrollKey},ACT_SCROLL_BY,${axis ? '0' : delta},${axis ? delta : '0'});`
    }
    if (left.pixel) {
      const { buffer, index, size } = left.pixel
      const kind = ['=', '+=', '-=', '*=', '++', '--'].indexOf(n.operator)
      if (kind < 0) source.fail(n, 'Assign a pixel channel with =, +=, -=, *=, ++ or --.')
      const value = kind >= 4 ? '1' : expect(ctx, n.right, expr(ctx, n.right), 'number')
      return `v_channel(${buffer},${index},${size},${value},${kind >= 4 ? kind - 3 : kind});`
    }
    const read =
      n.operator !== '=' && ctx.track && left.storage ? `(void)${expr(ctx, n.left ?? n.argument).code};` : ''
    if (left.type === 'array' && n.operator === '=' && n.right?.type === 'ArrayExpression')
      return arrayChange(ctx, left, 'replace', n.right.elements, n)
    if (ctx.job && left.type === 'array' && n.operator === '=') {
      const right = expr(ctx, n.right)
      if (right.json) return assignJSON(ctx, left, right, n)
    }
    if (!left.mutable || !scalar(left))
      source.fail(n, 'Only refs, reactive fields and local let variables can change.')
    const op = n.operator
    if (n.type === 'UpdateExpression') {
      expect(ctx, n, left, 'number')
      return `${read}${left.code}${op};`
    }
    const right = expect(ctx, n.right, expr(ctx, n.right), left.type)
    if (ctx.job && left.type !== 'string' && ['=', '+=', '-=', '*='].includes(op)) {
      const saved = ctx.build.id('value')
      return `{${read}int ${saved}=${right};if(!t->error)${left.code} ${op} ${saved};}`
    }
    if (ctx.job && left.type === 'string' && ['=', '+='].includes(op))
      return `${read}async_copy(t,${left.code},${op === '=' ? right : `concat(${left.code},${right})`});`
    if (left.type === 'string' && ['=', '+='].includes(op))
      return `${read}copy(${left.code}, ${op === '=' ? right : `concat(${left.code}, ${right})`}, TEXT_CAP);`
    if (op === '=' || (left.type === 'number' && ['+=', '-=', '*='].includes(op)))
      return `${read}${left.code} ${op} ${right};`
    source.fail(n, 'Unsupported assignment for this type.')
  }
  if (n.type === 'CallExpression') {
    if (named(n.callee, 'requestAnimationFrame')) return scheduleFrame(ctx, n) + ';'
    if (
      n.callee.type === 'Identifier' &&
      ['clearInterval', 'clearTimeout', 'cancelAnimationFrame'].includes(n.callee.name)
    ) {
      const handle = n.arguments.length === 1 && expr(ctx, n.arguments[0])
      if (n.callee.name === 'cancelAnimationFrame' && (handle?.animation || handle?.type === 'number')) {
        ctx.build.scheduledFrames ??= []
        return 'cancel_frame(' + handle.code + ',0);'
      }
      if (handle?.type !== 'timer' || handle.animation) source.fail(n, 'Pass a timer handle.')
      return `${handle.code}=0;`
    }
    if (n.callee.type === 'MemberExpression' && named(n.callee.object, 'uefi')) return firmwareCall(ctx, n)
    if (n.callee.type === 'MemberExpression') {
      const object = expr(ctx, n.callee.object)
      if (object.type === 'router') return navigate(ctx, n)
      if (object.type === 'abort' && property(n.callee) === 'abort' && !n.arguments.length)
        return object.code + '=1;'
      if (object.type === 'download') {
        const name = property(n.callee),
          args = n.arguments
        if (!args.length && ['cancel', 'verify'].includes(name)) return 'download_' + name + '();'
        if (args.length === 1 && name === 'prepare')
          return 'download_prepare(' + expect(ctx, args[0], expr(ctx, args[0]), 'string') + ');'
        if (name === 'save' && (args.length === 1 || args.length === 2)) {
          const ext =
            args.length === 1 ? 'bin' : args[1].type === 'StringLiteral' && args[1].value.toLowerCase()
          if (
            ![
              'bin',
              'txt',
              'mp4',
              'm4v',
              'mov',
              'vfm',
              'avi',
              'gif',
              'bmp',
              'jpg',
              'png',
              'mp3',
              'wav',
              'ogg',
              'm4a',
              'aac'
            ].includes(ext)
          )
            source.fail(
              args[1],
              'Use a literal data or media extension such as "bin", "mp4" or "png". Never use paths.'
            )
          return (
            'download_save(' +
            expect(ctx, args[0], expr(ctx, args[0]), 'number') +
            ',L"' +
            ext.toUpperCase() +
            '");'
          )
        }
        source.fail(n, 'Use download.prepare(url), verify(), save(volumeIndex, "mp4") or cancel().')
      }
      if (object.type === 'radio') {
        const name = property(n.callee),
          args = n.arguments
        if (name === 'stop' && !args.length) return 'station_stop();'
        if (args.length === 1 && (name === 'play' || name === 'setVolume')) {
          const key = name === 'play' ? 'play' : 'volume'
          return (
            'station_' +
            key +
            '(' +
            expect(ctx, args[0], expr(ctx, args[0]), name === 'play' ? 'string' : 'number') +
            ');'
          )
        }
        source.fail(n, 'Use radio.play(url), radio.stop() or radio.setVolume(0..100).')
      }
      if (object.type === 'network') return networkAction(ctx, n, property(n.callee))
      if (object.audioBus) {
        ctx.build.features.add('OUTPUTS')
        const method = property(n.callee),
          args = n.arguments
        if (method === 'refresh' && !args.length) return 'refresh_outputs();'
        if (method === 'test' && !args.length) return 'audio_test(0);'
        const fn = new Map([
          ['select', 'select_output'],
          ['setMuted', 'audio_mute'],
          ['setVolume', 'audio_volume'],
          ['test', 'audio_test']
        ]).get(method)
        if (fn && args.length === 1)
          return `${fn}(${expect(ctx, args[0], expr(ctx, args[0]), method === 'setMuted' ? 'boolean' : 'number')});`
        source.fail(
          n,
          'Use audio.select(index), test([channel]), setVolume(0..100), setMuted(boolean) or refresh().'
        )
      }
      if (object.type === 'array' && property(n.callee) !== 'replace')
        return arrayChange(ctx, object, property(n.callee), n.arguments, n)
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
function iterate(ctx, n) {
  const { source, build } = ctx
  build.features.add('LOOPS')
  const nested = { ...ctx, vars: new Map(ctx.vars), nestedLoop: true }
  const mark = build.id('arena')
  let init = '',
    test,
    step = ''
  if (n.type === 'ForOfStatement') {
    const left = n.left
    if (n.await || left.kind !== 'const' || left.declarations.length !== 1)
      source.fail(n, 'Use for (const item of list).')
    const list = expr(ctx, n.right)
    if (list.type !== 'array') source.fail(n.right, 'Expected a list in for...of.')
    const i = build.id('cursor')
    init = `int ${i}=0;`
    test = `${i}<${list.length}`
    if (ctx.track && list.storage) {
      const length = expr(ctx, {
        type: 'MemberExpression',
        object: n.right,
        computed: false,
        property: { type: 'Identifier', name: 'length' },
        loc: n.right.loc
      })
      test = `${i}<${length.code}`
    }
    step = `,++${i}`
    bind(nested, left.declarations[0].id, arrayItem(list, i, true))
  } else {
    if (n.type === 'ForStatement') {
      if (n.init?.kind !== 'let' || n.init.declarations.length !== 1 || !n.test || !n.update)
        source.fail(n, 'Use for (let i=0; i<count; i++).')
      init = statement(nested, n.init)
      const id = n.init.declarations[0].id
      const value = nested.vars.get(id.name),
        update = n.update
      if (
        value.type !== 'number' ||
        !named(update.argument || update.left, id.name) ||
        !['++', '--', '+=', '-='].includes(update.operator)
      )
        source.fail(update, 'Increment or decrement the integer loop variable.')
      const rhs = update.right ? expect(nested, update.right, expr(nested, update.right), 'number') : ''
      step = `,${value.code}${update.operator}${rhs}`
    }
    test = truth(nested, n.test)
  }
  const body = statement(nested, n.body)
  return `{${init}int ${mark}=next_string;
    for(;!fault&&(${test})&&loop_step();next_string=${mark}${step}){${body}}
    next_string=${mark};}`
}
export function statement(ctx, n) {
  switch (n.type) {
    case 'BlockStatement': {
      if (n.directives.length) ctx.source.fail(n, 'Directives are unsupported.')
      const nested = { ...ctx, vars: new Map(ctx.vars), methods: new Map(ctx.methods) }
      for (const child of n.body)
        if (child.type === 'FunctionDeclaration') {
          checkName(ctx, child.id)
          if (child.async || child.generator || child.params.some((p) => p.type !== 'Identifier'))
            ctx.source.fail(child, 'Use simple synchronous local functions.')
          nested.methods.set(child.id.name, { node: child, ctx: nested, used: false })
        }
      return '{\n' + n.body.map((s) => statement(nested, s)).join('\n') + '\n}'
    }
    case 'FunctionDeclaration':
      if (ctx.methods.get(n.id.name)?.node === n) return ''
      break
    case 'IfStatement': {
      const yes = statement(ctx, n.consequent)
      const no = n.alternate ? ' else { ' + statement(ctx, n.alternate) + ' }' : ''
      return `if (${truth(ctx, n.test)}) { ${yes} }${no}`
    }
    case 'WhileStatement':
    case 'ForStatement':
    case 'ForOfStatement':
      return iterate(ctx, n)
    case 'ContinueStatement':
    case 'BreakStatement':
      if (ctx.nestedLoop && !n.label) return n.type === 'BreakStatement' ? 'break;' : 'continue;'
      break
    case 'ReturnStatement':
      if (ctx.guardResult) return ctx.guardResult(ctx, n.argument)
      if (!n.argument && ctx.exit) return `goto ${ctx.exit};`
      break
    case 'ExpressionStatement':
      return effect(ctx, n.expression)
    case 'VariableDeclaration':
      if (n.kind !== 'var' && n.declarations.every((d) => d.init))
        return n.declarations
          .map((d) => local(ctx, d.id, localExpression(ctx, d.init), n.kind === 'let'))
          .join('\n')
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
    n.generator ||
    n.params.length > args.length
  )
    ctx.source.fail(n, 'Use a function with up to ' + args.length + ' parameter(s).')
  if (n.async) return startAsync(ctx, n, args)
  const scope = { ...ctx, vars: new Map(ctx.vars) }
  for (const [i, p] of n.params.entries()) bind(scope, p, args[i])
  return block(scope, n.body)
}
export function handler(ctx, n) {
  const event = ctx.vars.get('$event')
  if (n.type === 'Identifier')
    return call(ctx, n, n.name, event && ctx.methods.get(n.name)?.node.params.length === 1 ? [event] : [])
  if (n.type === 'ArrowFunctionExpression' && n.async) return startAsync(ctx, n, event ? [event] : [])
  if (n.type === 'ArrowFunctionExpression' && !n.async && n.params.length < 2) {
    const scope = { ...ctx, vars: new Map(ctx.vars) }
    if (n.params.length) {
      if (!event) ctx.source.fail(n, 'No event argument is available here.')
      bind(scope, n.params[0], event)
    }
    return block(scope, n.body)
  }
  if (n.type === 'SequenceExpression') return n.expressions.map((e) => effect(ctx, e)).join(' ')
  if (n.type === 'BlockStatement') return block(ctx, n)
  return effect(ctx, n)
}
