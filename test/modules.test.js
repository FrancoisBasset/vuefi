import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { EventEmitter, once } from 'node:events'
import { serve } from '../src/dev/server.js'
import { compile } from '../src/compiler/index.js'
import { build, inspectEFI } from '../src/build.js'
import { preview, scratch, simulate } from './support.js'
import { app, project } from './module-support.js'

test('ESM, typed script setup, JSON records, CJS and a barrel with dead platform code compile together', async (t) => {
  const dir = await project(
    t,
    `
    import type {Kind} from 'not-installed'
    import {type Never, Counter, times, total, makeTitle} from './index'
    import sites from './sites.json' with {type:'json'}
    import plus from './add.cjs'
    type Num=number
    const n=ref<Num>(3)
    const tracker=new Counter(2)
    const triple=times(3)
    const label=(makeTitle('VueFI') as string)
  `,
    `
    <p>{{label}}</p>
    <p v-for="site in sites" :key="site.id">{{site.id}} {{site.name}}</p>
    <p>{{triple(n)}} / {{plus(n,3)}} / {{total(n)}} / {{tracker.get()}}</p>
    <button id="inc" @click="tracker.add(2); n++">Next</button>`,
    {
      'index.ts': `export * from './lib/math.ts'
      export {default as makeTitle} from "./title.js"
      export { broken } from './unreachable.mjs'`,
      'unreachable.mjs': 'export function broken(){return document.getElementById("should-never-be-linked")}',
      'lib/math.ts': `
      class Base { constructor(n:number){this.x=n} add(n:number){this.x+=n} }
      export class Counter extends Base{constructor(n:number){super(n)} get(){return this.x}}
      export const times=(n:number)=>(v:number)=>n*v
      export function total<T>(n:T):number {
        const entries=[{amount:n},{amount:2}]
        return entries.map(({amount})=>amount*2).reduce((a,b)=>a+b,0)
      }`,
      'title.js': "export default s => s.trim().toUpperCase() + ' labs'",
      'add.cjs': "const {add:op}=require('./sum.cjs');module.exports=(x,y)=>op(x,y)",
      'sum.cjs': 'exports.add=function(a,b){return a+b}',
      'sites.json': JSON.stringify([
        { id: 1, name: 'Paris' },
        { id: 2, name: 'Lyon' }
      ])
    },
    true
  )
  const { body, modules } = compile(dir)
  assert.ok(!modules.some((unit) => unit.source.includes('unreachable')))
  assert.doesNotMatch(body, /should-never-be-linked/)
  const ui = await preview(dir)
  assert.deepEqual(ui.texts(), ['VUEFI labs', '1 Paris', '2 Lyon', '9 / 6 / 10 / 2', 'Next'])
  ui.tap('inc')
  assert.ok(ui.find('12 / 7 / 12 / 4'))
})

test('real npm sources are specialized by export and input type, with live bindings to Vue refs', async (t) => {
  const dir = await project(
    t,
    `
    import {clamp as clip, identity} from 'lodash-es'
    import {vec3} from 'gl-matrix'
    import cn from 'clsx'
    import names from 'classnames'
    const n=ref(135)
    const val=computed(()=>clip(n.value,0,100))
  `,
    `
    <p :class="cn('text-sm',{'font-bold':n>40})">{{val}} / {{identity(n)}}</p>
    <p>{{vec3.dot([2,n,5],[1,1,1])}}</p>
    <p>{{cn('a', n>40 && 'b', ['c',{'d':n>0}])}}</p>
    <p>{{names({'low':n&lt;40},'value')}}</p>
    <button id="go" @click="n-=100">GO</button>`
  )
  const { body, modules } = compile(dir)
  const lodash = modules.filter((x) => x.source.startsWith('lodash-es@'))
  assert.ok(lodash.some((x) => x.source.endsWith('/_baseClamp.js')))
  assert.ok(lodash.every((x) => !x.adapter))
  assert.ok(modules.some((x) => x.source.endsWith('vec3.js') && x.exports.includes('dot')))
  assert.ok(modules.some((x) => x.adapter === 'clsx'))
  assert.ok(lodash.length < 10)
  assert.doesNotMatch(body, /\bwindow\b|document[.]createElement|Math[.]random/)
  const ui = await preview(dir)
  assert.deepEqual(ui.texts(), ['100 / 135', '142', 'a b c d', 'value', 'GO'])
  ui.tap('go')
  assert.deepEqual(ui.texts(), ['35 / 35', '42', 'a c d', 'low value', 'GO'])
  ui.tap('go')
  assert.ok(ui.find('0 / -65'))
  inspectEFI((await build(dir)).data)
})

