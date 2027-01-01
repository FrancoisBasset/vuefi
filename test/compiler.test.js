import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { compile } from '../src/compiler/index.js'
import { Diagnostic } from '../src/compiler/source.js'
import { build, inspectEFI } from '../src/build.js'
import { scratch, preview, simpleCounter } from './support.js'

const sfc = (script, html, css = '') =>
  `<script setup>\n${script}\n</script>\n<template>\n  ${html}\n</template>\n<style>\n${css}\n</style>`

test('a minimal single-file counter compiles and runs with no imported runtime', async (t) => {
  const dir = await scratch(t, await fs.readFile(simpleCounter, 'utf8'))
  const { body } = compile(dir)
  assert.match(body, /#define MAX_NODES 32\b/)
  for (const name of ['MEDIA', 'AUDIO', 'VIDEO', 'VECTOR', 'COMPOSITE', 'MOTION'])
    assert.ok(body.includes('#define USE_' + name + ' 0'))
  const ui = await preview(dir)
  assert.equal(ui.rgb[0], 0x121212)
  ui.click('Click me!')
  assert.ok(ui.find('You clicked 1 times.'))
  const first = await build(dir)
  assert.equal(first.output, path.join(dir, 'dist/EFI/BOOT/BOOTX64.EFI'))
  assert.ok(inspectEFI(first.data).entry)
  assert.ok(first.data.includes('SIL OPEN FONT LICENSE'))
  assert.ok(first.data.includes('MIT License'))
  assert.deepEqual((await build(dir)).data, first.data, 'reproducible image')
  const pe = first.data.readUInt32LE(60)
  assert.ok(
    first.data.readUInt32LE(pe + 24 + 56) < 768 * 1024,
    'small static image should stay below 768 KiB mapped'
  )
  assert.ok(!first.data.includes(Buffer.from('Invalid video frame', 'utf16le')))
  assert.ok(!first.data.includes(Buffer.from('AC97', 'utf16le')))
  const corrupt = Buffer.from(first.data)
  corrupt.writeUInt32LE(42, pe + 24 + 120)
  assert.throws(() => inspectEFI(corrupt), /imports/)
  await fs.writeFile(path.join(dir, 'App.vue'), '<template><oops /></template>')
  await assert.rejects(() => build(dir), /Unsupported/)
  assert.deepEqual(await fs.readFile(first.output), first.data, 'a broken rebuild preserves the good output')
})

test('v-pre preserves the original interpolation markers as literal text', async (t) => {
  const dir = await scratch(t, '<template><p v-pre>{{ brut }}</p></template>')
  assert.deepEqual((await preview(dir)).texts(), ['{{ brut }}'])
})

test('a broken companion preserves every image from the last successful build', async (t) => {
  const dir = await scratch(t, '<template><p>Home</p></template>')
  const child = path.join(dir, 'apps/Child/App.vue')
  await fs.mkdir(path.dirname(child), { recursive: true })
  await fs.writeFile(child, '<template><p>Child</p></template>')
  const first = await build(dir)
  const childImage = await fs.readFile(first.outputs[0])
  const image = await fs.readFile(first.iso)
  assert.ok(image.includes(childImage))
  assert.ok(inspectEFI(childImage).entry)
  await fs.writeFile(path.join(dir, 'App.vue'), '<template><p>New home</p></template>')
  await fs.writeFile(child, '<template><p>{{ typo }}</p></template>')
  await assert.rejects(() => build(dir), /typo/)
  assert.deepEqual(await fs.readFile(first.output), first.data)
  assert.deepEqual(await fs.readFile(first.outputs[0]), childImage)
  assert.ok((await fs.readFile(first.iso)).equals(image))
})

test('components own separate refs and forward emits to their caller', async (t) => {
  const dir = await scratch(
    t,
    sfc(
      `import Card from './Card.vue'
const total = ref(0)`,
      `<main>
    <Card title="Blue" @added="total++" />
    <Card title="Green" @added="total++" />
    <p>{{ total }}</p>
  </main>`
    )
  )
  await fs.writeFile(
    path.join(dir, 'Card.vue'),
    sfc(
      `const props = defineProps({ title: String })
const emit = defineEmits(['added'])
const n = ref(0)
function add() {
  n.value++
  emit('added')
}`,
      '<button @click="add">{{ props.title }} {{ n }}</button>'
    )
  )
  const ui = await preview(dir)
  ui.click('Green 0')
  ui.click('Green 1')
  ui.click('Blue 0')
  assert.deepEqual(ui.texts(), ['Blue 1', 'Green 2', '3'])
})

test('named and typed list props read live rows and scalar items across components', async (t) => {
  const dir = await scratch(
    t,
    sfc(
      `import Grid from './Grid.vue'
const roster = reactive([{ id: 1, title: 'Moon' }])
const tags = ref(['one'])
function add() {
  roster[0].title = 'Sun'
  roster.push({ id: 2, title: 'Star' })
  tags.value.push('two')
}`,
      '<main><Grid :pokemon_list="roster" :tags="tags" title="Team"/><button @click="add">Add</button></main>'
    )
  )
  await fs.writeFile(
    path.join(dir, 'Grid.vue'),
    sfc(
      `import Rows from './Rows.vue'
const props = defineProps(['pokemon_list', 'tags', 'title'])`,
      `<section>
  <p>{{ props.title }} {{ props.pokemon_list.length }} {{ props.tags.join('/') }}</p>
  <Rows :items="props.pokemon_list"/>
</section>`
    )
  )
  await fs.writeFile(
    path.join(dir, 'Rows.vue'),
    sfc(
      'const props = defineProps({ items: Array })',
      '<div><p v-for="row in props.items" :key="row.id">{{ row.title }}</p></div>'
    )
  )
  const ui = await preview(dir)
  assert.deepEqual(ui.texts(), ['Team 1 one', 'Moon', 'Add'])
  ui.click('Add')
  assert.deepEqual(ui.texts(), ['Team 2 one/two', 'Sun', 'Star', 'Add'])
})

test('list props are read-only and prop declarations are checked at the component boundary', async (t) => {
  const dir = await scratch(
    t,
    sfc(
      `import Child from './Child.vue'
const rows = reactive([{ id: 1 }])`,
      '<Child :rows="rows"/>'
    )
  )
  for (const [declaration, body, message] of [
    ["['rows']", '<button @click="p.rows.pop()">Pop</button>', /writable list/],
    ['{rows:Array}', '<button @click="p.rows[0].id++">Edit</button>', /Only refs/],
    ["['rows']", '<div><button v-for="r in p.rows" @click="r.id++">Edit</button></div>', /Only refs/],
    ['{rows:String}', '<div/>', /Expected string, got array/],
    ["['rows','rows']", '<div/>', /Duplicate prop/],
    ["['missing']", '<div/>', /Missing required prop/],
    ['[]', '<div/>', /Unknown prop/],
    ['[rows]', '<div/>', /literal prop names/]
  ]) {
    await fs.writeFile(path.join(dir, 'Child.vue'), sfc('const p = defineProps(' + declaration + ')', body))
    assert.throws(() => compile(dir), message)
  }
})

test('string assignment, scoping, local snapshots and short-circuit evaluation', async (t) => {
  const dir = await scratch(
    t,
    sfc(
      `const a = ref('hé')
const b = ref('œuf')
const values = [1, 2]
function swap() {
  const before = a.value
  a.value = b.value
  b.value = before + '!'
  if (false && values[9] === 2) a.value = 'oops'
}`,
      `<main><p>{{ a }} {{ b }}</p><button @click="swap">Swap</button></main>`
    )
  )
  const ui = await preview(dir)
  ui.click('Swap')
  assert.ok(ui.find('œuf hé!'))
})

test('runtime bounds produce visible errors instead of invalid memory accesses', async (t) => {
  for (const [source, error] of [
    [sfc('const n = ref(0)', '<p>{{ 4 / n }}</p>'), 'Division by zero'],
    [sfc('const a = [1,2]', '<p>{{ a[5] }}</p>'), 'Array index out of bounds'],
    [sfc('', '<main><p v-for="i in 600">{{ i }}</p></main>'), 'Loop count outside'],
    [sfc('', '<main><p v-for="i in 512">{{ i }}</p></main>'), 'More than 512']
  ]) {
    const dir = await scratch(t, source)
    const ui = await preview(dir)
    assert.ok(ui.fault().startsWith(error), ui.fault())
    ui.app.key(65540)
    assert.equal(ui.app.exited(), 1)
  }
})

test('column flex weights allocate actual text and button height, including padding', async (t) => {
  const dir = await scratch(
    t,
    sfc(
      '',
      '<main><p>First</p><button @click="uefi.exit()">Second</button></main>',
      'main { padding: 10px; gap: 20px; } p { flex: 1; } button { flex: 3; }'
    )
  )
  const ui = await preview(dir, 800, 600)
  assert.deepEqual(ui.find('First'), { text: 'First', x: 10, y: 10, w: 780, h: 140 })
  assert.deepEqual(ui.find('Second'), { text: 'Second', x: 10, y: 170, w: 780, h: 420 })
  ui.app.pointer(400, 580, 1)
  assert.equal(ui.app.exited(), 1)
})

test('loop-scoped props, conditional rendering and emitted events use the active iteration', async (t) => {
  const dir = await scratch(
    t,
    sfc(
      `import Row from './Row.vue'
const labels = ['One', 'Two', 'Three']
const selected = ref(0)`,
      `<main><Row v-for="(label, i) in labels" :key="i" :label="label" :active="i === selected" @pick="selected = i" /></main>`
    )
  )
  await fs.writeFile(
    path.join(dir, 'Row.vue'),
    sfc(
      `const props = defineProps({label: String, active: Boolean})
const emit = defineEmits(['pick'])`,
      `<div><button @click="emit('pick')">{{ props.label }}</button><span v-if="props.active">Active</span></div>`
    )
  )
  const ui = await preview(dir)
  assert.deepEqual(ui.texts(), ['One', 'Active', 'Two', 'Three'])
  ui.click('Three')
  assert.deepEqual(ui.texts(), ['One', 'Two', 'Three', 'Active'])
  await build(dir)
})

test('a runtime fault takes priority over later exit requests in a handler', async (t) => {
  const dir = await scratch(
    t,
    sfc('function stop() { const n = 1 / 0; uefi.exit() }', '<button @click="stop">Stop</button>')
  )
  const ui = await preview(dir)
  ui.click('Stop')
  assert.equal(ui.fault(), 'Division by zero')
  assert.equal(ui.app.exited(), 0)
})

test('expansion limits reject exponential computed values and handler trees before linking', async (t) => {
  const dir = await scratch(t)
  const script = ['const x0 = ref(1)']
  for (let i = 1; i < 22; ++i) script.push(`const x${i} = computed(() => x${i - 1} + x${i - 1})`)
  await fs.writeFile(path.join(dir, 'App.vue'), sfc(script.join('\n'), '<p>{{ x21 }}</p>'))
  assert.throws(() => compile(dir, { check: true }), /Expression expansion/)
  const functions = ['function f0() {}']
  for (let i = 1; i < 14; ++i) functions.push(`function f${i}() { f${i - 1}(); f${i - 1}() }`)
  await fs.writeFile(path.join(dir, 'App.vue'), sfc(functions.join('\n'), '<button @click="f13">go</button>'))
  assert.throws(() => compile(dir, { check: true }), /expanded handler calls/)
})

test('unsupported syntax and invalid types fail with source locations', async (t) => {
  const cases = [
    ['<script>export default {}</script><template><p /></template>', /script setup/],
    ['<template><p/><p/></template>', /root/],
    ['<template><main></template>', /end tag/],
    [sfc('const x = ref(', '<p/>'), /Unexpected token/],
    [sfc('const x = ref(0.5)', '<p/>'), /integers/],
    [sfc('const x = ref(0)', '<p>{{ typo }}</p>'), /Unknown variable/],
    [sfc('const x = ref(0)', '<input v-model="x"/>'), /string ref/],
    [sfc('const x = 1', '<button @click="x++">go</button>'), /Only refs/],
    [sfc('const x = ref(true)', `<button @click="x = 2">go</button>`), /Expected boolean/],
    [sfc('const x = ref(0)', '<p v-show.foo="x"/>'), /v-show/],
    [sfc('const x = ref(0)', '<p @click.unknown="x++"/>'), /modifier/],
    [sfc('import foo from "unsafe"', '<p/>'), /Import a local/],
    [sfc('const arr = [1,"two"]', '<p/>'), /Expected number/],
    [sfc('function f(){f()}', '<button @click="f"/>'), /Recursive/],
    [sfc('function ref(){}', '<button @click="ref"/>'), /reserved/],
    [sfc("const send = defineEmits(['a','a'])", '<button @click="send"/>'), /only once/],
    [sfc('const x = ref(0)', '<button @click="fetch(x)"/>'), /Unknown handler/],
    [sfc('', '<iframe/>'), /local src/],
    [sfc('', '<p>\u{10ffff}</p>'), /Unsupported character/],
    [sfc('', '<main><p v-else/></main>'), /after v-if/],
    [sfc('', '<img src="ftp://example.com/image.png"/>'), /local/],
    [sfc('', '<p/>', 'p { padding: 20parsec }'), /pixels/],
    [sfc('', '<p/>', 'p { opacity: 1.1 }'), /opacity/],
    [sfc('', '<p/>', 'p:no-such-state {color:#333}'), /selector/],
    [sfc('', '<p/>', 'p {color: rgb(266,2,3)}'), /color/],
    [sfc('', '<button @click="uefi.launch(path)"/>'), /literal/],
    [sfc('', '<p>{{ uefi.secret }}</p>'), /firmware property/]
  ]
  const dir = await scratch(t)
  for (const [source, match] of cases) {
    await fs.writeFile(path.join(dir, 'App.vue'), source)
    assert.throws(
      () => compile(dir, { check: true }),
      (error) => {
        assert.ok(error instanceof Diagnostic, error.stack)
        assert.match(error.message, /^App\.vue:\d+:\d+/)
        assert.match(error.message, match)
        assert.ok(error.message.includes('^'))
        return true
      },
      source
    )
  }
})

test('circular and escaping component imports are rejected', async (t) => {
  const dir = await scratch(t, sfc("import App from './App.vue'", '<App/>'))
  assert.throws(() => compile(dir), /Circular/)
  const other = await scratch(t, '<template><p/></template>')
  await fs.writeFile(
    path.join(dir, 'App.vue'),
    sfc(`import Other from '../${path.basename(other)}/App.vue'`, '<Other/>')
  )
  assert.throws(() => compile(dir), /inside the project/)
})

test('source strings stay data through C generation', async (t) => {
  const dir = await scratch(t, sfc(String.raw`const text = '"; uefi.exit(); // \\ $'`, '<p>{{ text }}</p>'))
  const ui = await preview(dir)
  assert.equal(ui.app.exited(), 0)
  assert.equal(ui.texts()[0], '"; uefi.exit(); // \\ $')
})

test('native arena covers nested loops, slots and shape targets and leaves dynamic bounds open', async (t) => {
  const dir = await scratch(
    t,
    `<script setup>import Box from './Box.vue'</script><template>
    <main>
      <Box v-for="i in 3" :key="i">
        <p v-for="j in 5" :key="j">{{i}}.{{j}}</p>
      </Box>
      <svg width="100" height="40">
        <circle v-for="k in 9" :key="k" :cx="10*k" cy="12" r="4" @click="uefi.exit()" />
      </svg>
    </main></template>`
  )
  await fs.writeFile(path.join(dir, 'Box.vue'), '<template><section><slot /></section></template>')
  assert.match(compile(dir).body, /#define MAX_NODES 64\b/)
  const ui = await preview(dir)
  assert.equal(ui.fault(), '')
  assert.ok(ui.find('3.5'))
  await fs.writeFile(
    path.join(dir, 'App.vue'),
    sfc('const count=ref(200)', '<main><p v-for="n in count">{{n}}</p></main>')
  )
  assert.match(compile(dir).body, /#define MAX_NODES 512\b/)
  assert.equal((await preview(dir)).fault(), '')
})

test('select choices have storage independent of the static render node budget', async (t) => {
  const options = Array.from({ length: 80 }, (_, i) => '<option>Item ' + i + '</option>').join('')
  const dir = await scratch(t, '<template><select>' + options + '</select></template>')
  assert.match(compile(dir).body, /#define MAX_NODES 32\b/)
  const ui = await preview(dir)
  assert.equal(ui.fault(), '')
  assert.ok(ui.find('Item 0'))
})
