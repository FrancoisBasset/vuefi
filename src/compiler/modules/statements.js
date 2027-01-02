import { writeTyped } from './collections.js'
import { nested } from './lower.js'
import { constant, keyName, condition, binary, primitive, missing } from './values.js'

export function bindPattern(m, s, id, value, mutable = false) {
  switch (id.type) {
    case 'Identifier': {
      s.locals.set(id.name, m.local(value, mutable))
      return
    }
    case 'RestElement':
      return bindPattern(m, s, id.argument, value, mutable)
    case 'AssignmentPattern':
      return bindPattern(m, s, id.left, value.type === 'undefined' ? m.read(s, id.right) : value, mutable)
    case 'ArrayPattern':
      for (const [i, p] of id.elements.entries())
        if (p) bindPattern(m, s, p, m.member(value, constant(i), p), mutable)
      return
    case 'ObjectPattern':
      for (const p of id.properties) {
        if (p.type !== 'ObjectProperty' || p.computed)
          m.error(s, p, 'Use literal fields in a module destructuring pattern.')
        bindPattern(m, s, p.value, m.member(value, constant(keyName(p.key)), p), mutable)
      }
      return
  }
  m.error(s, id, 'Unsupported module parameter pattern.')
}
export function assign(m, s, n) {
  const update = n.type === 'UpdateExpression'
  const lhs = update ? n.argument : n.left
  const op = update ? n.operator[0] + '=' : n.operator
  let target, owner, key
  if (lhs.type === 'MemberExpression') {
    owner = m.read(s, lhs.object)
    key = lhs.computed ? m.read(s, lhs.property) : constant(lhs.property.name)
  } else if (lhs.type === 'Identifier') target = s.locals.get(lhs.name)
  const value = update ? constant(1) : m.read(s, n.right)
  if (owner) {
    if (owner.type === 'typed')
      return writeTyped(
        m,
        owner,
        key,
        op === '=' ? value : binary(m.member(owner, key, lhs), op.slice(0, -1), value)
      )
    const special = m.write(owner, key.known ? String(key.value) : null, value, op)
    if (special) return special
    target = m.member(owner, key, lhs)
  }
  if (target?.type === 'undefined' && op === '=' && lhs.type === 'Identifier') {
    const local = m.local(value, true)
    s.locals.set(lhs.name, local)
    return local
  }
  if (!target?.mutable || !primitive(target))
    m.error(s, n, 'Only mutable module locals, instance fields and native object properties can be assigned.')
  if (value.type === 'undefined' && op === '=' && lhs.type === 'Identifier') {
    s.locals.set(lhs.name, missing)
    return missing
  }
  const right = op === '=' ? value : binary(target, op.slice(0, -1), value)
  if (target.type !== right.type) m.error(s, n, 'A module assignment cannot change its value type.')
  const previous = update && !n.prefix ? m.local({ ...target, known: false }) : null
  if (target.ownedText) m.emit('copy(' + target.code + ',' + right.code + ',TEXT_CAP);')
  else m.emit(target.code + '=' + right.code + ';')
  return previous || target
}

function statement(m, s, n) {
  switch (n.type) {
    case 'BlockStatement':
      return lowerBlock(m, nested(s), n.body)
    case 'VariableDeclaration':
      for (const d of n.declarations) bindPattern(m, s, d.id, m.read(s, d.init), n.kind !== 'const')
      return
    case 'FunctionDeclaration':
    case 'ClassDeclaration':
    case 'EmptyStatement':
      return
    case 'ExpressionStatement': {
      const v = m.read(s, n.expression)
      if (v.code && primitive(v)) m.emit('(void)(' + v.code + ');')
      return
    }
    case 'ReturnStatement': {
      const result = m.read(s, n.argument)
      if (!s.conditional) return result
      if (!primitive(result)) m.error(s, n, 'Use scalar returns in a dynamic branch.')
      if (!s.fn.result) {
        s.fn.result = { type: result.type, code: m.id() }
        s.fn.exit = m.id()
        m.labels.push(s.fn.exit)
      }
      if (s.fn.result.type !== result.type) m.error(s, n, 'Use the same type for module returns.')
      m.emit(s.fn.result.code + '=' + result.code + ';goto ' + s.fn.exit + ';')
      return result
    }
    case 'IfStatement': {
      const test = m.read(s, n.test)
      if (test.known) {
        const branch = test.value ? n.consequent : n.alternate
        if (branch) return statement(m, s, branch)
        return
      }
      m.emit('if(' + condition(test) + '){')
      const yes = statement(m, { ...nested(s), conditional: true }, n.consequent)
      m.emit('}')
      if (n.alternate) {
        m.emit('else{')
        const no = statement(m, { ...nested(s), conditional: true }, n.alternate)
        m.emit('}')
        if (yes && no) return s.fn.result
      }
      return
    }
    case 'ForStatement':
    case 'WhileStatement': {
      m.build.features.add('LOOPS')
      const scope = { ...nested(s), conditional: true, loop: true }
      if (n.init?.type === 'VariableDeclaration') statement(m, scope, n.init)
      else if (n.init) m.read(scope, n.init)
      if (!n.test) m.error(s, n, 'Supply a loop condition.')
      const start = m.lines.length
      const test = m.fragment(start, m.read(scope, n.test))
      if (n.update) m.read(scope, n.update)
      const update = m.lines.splice(start).join('')
      m.emit('for(;(' + condition(test) + ')&&loop_step();' + (update ? '({' + update + '})' : '') + '){')
      statement(m, scope, n.body)
      m.emit('}')
      return
    }
    case 'ForOfStatement': {
      const list = m.read(s, n.right)
      const binding = n.left.declarations?.[0]
      if (!binding || n.await) m.error(s, n, 'Use for (const item of list).')
      if (list.items) {
        for (const item of list.items) {
          const scope = nested(s)
          bindPattern(m, scope, binding.id, item)
          const result = statement(m, scope, n.body)
          if (result) return result
        }
        return
      }
      if (list.type === 'array' || list.type === 'string' || list.type === 'typed') {
        const i = m.id()
        const scope = { ...nested(s), conditional: true, loop: true }
        m.build.features.add('LOOPS')
        m.emit(
          'for(int ' +
            i +
            '=0;' +
            i +
            '<' +
            m.member(list, constant('length'), n).code +
            '&&loop_step();' +
            i +
            '++){'
        )
        bindPattern(m, scope, binding.id, m.member(list, { type: 'number', code: i }, n))
        statement(m, scope, n.body)
        m.emit('}')
        return
      }
      break
    }
    case 'BreakStatement':
    case 'ContinueStatement':
      if (s.loop && !n.label) {
        m.emit(n.type === 'BreakStatement' ? 'break;' : 'continue;')
        return
      }
  }
  m.error(s, n, 'Unsupported module statement (' + n.type + ').')
}
export function lowerBlock(m, s, body) {
  for (const n of body)
    if (n.type === 'FunctionDeclaration' || n.type === 'ClassDeclaration')
      s.locals.set(n.id.name, m.read(s, n))
  for (const n of body) {
    const out = statement(m, s, n)
    if (out) return out
  }
}
