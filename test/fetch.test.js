import test from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate } from 'node:timers/promises'
import { gzipSync } from 'node:zlib'
import { preview, scratch } from './support.js'
import { compile } from '../src/compiler/index.js'
import { pollRequests, closeRequests } from '../src/dev/network.js'

function app(script, template = '<p>{{ message }}</p>') {
  return (
    '<script setup>\nconst message=ref("")\n' + script + '\n</script>\n<template>' + template + '</template>'
  )
}
async function load(t, script, template) {
  const ui = await preview(await scratch(t, app(script, template)), 800, 600)
  t.after(() => {
    closeRequests(ui.app)
    ui.app.unmount()
  })
  return ui
}
async function tick(ui, ms = 10) {
  ui.app.advance(ms)
  pollRequests(ui.app)
  await setImmediate()
  assert.equal(ui.fault(), '')
}
test('real compiled fetch bridge, headers, upload, JSON tree, progress, finally and projections', async (t) => {
  const requests = []
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    requests.push({ url, options })
    return new Response('{"users":[{"name":"caf\\u00e9","ok":true,"id":18}],"value":1.25}', {
      status: 201,
      statusText: 'Created',
      headers: { 'X-Reply': 'YES' }
    })
  })
  const ui = await load(
    t,
    String.raw`
    const code=ref(0)
    const busy=ref(false)
    const received=ref(0)
    const good=ref(false)
    const net=useNetwork()
    onMounted(async()=>{
      busy.value=true
      try{
        await net.connect()
        const title='Vue "FI"\n'
        const res=await fetch("http://server.test/api",{
          method:'post',headers:{'Content-Type':'application/json','X-Request':'hi'},
          body:JSON.stringify({title, values:[true,37,null]}),
          onProgress: e=>{received.value=e.loaded}
        })
        if(!res.ok)throw new Error('Rejected')
        const data=await res.json()
        const first=data.users[0]
        code.value=first.id
        good.value=first.ok
        message.value=res.status+' '+res.statusText+' '+res.headers.get("x-reply")+' '+first.name+' '+data.value
      }catch(e){message.value=e.message}finally{busy.value=false}
    })
  `,
    '<p>{{ busy }}|{{ message }}|{{ code }}|{{ good }}|{{ received }}</p>'
  )
  for (let i = 0; i < 5; i++) await tick(ui)
  assert.equal(requests.length, 1)
  const { url, options } = requests[0]
  assert.equal(url, 'http://server.test/api')
  assert.equal(options.method, 'POST')
  assert.equal(options.credentials, 'omit')
  assert.equal(options.headers.get('x-request'), 'hi')
  assert.deepEqual(JSON.parse(new TextDecoder().decode(options.body)), {
    title: 'Vue "FI"\n',
    values: [true, 37, null]
  })
  assert.match(ui.texts().join(''), /^false\|201 Created YES café 1.25\|18\|true\|[1-9]\d+$/)
})

test('CORS preview reads all decoded JSON chunks and enforces maxBytes on decoded bytes', async (t) => {
  const bytes = Buffer.from(JSON.stringify({ padding: 'x'.repeat(256), user: { name: 'André' } }))
  const compressed = gzipSync(bytes).length
  t.mock.method(globalThis, 'fetch', async () => {
    // A browser can expose the compressed size but hide Content-Encoding under CORS.
    const body = new ReadableStream({
      start(controller) {
        controller.enqueue(bytes.subarray(0, compressed))
        controller.enqueue(bytes.subarray(compressed))
        controller.close()
      }
    })
    const headers = { 'Content-Type': 'application/json', 'Content-Length': String(compressed) }
    return Object.defineProperty(new Response(body, { headers }), 'type', { value: 'cors' })
  })
  const ui = await load(
    t,
    `
    const loaded=ref(0)
    const known=ref(true)
    async function read(limit){
      try{
        const response=await fetch('https://server.test/user',{
          maxBytes:limit,
          onProgress:e=>{loaded.value=e.loaded; known.value=e.lengthComputable}
        })
        if(response.headers.get('Content-Length')!=='${compressed}')throw new Error('Missing header')
        const data=await response.json()
        message.value=data.user.name+' '+loaded.value+' '+known.value
      }catch(e){message.value=e.message}
    }
    onMounted(()=>read(${bytes.length}))
    `,
    `<main><p>{{ message }}</p><button @click="read(${bytes.length - 1})">Limit</button></main>`
  )
  await tick(ui)
  await tick(ui)
  assert.equal(ui.texts()[0], 'André ' + bytes.length + ' false')
  ui.click('Limit')
  await tick(ui)
  await tick(ui)
  assert.match(ui.texts()[0], /byte limit/)
})

test('preview distinguishes a wire length from a known body size on successive requests', async (t) => {
  const replies = [
    ['basic', { 'Content-Encoding': 'br', 'Content-Length': '8' }],
    ['cors', { 'Content-Length': '8' }],
    ['basic', { 'Content-Length': '3' }],
    ['cors', { 'Content-Encoding': 'identity', 'Content-Length': '3' }]
  ]
  t.mock.method(globalThis, 'fetch', async () => {
    const [type, headers] = replies.shift()
    return Object.defineProperty(new Response('abc', { headers }), 'type', { value: type })
  })
  const ui = await load(
    t,
    `
    const total=ref(0)
    async function read(){
      const response=await fetch('https://server.test/text',{
        maxBytes:3, onProgress:e=>{total.value=e.total}
      })
      const text=await response.text()
      message.value=text+' '+total.value
    }
    `,
    '<main><p>{{ message }}</p><button @click="read">Read</button></main>'
  )
  for (const total of [0, 0, 3, 3]) {
    ui.click('Read')
    await tick(ui)
    await tick(ui)
    assert.equal(ui.texts()[0], 'abc ' + total)
  }
  assert.equal(replies.length, 0)
})