test('bounded collections, constructors, dynamic branches, loops, mutable closures and text ownership', async (t) => {
  const dir = await project(
    t,
    `
    import {calculate, makeLabel, choices, makeBag, range} from './work'
    const badge=makeLabel('fresh')
    const bag=makeBag()
    const n=ref(3)
    const names=choices()
  `,
    `
    <p>{{calculate(n)}} / {{range(n)}} / {{badge.text()}} / {{bag.get('item')}}</p>
    <p v-for="item in names" :key="item">{{item}}</p>
    <button id="step" @click="badge.change('now' + n); bag.set('item','visit' + n); n++">Step</button>`,
    {
      'work.js': `
      export function choices(){return ['abc','xyz'].map(s=>s.toUpperCase())}
      export function makeLabel(name){return {text:()=>name,change:x=>{name=x}}}
      export function makeBag(){return new Map([['item','zero']])}
      export function calculate(v){
        const map=new Map()
        map.set('k',v)
        const flags=new Set([1,1,2])
        const ns=new Uint8Array([5,6,7])
        ns[2]=v*2
        let result=0
        for(const x of ns)result+=x
        if(v>3)return map.get('k')+flags.size
        return result
      }
      export function range(n){
        let s=0
        for(let i=0;i<n;++i){if(i===2)continue;s+=i}
        return s
      }
    `
    }
  )
  const ui = await preview(dir)
  assert.deepEqual(ui.texts(), ['17 / 1 / fresh / zero', 'ABC', 'XYZ', 'Step'])
  ui.tap('step')
  assert.ok(ui.find('6 / 4 / now3 / visit3'))
  ui.tap('step')
  assert.ok(ui.find('7 / 8 / now4 / visit4'))
})

test('adapters for mitt, zod, dayjs, date-fns and chroma-js have observable native behavior', async (t) => {
  const dir = await project(
    t,
    `
    import dayjs from 'dayjs'
    import {parseISO,format,addDays} from 'date-fns'
    import chroma from 'chroma-js'
    import {z} from 'zod'
    import mitt from 'mitt'
    const count=ref(4)
    const bus=mitt()
    function increase(v){count.value+=v}
    onMounted(()=>bus.on('increment',increase))
    const schema=z.object({x:z.number().int().min(7).max(10)})
    const dt=dayjs('2024-02-28').add(1,'day')
    const hue=chroma.hsl(100,0.5,0.5)
    const iso=parseISO('2023-02-28')
  `,
    `
    <p>{{dt.format('DD/MM/YYYY')}} / {{format(addDays(iso,1),'yyyy-MM-dd')}}</p>
    <p>{{hue.hex()}} / {{chroma.mix('#000','#FFF',0.5,'rgb').hex()}}</p>
    <p>{{count}} / {{schema.safeParse({x:count}).success}}</p>
    <button id="inc" @click="bus.emit('increment',3)">More</button>
    <button id="off" @click="bus.off('increment',increase)">Stop</button>`
  )
  const ui = await preview(dir)
  assert.ok(ui.find('29/02/2024 / 2023-03-01'))
  assert.ok(ui.texts().some((s) => s.toLowerCase() === '#6abf40 / #808080'))
  assert.ok(ui.find('4 / false'))
  for (const text of ['7 / true', '10 / true', '13 / false']) {
    ui.tap('inc')
    assert.ok(ui.find(text))
  }
  ui.tap('off')
  ui.tap('inc')
  assert.ok(ui.find('13 / false'))
})

