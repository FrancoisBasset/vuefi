// Read only class-bearing syntax. In particular a caption "hidden" or an
// HTTP response must never pull in utilities. Every name keeps its location.
function words(text) {
  return text.trim().split(/\s+/).filter(Boolean)
}

const field = (p) => (p.computed ? p.key?.value : (p.key?.name ?? p.key?.value))
function bindings(source) {
  const values = new Map()
  function remember(left, value) {
    // Keep the field path. Assigning a caption next to a class on the
    // same record must not cause that caption to become a candidate.
    const path = []
    while (left?.type === 'MemberExpression') {
      const field = left.computed ? left.property.value : left.property.name
      if (typeof field === 'string') path.unshift(field)
      left = left.object
    }
    if (left?.type !== 'Identifier' || !value) return
    const key = left.name
    if (!values.has(key)) values.set(key, { ref: false, writes: [] })
    const binding = values.get(key)
    if (value.type === 'CallExpression' && ['ref', 'computed'].includes(value.callee.name)) binding.ref = true
    binding.writes.push({ path, value })
  }
  function visit(n) {
    if (!n || typeof n !== 'object') return
    if (n.type === 'VariableDeclarator') remember(n.id, n.init)
    if (
      n.type === 'CallExpression' &&
      n.callee.type === 'MemberExpression' &&
      ['push', 'unshift', 'splice'].includes(n.callee.property.name)
    ) {
      const rows = n.callee.property.name === 'splice' ? n.arguments.slice(2) : n.arguments
      for (const row of rows) remember(n.callee.object, row)
    }
    if (n.type === 'AssignmentExpression') remember(n.left, n.right)
    for (const [k, v] of Object.entries(n)) if (k !== 'loc' && (Array.isArray(v) || v?.type)) visit(v)
  }
  visit(source.program)
  // Handlers in the template can update a class ref just like a method.
  function handlers(el) {
    for (const p of el.props)
      if (p.type === 7 && p.name === 'on' && /=|\.(push|unshift|splice)\s*\(/.test(p.exp?.content))
        visit(
          p.exp.content.includes(';') ? source.js(p.exp.content, p.exp.loc.start).program : source.expr(p.exp)
        )
    for (const child of el.children) if (child.type === 1) handlers(child)
  }
  handlers(source.template)
  // Only a ref unwraps .value. Records and v-for items may have a field
  // actually called "value", including in props and lists of options.
  for (const { ref, writes } of values.values())
    if (ref) for (const entry of writes) if (entry.path[0] === 'value') entry.path.shift()
  return values
}

function themeReferences(raw, variables) {
  for (const match of raw.matchAll(/var\(\s*(--[\w-]+)/g)) variables.add(match[1])
}
function scan(source, shared, variables, graph) {
  const here = graph.components.get(source.filename)
  const { reserved } = here
  const children = new Map()
  const classHelpers = new Set()
  for (const n of source.program.body)
    if (n.type === 'ImportDeclaration' && /(?:^|\/)(?:clsx|classnames)(?:@|\/|$)/.test(n.source.value))
      for (const s of n.specifiers) classHelpers.add(s.local.name)
  for (const n of source.program.body) {
    if (n.type !== 'ImportDeclaration' || !n.source.value.endsWith('.vue')) continue
    const target = graph.components.get(source.resolve(n.source.value, n, '.vue', true))
    if (target && n.specifiers[0]) children.set(n.specifiers[0].local.name, target)
  }
  // Bare project classes like .container, .grid or .hidden predate
  // Tailwind. Explicit declarations reserve their meaning in this SFC.
  for (const { css } of source.sheets)
    css.walkRules((r) => {
      for (const m of r.selector.matchAll(/\.([a-zA-Z_][\w-]*)/g)) reserved.add(m[1])
    })
  function add(text, at, target = here) {
    for (const name of words(text))
      if (!target.reserved.has(name) && !target.names.has(name))
        target.names.set(name, (m) => source.fail(at, m))
  }
  let vars
  let scope = new Map()
  const pending = new Set()
  const seen = new WeakMap()
  function dynamic(n) {
    if (!shared.size)
      source.fail(
        n,
        'Tailwind needs complete class names. Use a conditional with two literal classes or list the possible names in @source inline("…").'
      )
  }
  // Follow only values actually feeding :class. A row.label or an URL
  // elsewhere in a record should never be interpreted as a utility.
  function read(n, path = [], target = here) {
    if (!n || pending.has(n)) return
    const signature = JSON.stringify([target.id, ...path])
    if (seen.get(n)?.has(signature)) return
    if (!seen.has(n)) seen.set(n, new Set())
    seen.get(n).add(signature)
    if (pending.size > 96 || seen.get(n).size > 256)
      source.fail(n, 'Reduce the nesting of the class binding.')
    pending.add(n)
    const next = (value) => read(value, path, target)
    if (n.type === 'Identifier') {
      vars ??= bindings(source)
      const values = vars.get(n.name)
      if (scope.has(n.name)) next(scope.get(n.name))
      else if (!values && !path.includes('class')) dynamic(n)
      for (const field of values?.writes || []) {
        if (scope.has(n.name) && !field.path.length) continue
        if (field.path.every((part, i) => path[i] === part))
          read(field.value, path.slice(field.path.length), target)
      }
    } else if (n.type === 'MemberExpression') {
      const key = n.computed ? n.property.value : n.property.name
      const unwrap =
        key === 'value' &&
        n.object.type === 'Identifier' &&
        !scope.has(n.object.name) &&
        (vars ??= bindings(source)).get(n.object.name)?.ref
      if (typeof key !== 'string' || unwrap) next(n.object)
      else read(n.object, [key, ...path], target)
    } else if (n.type === 'CallExpression' && classHelpers.has(n.callee.name)) {
      for (const arg of n.arguments) next(arg)
    } else if (n.type === 'CallExpression' && n.callee.name === 'defineProps' && path.length) {
      graph.requests.push({ here, path, target })
    } else if (n.type === 'CallExpression' && ['ref', 'reactive', 'computed'].includes(n.callee.name))
      next(n.arguments[0])
    else if (n.type === 'ArrowFunctionExpression') next(n.body)
    else if (n.type === 'BlockStatement') {
      for (const statement of n.body) if (statement.type === 'ReturnStatement') next(statement.argument)
    } else if (n.type === 'ConditionalExpression') {
      next(n.consequent)
      next(n.alternate)
    } else if (n.type === 'LogicalExpression' && n.operator === '&&') next(n.right)
    else if (n.type === 'ArrayExpression') for (const el of n.elements) next(el)
    else if (n.type === 'ObjectExpression') {
      for (const p of n.properties) {
        const name = field(p)
        if (path.length) {
          if (name === path[0]) read(p.value, path.slice(1), target)
        } else if (typeof name === 'string') add(name, p, target)
      }
    } else if (!path.length) {
      if (n.type === 'StringLiteral') add(n.value, n, target)
      else if (n.type === 'TemplateLiteral' && !n.expressions.length) add(n.quasis[0].value.cooked, n, target)
      else if (n.type !== 'NullLiteral' && n.type !== 'BooleanLiteral') dynamic(n)
    }
    pending.delete(n)
  }
  function visit(el) {
    const loop = el.props.find((p) => p.type === 7 && p.name === 'for')?.forParseResult
    const previous = scope
    if (loop?.value && loop.source) {
      scope = new Map(scope)
      scope.set(loop.value.content, source.expr(loop.source))
    }
    const child = children.get(el.tag)
    if (child) {
      // A prop may be a caption or a class. Defer visiting its value until
      // the receiving component actually uses that field as a class.
      const aliases = new Map(scope)
      child.inputs.push(([name, ...rest], target) => {
        const outer = scope
        scope = aliases
        for (const p of el.props) {
          if (p.type === 6 && p.name === name && p.value && !rest.length) add(p.value.content, p, target)
          if (p.type === 7 && p.name === 'bind' && p.exp) {
            if (p.arg?.content === name) read(source.expr(p.exp), rest, target)
            if (!p.arg) read(source.expr(p.exp), [name, ...rest], target)
          }
        }
        scope = outer
      })
    }
    for (const p of el.props) {
      if (
        p.type === 6 &&
        p.value &&
        (p.name === 'class' ||
          (['RouterLink', 'router-link'].includes(el.tag) &&
            ['active-class', 'exact-active-class'].includes(p.name)))
      )
        add(p.value.content, p)
      if (p.type === 6 && p.name === 'style' && p.value) themeReferences(p.value.content, variables)
      if (p.type === 7 && p.name === 'bind' && p.exp) {
        if (p.arg?.content === 'class') read(source.expr(p.exp))
        if (p.arg?.content === 'style') themeReferences(p.exp.content, variables)
        if (!p.arg) read(source.expr(p.exp), ['class'])
      }
    }
    for (const c of el.children) if (c.type === 1) visit(c)
    scope = previous
  }
  visit(source.template)
  for (const { el } of source.maps.values()) visit(el)
  source.candidates = here.names
}

// Unrecognized plain names are legal CSS/JS hooks. Never silently accept a
// misspelled Tailwind variant, arbitrary value or recognizable utility family.
export function expectedUtility(name) {
  return /[:\[!]|^-?(?:bg|text|font|leading|tracking|p[xytrblse]?|m[xytrblse]?|inset|gap|space-[xy]|(?:min-|max-)?[wh]|size|border|rounded|ring|outline|shadow|opacity|flex|grid|col|row|items|justify|self|place|overflow|z|aspect|translate|scale|rotate|skew|transition|duration|ease|delay|animate|blur|backdrop|from|via|to)-/.test(
    name
  )
}

export function collectUtilities(sources) {
  const shared = new Map(),
    apply = new Map(),
    extensions = [],
    locations = [],
    variables = new Set()
  for (const source of sources.values())
    for (const sheet of source.sheets) {
      const { css, at, fail } = sheet
      css.walkDecls((d) => themeReferences(d.value, variables))
      for (const node of [...css.nodes]) {
        if (node.type !== 'atrule') continue
        const error = (m) => fail(at(node.source.start), m)
        if (node.name === 'import' && /^(?:'tailwindcss'|"tailwindcss")$/.test(node.params)) node.remove()
        if (['theme', 'utility', 'custom-variant'].includes(node.name)) {
          extensions.push(node.toString() + (node.nodes ? '' : ';'))
          locations.push({ node, error })
          node.remove()
        }
        if (node.name === 'source') {
          const match = /^inline\((["'])([^"'{}]+)\1\)$/.exec(node.params)
          if (!match)
            error(
              'Use @source inline("class-a class-b") with complete class names. VueFI does not scan external directories.'
            )
          for (const name of words(match[2])) shared.set(name, error)
          node.remove()
        }
      }
      css.walkAtRules('apply', (node) => {
        const error = (m) => fail(at(node.source.start), m)
        if (node.parent.type !== 'rule' || !node.params || node.nodes)
          error('Use @apply inside a CSS selector with a list of utilities.')
        const id = '#vuefi-apply-' + apply.size
        apply.set(id, { node, error, source })
        locations.push({ node, error })
        extensions.push(id + ' { ' + node.toString() + '; }')
      })
    }
  const graph = { components: new Map(), requests: [] }
  for (const source of sources.values())
    graph.components.set(source.filename, {
      id: graph.components.size,
      reserved: new Set(),
      names: new Map(shared),
      inputs: []
    })
  for (const source of sources.values()) scan(source, shared, variables, graph)
  const resolved = new Set()
  for (const { here, path, target } of graph.requests) {
    const key = JSON.stringify([here.id, target.id, ...path])
    if (resolved.has(key)) continue
    if (resolved.size >= 4096) throw new Error('Reduce the number of forwarded class bindings.')
    resolved.add(key)
    for (const input of here.inputs) input(path, target)
  }
  const names = new Map()
  for (const source of sources.values()) {
    for (const [name, fail] of source.candidates) {
      if (name.length > 512 || (names.size >= 4096 && !names.has(name)))
        fail('Use up to 4096 distinct Tailwind candidates of at most 512 characters.')
      if (!names.has(name)) names.set(name, fail)
    }
  }
  if (!names.size && !extensions.length && !variables.size) return null
  return {
    request: { candidates: [...names.keys(), ...variables].sort(), extensions: extensions.join('\n') },
    apply,
    names,
    error(message) {
      const detail = 'Tailwind CSS · ' + message
      const found = locations.find(({ node }) => words(node.params).some((token) => message.includes(token)))
      if (found || locations.length) (found ?? locations[0]).error(detail)
      if (names.size) names.values().next().value(detail)
      throw new Error(detail)
    }
  }
}