test('awaited handlers, try/catch/finally, abort, timeout and stale browser completions', async (t) => {
  let pending
  t.mock.method(globalThis, 'fetch', (url) =>
    url.endsWith('slow')
      ? new Promise((r) => {
          pending = r
        })
      : Promise.resolve(new Response('done'))
  )
  const ui = await load(
    t,
    `
    const controller=new AbortController()
    const trace=ref('')
    async function read(path){
      const response=await fetch('http://server.test/'+path,{timeout:100,signal:controller.signal})
      message.value=await response.text()
    }
    const run=async(path)=>{
      try{await read(path);return}
      catch(e){message.value=e.name}
      finally{trace.value+='.'}
    }
    onMounted(()=>run('slow'))
    `,
    '<main><p>{{ message }}{{ trace }}</p><button @click="run(\'now\')">Go</button><button @click="run(\'slow\')">Wait</button><button @click="controller.abort()">Stop</button></main>'
  )
  await tick(ui)
  const late = pending
  await tick(ui, 101)
  assert.ok(ui.find('TimeoutError.'))
  ui.click('Go')
  await tick(ui)
  late(new Response('old'))
  await tick(ui)
  assert.ok(ui.find('done..'))
  ui.click('Wait')
  await tick(ui)
  ui.click('Stop')
  await tick(ui)
  assert.ok(ui.find('AbortError...'))
})
test('concurrent callbacks keep their arguments and locals across interleaved replies', async (t) => {
  const pending = new Map()
  t.mock.method(globalThis, 'fetch', (url) => new Promise((r) => pending.set(url.split('/').pop(), r)))
  const ui = await load(
    t,
    `
    async function add(id){
      let label='value'+id
      const response=await fetch('https://server.test/'+label)
      const bytes=new Uint8Array(await response.arrayBuffer())
      message.value+=label+'='+bytes[0]+';'
    }
    onMounted(()=>{add(1);add(2);add(3)})
  `
  )
  await tick(ui)
  assert.equal(pending.size, 3)
  for (const i of [3, 1, 2]) {
    pending.get('value' + i)(new Response(Uint8Array.of(i)))
    await tick(ui)
    await tick(ui)
  }
  assert.ok(ui.find('value3=3;value1=1;value2=2;'))
})
test('an empty ref list projects JSON fields and overwrites rows only after a complete conversion', async (t) => {
  const ui = await load(
    t,
    `
    const list=ref([])
    async function update(data){
      try{
        const result=JSON.parse(data)
        list.value=result.items
        message.value='loaded'
      }catch(e){message.value=e.message}
    }
    onMounted(()=>update('{"items":[{"name":"Cloud","url":"/first"},{"name":"Sky","url":"/last"}]}'))
    function fail(){update('{"items":[{"name":"No"},12]}')}
    `,
    '<main><p>{{message}}</p><div v-for="row in list">{{ row.name }} {{row.url}}</div><button @click="fail">Bad</button></main>'
  )
  assert.ok(ui.find('loaded'))
  assert.ok(ui.find('Cloud /first'))
  ui.click('Bad')
  assert.ok(ui.find('Expected JSON objects in this list'))
  assert.ok(ui.find('Sky /last'))
  assert.ok(ui.find('Cloud /first'))
})
test('malformed, oversized and reused response bodies are catchable', async (t) => {
  const items = ['{no}', 'abcdefg', 'abc', '[]', '{"n":1.5}']
  t.mock.method(globalThis, 'fetch', async () => new Response(items.shift()))
  const ui = await load(
    t,
    `
    const amount=ref(42)
    async function go(i){
      try{
        const r=await fetch('http://server.test/',{maxBytes:i===1?5:200})
        if(i===2){const a=await r.arrayBuffer();const b=await r.text()}
        const d=await r.json()
        if(i===3)throw new Error('Empty')
        amount.value=d.n
      }catch(err){message.value=err.message}
    }
    const round=ref(0)
    function next(){go(round.value);round.value++}
  `,
    '<main><p>{{message}}</p><p>{{amount}}</p><button @click="next">Run</button></main>'
  )
  for (const message of [/JSON/, /limit/, /consumed/, /Empty/, /integer/]) {
    ui.click('Run')
    await tick(ui)
    await tick(ui)
    assert.match(ui.texts()[0], message)
    assert.ok(ui.find('42'))
  }
})
test('request options are checked at the component location', async (t) => {
  for (const [what, re] of [
    ["{method:'TRACE'}", /literal method/],
    ["{headers:{Host:'other'}}", /Reserved/],
    ["{credentials:'include'}", /Unknown fetch option/],
    ["{body:'a'}", /cannot send/],
    ['{signal:true}', /controller.signal/],
    ["{headers:{'X\\n': 'bad'}}", /header name/]
  ]) {
    const dir = await scratch(t, app(`onMounted(async()=>{ await fetch('http://server.test/',${what}) })`))
    assert.throws(() => compile(dir), re)
  }
})
