import test from 'node:test'
import assert from 'node:assert/strict'
import { scratch, preview } from './support.js'
import { compile } from '../src/compiler/index.js'

test('mount receives real refs, watches propagate and unmount runs cleanup', async (t) => {
  const dir = await scratch(
    t,
    `<script setup>
  const field=ref(null)
  const name=ref('Hello')
  const history=ref('')
  const length=ref(0)
  watch(name,(now,old)=>{ history.value=old+' '+now })
  watch(()=>history.value.length,n=>length.value=n)
  onMounted(()=>{name.value='World';field.value.focus()})
  onUnmounted(()=>{length.value=99})
  </script>
  <template><main><button @click="name='Next'">Next</button><input ref="field" id="edit" v-model="name"/>
  <p>{{ history }} {{ length }}</p></main></template>`
  )
  const ui = await preview(dir)
  assert.ok(ui.id('edit').focused)
  assert.ok(ui.find('Hello World 11'))
  ui.type('!')
  assert.ok(ui.find('World World! 12'))
  ui.app.unmount()
  ui.app.refresh()
  assert.ok(ui.find('World World! 99'))
})

test('elapsed time, frame delta, delayed callback, interval cancellation and frame scheduling', async (t) => {
  const dir = await scratch(
    t,
    `<script setup>
    const n=ref(0)
    const stamp=ref(0)
    const tick=ref(0)
    const done=ref(false)
    requestAnimationFrame(t=>stamp.value=t)
    const timer=setInterval(increment,100)
    function increment(){n.value++;if(n.value===2)clearInterval(timer)}
    setTimeout(()=>done.value=true,250)
    onFrame((dt,time)=>tick.value=dt+time)
  </script><template><p>{{n}} {{ stamp }} {{tick}} {{done}} {{uefi.elapsedMs}}</p></template>`
  )
  const ui = await preview(dir)
  for (const [ms, text] of [
    [48, '0 48 96 false 48'],
    [52, '1 48 152 false 100'],
    [110, '2 48 320 false 210'],
    [300, '2 48 810 true 510']
  ]) {
    ui.app.advance(ms)
    assert.deepEqual(ui.texts(), [text])
  }
})

test('cycles are bounded and invalid registrations are diagnosed', async (t) => {
  const dir = await scratch(
    t,
    `<script setup>
  const n=ref(0)
  watch(n,v=>n.value=v+1)
  </script><template><button @click="n++">{{ n }}</button></template>`
  )
  const ui = await preview(dir)
  ui.app.key(13)
  assert.match(ui.fault(), /Reactive update cycle/)
  for (const source of [
    'watch(1,()=>{})',
    'setTimeout(()=>{},0)',
    'onFrame(async()=>{})',
    'onMounted(missing)'
  ]) {
    const bad = await scratch(t, '<script setup>' + source + '</script><template><div/></template>')
    assert.throws(() => compile(bad), /App.vue:1:/)
  }
})
