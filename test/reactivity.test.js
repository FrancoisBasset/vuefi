import test from 'node:test'
import fs from 'node:fs/promises'
import path from 'node:path'
import assert from 'node:assert/strict'
import { scratch, preview } from './support.js'
import { compile } from '../src/compiler/index.js'
import { snapshot, restore } from '../src/dev/state.js'

test('effects subscribe to the read branch and re-evaluate computed values through handlers', async (t) => {
  const dir = await scratch(
    t,
    `<script setup>
  import {reactive,watchEffect,ref,computed} from 'vue'
  const state=reactive({a:5,b:10,config:{first:true}})
  const note=ref({label:'ready'})
  const total=ref(0)
  const runs=ref(0)
  const pick=computed(()=>state.config.first?state.a:state.b)
  function count(){runs.value++;total.value=pick.value+1}
  watchEffect(()=>count())
  </script>
  <template><main><p>{{total}} {{runs}} {{note.label}}</p>
  <button @click="state.a++">A</button><button @click="state.b++">B</button>
  <button @click="state.config.first=!state.config.first">flip</button>
  <input id="edit" v-model="note.label" /></main></template>`
  )
  const ui = await preview(dir)
  assert.ok(ui.find('6 1 ready'))
  ui.click('B')
  assert.ok(ui.find('6 1 ready'))
  ui.click('A')
  assert.ok(ui.find('7 2 ready'))
  ui.click('flip')
  ui.click('A')
  assert.ok(ui.find('12 3 ready'))
  ui.click('B')
  ui.tap('edit', 0.95)
  ui.type('!')
  assert.ok(ui.find('13 4 ready!'))
})
test('keyed record lists edit in place, reorder and restore with no dangling memory', async (t) => {
  const dir = await scratch(
    t,
    `<script setup>
 const items=reactive([{id:1,title:'One',done:false},{id:2,title:'Two',done:false}])
 const count=ref(0)
 watchEffect(()=>{count.value=items.length})
 function update(){
    items.splice(0,1,{id:3,title:'Three',done:false})
    items.push({id:4,title:items[0].title,done:true})
 }
 </script><template>
 <main @keydown.f4="items.reverse()">
 <p>Records {{count}}</p>
 <div v-for="(row,i) in items" :key="row.id">
   <input :id="row.title" v-model="row.title" />
   <button @click="row.done=!row.done">{{row.id}} {{row.done}}</button>
   <button :id="'delete'+row.title" @click="items.splice(i,1)">Delete</button>
 </div>
 <button @click="update">Update</button>
 </main></template>`
  )
  const ui = await preview(dir)
  ui.tap('One', 0.9)
  ui.app.key(65550)
  assert.ok(ui.id('One').focused)
  assert.ok(ui.id('One').y > ui.id('Two').y)
  ui.type('!')
  ui.click('1 false')
  assert.ok(ui.find('1 true'))
  ui.click('Update')
  assert.ok(ui.find('4 true'))
  assert.ok(ui.find('Records 3'))
  assert.ok(ui.id('One!'))
  ui.tap('deleteOne!')
  assert.ok(ui.find('Records 2'))
  const next = await preview(dir)
  assert.ok(restore(next.app, snapshot(ui.app)))
  assert.deepEqual(next.texts(), ui.texts())
})
test('scalar mutable arrays support typed replacement, insertion and removal', async (t) => {
  const dir = await scratch(
    t,
    `<script setup>
  const seq=ref([])
  const words=reactive(['a','b'])
  const rows=ref([])
  function reset(){
    rows.value.push({name:'One',id:10})
    seq.value=[2,3]
    seq.value.unshift(1)
    seq.value.push(4)
    seq.value.pop()
    seq.value.splice(-1,1,7,9)
    words.shift()
    words[0]+='!'
  }
  </script><template>
  <main><button @click="reset">Reset</button><p v-for="v in seq">{{v}}</p>
  <p>{{words[0]}}</p><p v-for="r in rows">{{r.name}} {{r.id}}</p></main>
  </template>`
  )
  const ui = await preview(dir)
  ui.click('Reset')
  assert.deepEqual(ui.texts(), ['Reset', '1', '2', '7', '9', 'b!', 'One 10'])
})
test('multiple selects and checkbox groups bind typed lists including values with commas', async (t) => {
  const dir = await scratch(
    t,
    `<script setup>
  const codes=ref([1])
  const cities=ref([])
  </script>
  <template><form>
   <select multiple required id="list" v-model="cities"><option value="Paris, FR">Paris</option><option value="Oslo, NO">Oslo</option></select>
   <input id="a" type="checkbox" v-model="codes" :value="1"/>
   <input id="b" type="checkbox" v-model="codes" :value="2"/>
   <p>{{cities.length}} / {{codes.length}}</p>
   <p v-for="city in cities">{{city}}</p>
   <p v-for="code in codes">#{{code}}</p>
   <button type="reset">Reset</button>
  </form></template>`
  )
  const ui = await preview(dir)
  ui.tap('list')
  ui.app.key(13)
  ui.app.key(65537)
  ui.app.key(13)
  ui.app.key(65540)
  assert.ok(ui.find('Paris, FR'))
  assert.ok(ui.find('Oslo, NO'))
  assert.equal(ui.id('list').text, 'Paris, Oslo')
  assert.ok(ui.id('a').checked && !ui.id('b').checked)
  ui.tap('a')
  ui.tap('b')
  assert.ok(ui.find('#2'))
  assert.ok(ui.find('2 / 1'))
  ui.click('Reset')
  assert.ok(ui.find('0 / 1'))
  assert.ok(ui.id('a').checked && !ui.id('b').checked)
})
test('dynamic components pass records, slots and event maps and scope effects to the live view', async (t) => {
  const dir = await scratch(
    t,
    `<script setup>
  import North from './North.vue'
  import South from './South.vue'
  const view=ref(North)
  const props=reactive({title:'Deck'})
  const switches=ref(0)
  const visits=ref(0)
  function flip(){view.value=view.value===North?South:North;switches.value++}
  function visit(score){visits.value+=score}
  </script>
  <template><main>
  <button v-bind="{id:'flip',disabled:false}" v-on="{click:flip}">Flip</button>
  <component :is="view" v-bind="props" @visit="visit"><span>Projected</span></component>
  <component :is="switches===0?'h2':'p'">Visits {{visits}}</component>
  </main></template>`
  )
  for (const name of ['North', 'South'])
    await fs.writeFile(
      path.join(dir, name + '.vue'),
      `<script setup>
  const props=defineProps({title:String})
  const emit=defineEmits(['visit'])
  const n=ref(0)
  onMounted(()=>emit('visit',1))
  onUnmounted(()=>emit('visit',10))
  setInterval(()=>{n.value++;emit('visit',100)},100)
  </script><template><section><slot/><p>{{props.title}} ${name} {{n}}</p></section></template>`
    )
  const ui = await preview(dir)
  assert.ok(ui.find('Visits 1'))
  assert.ok(ui.find('Deck North 0'))
  assert.ok(ui.find('Projected'))
  ui.app.advance(100)
  assert.ok(ui.find('Visits 101'))
  ui.tap('flip')
  assert.ok(ui.find('Visits 112'))
  assert.ok(ui.find('Deck South 0'))
  ui.app.advance(100)
  assert.ok(ui.find('Visits 212'))
  assert.ok(ui.find('Deck South 1'))
  ui.tap('flip')
  assert.ok(ui.find('Deck North 0'))
  assert.ok(ui.find('Visits 223'))
})
test('reactivity rejects ambiguous storage, invalid list changes and unbound dynamic tags', async (t) => {
  for (const [code, body] of [
    ['const a=reactive(9)', ''],
    ['const a=reactive({same:1,same:2})', ''],
    ['const a=ref([{a:1},{b:2}])', ''],
    ['const a=ref([0])', '<button @click="a.push(true)"/>'],
    ['const a=ref([])', '<select v-model="a"/>'],
    ['const a=ref(1)', '<component :is="a"/>'],
    ['', '<p v-bind="{bad:0}"/>'],
    ['', '<p v-bind="{id:1}" id="x"/>'],
    ['', '<component is="missing"/>']
  ]) {
    const dir = await scratch(t, `<script setup>${code}</script><template><main>${body}</main></template>`)
    assert.throws(() => compile(dir, { check: true }), /App.vue:1:/)
  }
})
test('text, typed array search, pure functions, bounded loops, return, break, continue', async (t) => {
  const dir = await scratch(
    t,
    [
      '<script setup>',
      "const word=ref('  Été VueFI   ')",
      'const nums=ref([1,2,3])',
      "const names=['x','y']",
      'const lines=ref([])',
      'const sum=ref(0)',
      'const label=(s,n)=>`${s.trim().slice(-5).toUpperCase()} #${n}`',
      'function square(n){return n*n}',
      'function generate(){ for(let i=1;i<=5;i++){if(i===4)return; lines.value.push(label(word.value,i))}sum.value=999 }',
      'const run=()=>{',
      '  for(const n of nums.value) { if(n===2)continue;sum.value+=square(n) }',
      '  while(sum.value>4){if(sum.value===8)break;sum.value--}',
      '  generate()',
      '}',
      '</script>',
      '<template><main>',
      '<button @click="run">Run</button><p>Total {{sum}}</p>',
      '<p>{{lines.join(" / ")}}</p>',
      '<p>{{word.trim().toLowerCase().startsWith("été")}} {{word.trim().endsWith("FI")}} {{word.indexOf("Vue")}} {{word.includes("missing")}}</p>',
      '<p>{{names.includes("x")}} {{nums.indexOf(3)}} {{nums.join()}} {{names.join("-")}}</p>',
      '<p>{{String(7)+Number("09")}} {{Boolean(0)}} {{Math.abs(-5).toString()}}</p>',
      '</main></template>'
    ].join('\n')
  )
  const ui = await preview(dir)
  ui.click('Run')
  assert.ok(ui.find('Total 8'))
  assert.ok(ui.find('VUEFI #1 / VUEFI #2 / VUEFI #3'))
  assert.ok(ui.find('true true 6 false'))
  assert.ok(ui.find('true 2 1,2,3 x-y'))
  assert.ok(ui.find('79 false 5'))
})
test('unbounded loops and excess list writes stop with a runtime diagnostic', async (t) => {
  for (const [code, expected] of [
    ['while(true){n.value++}', /65536 steps/],
    ['for(let i=0;i<513;i++)a.value.push(i)', /list is full/],
    ['a.value[1]=0', /out of bounds/],
    ['n.value=Number("3.14")', /integer text/]
  ]) {
    const dir = await scratch(
      t,
      `<script setup>const n=ref(0);const a=ref([1]);function run(){${code}}</script>
    <template><button @click="run">Run</button></template>`
    )
    const ui = await preview(dir)
    ui.app.key(13)
    assert.match(ui.fault(), expected)
  }
})
test('reactive style and class records use the same validated lowering as inline objects', async (t) => {
  const dir = await scratch(
    t,
    `<script setup>
 const style=reactive({width:100,backgroundColor:'#00aa00'})
 const flags=reactive({active:false})
 </script><template><button id="hit" :style="style" :class="flags" @click="style.width+=40;flags.active=true">Hit</button></template>
 <style>.active{height:80px}</style>`
  )
  const ui = await preview(dir)
  assert.equal(ui.id('hit').w, 100)
  ui.tap('hit')
  assert.equal(ui.id('hit').w, 140)
  assert.equal(ui.id('hit').h, 80)
})

test('function declarations are available in earlier computed expressions and keep effect dependencies', async (t) => {
  const dir = await scratch(
    t,
    `<script setup>
    const file=ref('a.png')
    const image=computed(()=>isPhoto(file.value))
    const status=ref('Waiting')
    watchEffect(()=>status.value=image.value?'Image':'Other')
    function isPhoto(name){return ends(name,'.png') || ends(name,'.jpg')}
    function ends(name,ext){return name.endsWith(ext)}
    </script><template><main><p>{{status}}</p>
    <button @click="file='note.txt'">Text</button>
    <button @click="file='b.jpg'">Picture</button></main></template>`
  )
  const ui = await preview(dir)
  assert.ok(ui.find('Image'))
  ui.click('Text')
  assert.ok(ui.find('Other'))
  ui.click('Picture')
  assert.ok(ui.find('Image'))
})
