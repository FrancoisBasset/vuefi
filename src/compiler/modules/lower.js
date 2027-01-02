import { threeBinding } from './three/binding.js'
import { calendar } from './libraries.js'
import { expr } from '../expressions.js'
import {
  num,
  str,
  bool,
  record,
  tuple,
  constant,
  missing,
  keyName,
  condition,
  primitive,
  numeric,
  ctype,
  int,
  text,
  binary,
  math
} from './values.js'
import { methods, propertyOf, constructCollection } from './collections.js'
import { adapt, adaptMember, adaptWrite } from './adapters.js'
import { lowerBlock, assign, bindPattern } from './statements.js'

const unwrap = new Set([
  'TSAsExpression',
  'TSTypeAssertion',
  'TSNonNullExpression',
  'TSSatisfiesExpression',
  'TSInstantiationExpression',
  'ParenthesizedExpression'
])
const callable = new Set([
  'FunctionDeclaration',
  'FunctionExpression',
  'ArrowFunctionExpression',
  'ObjectMethod',
  'ClassMethod'
])
const globals = new Set([
  'Date',
  'Math',
  'Array',
  'Number',
  'String',
  'Boolean',
  'Object',
  'Map',
  'Set',
  'ArrayBuffer',
  'Uint8Array',
  'Uint8ClampedArray',
  'Int8Array',
  'Uint16Array',
  'Int16Array',
  'Uint32Array',
  'Int32Array',
  'Float32Array',
  'Float64Array',
  'JSON'
])
export function rooted(ctx, n) {
  if (
    n?.type === 'NewExpression' &&
    n.callee.type === 'Identifier' &&
    globals.has(n.callee.name) &&
    !ctx.vars.has(n.callee.name)
  )
    return true
  while (n) {
    if (n.type === 'MemberExpression') n = n.object
    else if (n.type === 'CallExpression' || n.type === 'NewExpression') n = n.callee
    else break
  }
  const v = ctx.vars.get(n?.name)
  return n?.type === 'Identifier' && (v?.type === 'module' || v?.moduleHandle)
}
function typeName(v) {
  if (v.type === 'global') return ['Math', 'JSON'].includes(v.name) ? 'object' : 'function'
  return primitive(v) || v.type === 'undefined'
    ? v.type
    : ['function', 'class'].includes(v.type)
      ? 'function'
      : 'object'
}
export function scopeFor(unit = null) {
  return { unit, locals: new Map() }
}
export function nested(scope) {
  return { ...scope, locals: new Map(scope.locals) }
}