test('scoped npm packages, conditional entry points, subpath patterns and nested dependencies', async (t) => {
  const dir = await scratch(
    t,
    app(
      `
    import transform from '@studio/shape'
    import {name} from '@studio/shape/helpers/title'
  `,
      '<p>{{name}} {{transform(4)}}</p>'
    )
  )
  const pkg = path.join(dir, 'node_modules', '@studio', 'shape')
  const child = path.join(pkg, 'node_modules', 'renderer')
  await fs.mkdir(child, { recursive: true })
  const files = {
    'package.json': JSON.stringify({
      name: '@studio/shape',
      version: '1.0.0',
      exports: {
        '.': { vuefi: './native.js', default: './dom.js' },
        './helpers/*': './*.mjs'
      }
    }),
    'native.js': "import render from 'renderer'; export default x=>render(x)*2",
    'title.mjs': "export const name='Nested'",
    'dom.js': 'window.location.reload()'
  }
  for (const [name, code] of Object.entries(files)) await fs.writeFile(path.join(pkg, name), code)
  await fs.writeFile(
    path.join(child, 'package.json'),
    JSON.stringify({ name: 'renderer', version: '2.0.0', main: 'index.cjs' })
  )
  await fs.writeFile(path.join(child, 'index.cjs'), 'module.exports = x=>x+5')
  const c = compile(dir)
  assert.ok(c.modules.some((x) => x.source === 'renderer@2.0.0/index.cjs'))
  assert.ok(c.modules.every((x) => !x.source.endsWith('dom.js')))
  assert.ok((await preview(dir)).find('Nested 18'))
  await fs.writeFile(path.join(dir, 'App.vue'), app("import x from '@studio/shape/dom'", '<p>{{x}}</p>'))
  assert.throws(() => compile(dir), /No compatible import export/)
})

test('unsupported platforms, ambiguous exports and non-static execution fail without executing a package', async (t) => {
  const dir = await project(t, '', '<p/>')
  const source = path.join(dir, 'App.vue'),
    module = path.join(dir, 'tool.js')
  const sentinel = path.join(dir, 'unexpected.txt')
  await fs.writeFile(path.join(dir, 'a.js'), 'export const run=()=>1')
  await fs.writeFile(path.join(dir, 'b.js'), 'export const run=()=>2')
  await fs.writeFile(source, app("import {run} from './tool'", '<p>{{run()}}</p>'))
  for (const [code, error] of [
    ["import fs from 'node:fs';export const run=()=>fs.readFileSync('unknown')", /Node.js/],
    ["import './a';export const run=()=>0", /side effect/],
    [
      "require('fs').writeFileSync(" + JSON.stringify(sentinel) + ",'bad');export const run=()=>0",
      /side effect/
    ],
    ['export const run=()=>document.body', /tool\.js:1:.*browser DOM[\s\S]*Import chain/],
    ["export const run=()=>eval('7')", /dynamic code/],
    ["export const run=()=>import('./a.js')", /ImportExpression/],
    ["export * from './a'; export * from './b'", /Ambiguous export/],
    ['export function run(){return run()}', /Recursive/],
    ['export function run(){return (new Set()).missing()}', /Map or Set/],
    ['export const run=()=>1n', /BigIntLiteral/],
    ['export const run=()=>{const x={};return x.missing?1:0}', /property|field/],
    ['export const run=()=>{const a=\u0000}', /syntax error/]
  ]) {
    await fs.writeFile(module, code)
    assert.throws(
      () => compile(dir),
      (e) => {
        assert.match(e.message, /App\.vue:\d+:\d+/)
        assert.match(e.message, error)
        return true
      }
    )
  }
  await assert.rejects(fs.stat(sentinel), { code: 'ENOENT' })
  for (const [head, view, error] of [
    ["import 'clsx'", '<p/>', /Side-effect imports/],
    ["import x from 'fs'", '<p/>', /Node.js/],
    ["import x from 'not-a-real-package'", '<p/>', /npm install not-a-real-package/],
    ["import {nanoid} from 'nanoid'", '<p>{{nanoid(999)}}</p>', /length of 1/],
    ["import {x} from 'dayjs'", '<p>{{x()}}</p>', /Unsupported|format|date|Day/]
  ]) {
    await fs.writeFile(source, app(head, view))
    assert.throws(() => compile(dir), error)
  }
})

test('file imports cannot read private files or follow links outside a package', async (t) => {
  const other = await scratch(t),
    dir = await scratch(t)
  const hidden = path.join(other, 'data.js')
  await fs.writeFile(hidden, "export default 'escape'")
  await fs.symlink(hidden, path.join(dir, 'external.js'))
  await fs.writeFile(path.join(dir, '.configuration.json'), '{"name":"unavailable"}')
  for (const file of ['./external.js', './.configuration.json', '../' + path.basename(other) + '/data.js']) {
    await fs.writeFile(path.join(dir, 'App.vue'), app("import x from '" + file + "'", '<p>{{x}}</p>'))
    assert.throws(() => compile(dir), /inside its package|regular/)
  }
})

test('nanoid uses fresh host entropy in preview and compiles without network code or dynamic links in EFI', async (t) => {
  const dir = await project(
    t,
    `
    import {nanoid} from 'nanoid'
    const id=ref(nanoid())
  `,
    '<p>{{id}}</p><button id="new" @click="id=nanoid(13)">New</button>'
  )
  const result = compile(dir)
  assert.equal(result.network, false)
  assert.equal(result.entropy, true)
  const ui = await preview(dir)
  assert.match(ui.texts()[0], /^[A-Za-z0-9_-]{21}$/)
  ui.tap('new')
  const id = ui.texts()[0]
  assert.match(id, /^[A-Za-z0-9_-]{13}$/)
  ui.tap('new')
  assert.notEqual(ui.texts()[0], id)
  inspectEFI((await build(dir)).data)
})

test(
  'dev tracks changes to imported TypeScript and JSON without exposing source files',
  { timeout: 80000 },
  async (t) => {
    const dir = await project(t, "import {answer} from './local.ts'", '<p>{{answer(2)}}</p>', {
      'local.ts': "import data from './settings.json';export const answer=(x:number)=>data.value*x",
      'settings.json': '{"value":21}'
    })
    const events = new EventEmitter()
    const ready = () => once(events, 'ready', { signal: AbortSignal.timeout(24000) })
    const first = ready()
    const server = await serve(dir, {
      port: 0,
      offline: true,
      report(s) {
        if (s.phase === 'ready') events.emit('ready', s)
        if (s.phase === 'error') events.emit('error', new Error(s.message))
      }
    })
    t.after(() => server.close())
    async function check([revision], text) {
      const res = await fetch(server.url + '/app.wasm?v=' + revision.revision)
      assert.ok(res.ok)
      const ui = await simulate(await res.arrayBuffer(), 320, 200)
      assert.ok(ui.find(text))
    }
    await check(await first, '42')
    assert.equal((await fetch(server.url + '/local.ts')).status, 404)
    const update = ready()
    await fs.writeFile(path.join(dir, 'settings.json'), '{"value":45}')
    await check(await update, '90')
    const change = ready()
    await fs.writeFile(path.join(dir, 'local.ts'), 'export const answer=(x:number)=>3+x')
    await check(await change, '5')
  }
)

test('unadapted gl-matrix creates and mutates real typed vectors using its own ESM source', async (t) => {
  const dir = await project(
    t,
    `
    import {vec3} from 'gl-matrix'
    const a=vec3.fromValues(3,4,0)
    const b=vec3.fromValues(1,2,3)
    const out=vec3.create()
    vec3.add(out,a,b)
  `,
    `<p>{{out[0]}} {{out[1]}} {{out[2]}} / {{vec3.length(a)}} / {{vec3.dot(out,b)}}</p>
    <button id="scale" @click="vec3.scale(out,out,2)">Scale</button>`
  )
  const ui = await preview(dir)
  assert.ok(ui.find('4 6 3 / 5 / 25'))
  ui.tap('scale')
  assert.ok(ui.find('8 12 6 / 5 / 50'))
})