// Specialise a reachable function with the types of its arguments. The
// emitted fragment is C. Branches proven unreachable (e.g. typeof) vanish.
export class Lowerer {
  constructor(ctx, origin) {
    this.ctx = ctx
    this.build = ctx.build
    this.origin = origin
    this.build.features.add('MODULES')
    this.build.features.add('VECTOR')
    this.graph = this.build.modules
    this.lines = []
    this.labels = []
    this.active = new Set()
    this.visiting = new Set()
    this.depth = 0
    this.work = 0
  }
  id() {
    return this.build.id('mod')
  }
  emit(code) {
    if ((this.work += code.length) > 512 * 1024)
      throw new Error('Module expansion exceeds 512 KiB. Split this call.')
    this.lines.push(code)
  }
  error(scope, n, msg) {
    const unit = scope.unit
    if (!unit) this.ctx.source.fail(n?.loc ? n : this.origin, msg)
    const p = n.loc?.start
    throw new Error(
      unit.label +
        (p ? ':' + p.line + ':' + (p.column + 1) : '') +
        '  ' +
        msg +
        '\n  Import chain: ' +
        unit.chain.join(' → ')
    )
  }
  local(v, mutable = false) {
    if (!primitive(v) || (!mutable && v.known)) return v
    const code = this.id()
    this.emit(ctype(v) + ' ' + code + '=' + v.code + ';')
    return { type: v.type, code, mutable }
  }
  capture(v, seen = new Map()) {
    // Handles stored in a Vue const can outlive a call frame. Give captures
    // fixed component storage. No temporary text pointer may escape.
    if (v.known || v.stable) return v
    if (seen.has(v)) return seen.get(v)
    let out = { ...v, stable: true }
    seen.set(v, out)
    if (primitive(v)) {
      const name = this.id()
      if (v.type === 'string') {
        this.build.globals.push('static u16 ' + name + '[TEXT_CAP];')
        this.emit('copy(' + name + ',' + v.code + ',TEXT_CAP);')
        out.ownedText = true
      } else {
        this.build.globals.push('static ' + ctype(v) + ' ' + name + ';')
        this.emit(name + '=' + v.code + ';')
      }
      out.code = name
    } else if (v.type === 'calendar' || v.type === 'chroma') {
      const name = this.id()
      this.build.globals.push('static ' + (v.type === 'calendar' ? 'ModDate' : 'int') + ' ' + name + ';')
      this.emit(name + '=' + v.code + ';')
      out.code = name
    } else if (v.type === 'function') {
      out.scope = { ...v.scope, locals: new Map() }
      for (const [name, value] of v.scope.locals) out.scope.locals.set(name, this.capture(value, seen))
    } else if (v.fields) {
      out.fields = new Map()
      for (const [name, value] of v.fields) out.fields.set(name, this.capture(value, seen))
    } else if (v.items) out.items = v.items.map((x) => this.capture(x, seen))
    return out
  }
  fragment(start, value) {
    const body = this.lines.splice(start).join('')
    if (!body) return value
    if (!primitive(value)) throw new Error('Use scalar values in dynamic module branches.')
    return { type: value.type, code: '({' + body + value.code + ';})' }
  }
  bound(binding) {
    if (binding.type !== 'binding') return threeBinding(binding)
    const { unit, node } = binding
    if (this.visiting.has(node)) this.error({ unit }, node, 'Cyclic module initializer.')
    this.visiting.add(node)
    const value = this.read(scopeFor(unit), node)
    this.visiting.delete(node)
    return value
  }
  identifier(scope, n) {
    const name = n.name
    if (scope.locals.has(name)) return scope.locals.get(name)
    if (scope.unit) {
      const imported = this.graph.local(scope.unit, name)
      if (imported) return this.bound(imported)
    } else {
      const v = this.ctx.vars.get(name)
      if (v?.type === 'module') return this.bound(this.graph.lookup(v.unit, v.key))
      if (v?.moduleHandle) return v
      if (v || this.ctx.imports?.has(name)) return this.vue(n)
      if (this.ctx.methods.has(name)) return { type: 'handler', node: n }
    }
    if (name === 'undefined') return missing
    if (globals.has(name)) return { type: 'global', name }
    const reason = [
      'document',
      'window',
      'navigator',
      'HTMLElement',
      'WebGLRenderingContext',
      'location'
    ].includes(name)
      ? 'requires the browser DOM'
      : ['process', 'Buffer', 'global', '__dirname', 'require'].includes(name)
        ? 'requires Node.js or a dynamic loader'
        : ['eval', 'Function'].includes(name)
          ? 'would execute dynamic code'
          : 'is outside the native module subset'
    this.error(scope, n, 'Unsupported API "' + name + '" ' + reason + '. Import a pure entry point.')
  }
  vue(n) {
    const v = expr(this.ctx, n)
    if (v.type === 'coordinate') return num(v.code)
    if (v.type === 'number') return { ...v, code: '((double)(' + v.code + '))' }
    return v
  }
  read(scope, n) {
    if (!n) return missing
    if (++this.depth > 140 || ++this.graph.steps > 100000)
      this.error(scope, n, 'Module is too complex or recursive.')
    try {
      const v = this.lower(scope, n)
      if (v.code?.length > 65536) this.error(scope, n, 'Module expression is too large.')
      return v
    } finally {
      this.depth--
    }
  }
  lower(s, n) {
    if (unwrap.has(n.type)) return this.read(s, n.expression)
    if (callable.has(n.type)) return { type: 'function', node: n, scope: s }
    switch (n.type) {
      case 'Identifier':
        return this.identifier(s, n)
      case 'ClassDeclaration':
      case 'ClassExpression':
        return { type: 'class', node: n, scope: s }
      case 'ThisExpression':
        if (s.self) return s.self
        break
      case 'Super':
        if (s.base) return s.base
        break
      case 'NullLiteral':
        return constant(null)
      case 'NumericLiteral':
      case 'StringLiteral':
      case 'BooleanLiteral':
        return constant(n.value)
      case 'TemplateLiteral': {
        let result = constant(n.quasis[0].value.cooked)
        for (let i = 0; i < n.expressions.length; i++)
          result = binary(
            binary(result, '+', this.read(s, n.expressions[i])),
            '+',
            constant(n.quasis[i + 1].value.cooked)
          )
        return result
      }
      case 'ArrayExpression':
        return tuple(this.arguments(s, n.elements))
      case 'ObjectExpression': {
        const fields = new Map()
        for (const p of n.properties) {
          if (p.type === 'SpreadElement') {
            const value = this.read(s, p.argument)
            if (!value.fields) this.error(s, p, 'Spread a fixed record.')
            for (const [key, v] of value.fields) fields.set(key, v)
            continue
          }
          const key = p.computed ? this.read(s, p.key).value : keyName(p.key)
          if (!['number', 'string'].includes(typeof key) || ['get', 'set'].includes(p.kind))
            this.error(s, p, 'Use a literal field, without a getter or setter.')
          fields.set(String(key), this.read(s, p.value ?? p))
        }
        return record(fields)
      }
      case 'NewExpression':
      case 'CallExpression': {
        if (!s.unit && n.callee.object?.name === 'performance' && n.callee.property?.name === 'now')
          return this.vue(n)
        if (
          !s.unit &&
          !rooted(this.ctx, n) &&
          !s.locals.size &&
          n.callee.type === 'Identifier' &&
          !globals.has(n.callee.name) &&
          this.ctx.methods.has(n.callee.name)
        )
          return this.vue(n)
        if (n.callee.type === 'Super') {
          if (!s.base || !s.self) this.error(s, n, 'Use super in a derived constructor.')
          return this.construct(s.base, this.arguments(s, n.arguments), s.self)
        }
        const target = this.read(s, n.callee)
        const args = this.arguments(s, n.arguments)
        return this.call(target, args, n, n.type === 'NewExpression')
      }
      case 'MemberExpression': {
        // Let VueFI unwrap refs and interpret nested route / firmware bindings
        // using exactly the same rules as outside module calls.
        if (!s.unit && !rooted(this.ctx, n)) {
          let base = n.object
          while (base.type === 'MemberExpression') base = base.object
          if (
            base.type === 'Identifier' &&
            !s.locals.has(base.name) &&
            (this.ctx.vars.has(base.name) || base.name === 'uefi')
          )
            return this.vue(n)
        }
        const owner = this.read(s, n.object)
        const member = n.computed ? this.read(s, n.property) : constant(n.property.name)
        return this.member(owner, member, n)
      }
      case 'UnaryExpression': {
        const a = this.read(s, n.argument)
        if (n.operator === 'typeof') return constant(typeName(a))
        if (n.operator === '!') return a.known ? constant(!a.value) : bool('(!' + condition(a) + ')')
        if (n.operator === '~') return num('(~mod_i32(' + numeric(a) + '))')
        if (n.operator === '-' || n.operator === '+') {
          if (a.known && typeof a.value === 'number') return constant(n.operator === '-' ? -a.value : a.value)
          return num('(' + n.operator + '(' + numeric(a) + '))')
        }
        break
      }
      case 'BinaryExpression':
        return binary(this.read(s, n.left), n.operator, this.read(s, n.right))
      case 'LogicalExpression': {
        const a = this.read(s, n.left)
        if (n.operator === '??') return ['undefined', 'null'].includes(a.type) ? this.read(s, n.right) : a
        const and = n.operator === '&&'
        if (a.known) return !!a.value === and ? this.read(s, n.right) : a
        const at = this.lines.length
        const b = this.fragment(at, this.read(s, n.right))
        if (and && ['boolean', 'number'].includes(a.type) && b.type === 'string')
          return str('(' + condition(a) + '?' + b.code + ':L"")')
        if (a.type === b.type && primitive(a))
          return {
            type: a.type,
            code: '(' + condition(a) + '?' + (and ? b.code : a.code) + ':' + (and ? a.code : b.code) + ')'
          }
        this.error(s, n, 'Use the same scalar type on both sides of a logical expression.')
      }
      case 'ConditionalExpression': {
        const test = this.read(s, n.test)
        if (test.known) return this.read(s, test.value ? n.consequent : n.alternate)
        const start = this.lines.length
        const a = this.fragment(start, this.read(s, n.consequent))
        const b = this.fragment(start, this.read(s, n.alternate))
        if (!primitive(a) || a.type !== b.type)
          this.error(s, n, 'Conditional module values must have the same scalar type.')
        return { type: a.type, code: '(' + condition(test) + '?' + a.code + ':' + b.code + ')' }
      }
      case 'UpdateExpression':
      case 'AssignmentExpression':
        return assign(this, s, n)
      case 'SequenceExpression': {
        let last
        for (const x of n.expressions) last = this.read(s, x)
        return last
      }
    }
    this.error(s, n, 'Unsupported module syntax (' + n.type + ').')
  }
  arguments(s, list) {
    const out = []
    for (const n of list) {
      if (n?.type === 'SpreadElement') {
        const v = this.read(s, n.argument)
        if (!v.items) this.error(s, n, 'Spread a fixed array.')
        out.push(...v.items)
      } else out.push(this.read(s, n))
      if (out.length > 512) this.error(s, n, 'Use at most 512 module arguments or array elements.')
    }
    return out
  }
  member(obj, key, n) {
    const name = key.known ? String(key.value) : null
    if (obj.type === 'namespace' && name) return this.bound(this.graph.lookup(obj.unit, name))
    if (obj.fields && obj.fields.has(name)) {
      const value = obj.fields.get(name)
      return value.type === 'function' ? { ...value, self: obj } : value
    }
    if (obj.type === 'global' && obj.name === 'Math' && ['PI', 'E', 'SQRT2', 'SQRT1_2', 'LN2'].includes(name))
      return constant(Math[name])
    const value = adaptMember(this, obj, name, n) ?? propertyOf(this, obj, key)
    if (value) return value
    if (name === null) throw new Error('Use a static key or a numeric index in this module.')
    return { type: 'method', obj, name }
  }
  write(obj, key, value, op) {
    if (obj.type === 'object' && key !== null && !obj.fields.has(key) && op === '=' && !obj.stable) {
      const v = this.local(value, true)
      obj.fields.set(key, v)
      return v
    }
    return adaptWrite(this, obj, key, value, op)
  }
  call(fn, args, n, construct = false) {
    if (fn.type === 'native' || fn.type === 'method') {
      const adapted = adapt(this, fn, args, n, construct)
      if (adapted) return adapted
    }
    if (fn.type === 'method') {
      if (fn.obj.type === 'global' && fn.obj.name === 'Math') return math(fn.name, args)
      const value = methods(this, fn.obj, fn.name, args, n)
      if (value) return value
      throw new Error('Unsupported module method "' + fn.name + '".')
    }
    if (fn.type === 'global') {
      if (fn.name === 'Date' && construct) return calendar(this, args)
      const value = constructCollection(this, fn.name, args)
      if (value) return value
      if (args.length === 1) {
        if (fn.name === 'String') return str(text(args[0]))
        if (fn.name === 'Number')
          return num(args[0].type === 'string' ? 'read_integer(' + args[0].code + ')' : numeric(args[0]))
        if (fn.name === 'Boolean') return bool(condition(args[0]))
      }
    }
    if (construct && fn.type === 'class') return this.construct(fn, args)
    if (fn.type !== 'function' || construct)
      throw new Error('Expected a statically callable function in the imported module.')
    const { node, scope } = fn
    if (node.async || node.generator) this.error(scope, node, 'Use synchronous module functions.')
    if (this.active.has(node) || this.active.size >= 36)
      this.error(scope, node, 'Recursive or excessively nested function in a module.')
    this.active.add(node)
    const s = {
      ...nested(scope),
      self: fn.self ?? scope.self,
      base: fn.base,
      conditional: false,
      loop: false,
      fn: {}
    }
    s.locals.set('arguments', tuple(args))
    for (const [i, p] of node.params.entries())
      bindPattern(this, s, p, p.type === 'RestElement' ? tuple(args.slice(i)) : (args[i] ?? missing), true)
    const start = this.lines.length
    let result =
      node.body.type === 'BlockStatement' ? lowerBlock(this, s, node.body.body) : this.read(s, node.body)
    if (s.fn.result) {
      const r = s.fn.result
      if (!result || result.type !== r.type)
        this.error(s, node, 'All reachable paths must return the same scalar type.')
      this.lines.splice(start, 0, ctype(r) + ' ' + r.code + ';')
      this.emit(r.code + '=' + result.code + ';' + s.fn.exit + ':;')
      result = r
    }
    this.active.delete(node)
    return result ?? missing
  }
  construct(fn, args, self = record()) {
    const { scope, node } = fn
    if (this.active.has(node)) this.error(scope, node, 'Recursive constructor.')
    this.active.add(node)
    const base = node.superClass ? this.read(scope, node.superClass) : null
    if (base && base.type !== 'class') this.error(scope, node, 'Extend a local module class.')
    let init
    for (const p of node.body.body) {
      if (p.static || p.computed || !p.key?.name || ['get', 'set'].includes(p.kind))
        this.error(scope, p, 'Use simple instance fields and methods.')
      if (p.kind === 'constructor') init = { type: 'function', node: p, scope, self, base }
    }
    if (base && !init) this.construct(base, args, self)
    for (const p of node.body.body) {
      if (p.kind === 'constructor') continue
      const v = this.read({ ...scope, self }, p.value ?? p)
      self.fields.set(p.key.name, this.local(v, true))
    }
    if (init) this.call(init, args, node)
    this.active.delete(node)
    return self
  }
}
