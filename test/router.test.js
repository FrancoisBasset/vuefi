import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { once, EventEmitter } from 'node:events'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { compileForBuild } from '../src/compiler/index.js'
import { build } from '../src/build.js'
import { serve } from '../src/dev/server.js'
import { routeBridge } from '../src/dev/routes.js'
import { signal } from './loops.js'
import { example, root, scratch, preview, simulate, stringAt } from './support.js'

const shell = '<template><RouterView /></template>'
const page = (content, script = '') =>
  '<script setup>\n' + script + '\n</script><template><main>' + content + '</main></template>'
async function save(dir, file, content) {
  const name = path.join(dir, file)
  await fs.mkdir(path.dirname(name), { recursive: true })
  await fs.writeFile(name, content)
}
async function project(t, files, app = shell) {
  const dir = await scratch(t, app)
  for (const [file, source] of Object.entries(files))
    await save(dir, (file.startsWith('layouts/') ? '' : 'pages/') + file + '.vue', source)
  return dir
}
const check = (dir) => compileForBuild(dir, { check: true })
function url(ui) {
  return stringAt(ui.app.memory, ui.app.route_url())
}
function visit(ui, location, token = 0) {
  const { app } = ui
  const data = new Uint16Array(app.memory.buffer, app.route_buffer(), app.route_capacity())
  assert.ok(location.length < data.length)
  for (let i = 0; i < location.length; i++) data[i] = location.charCodeAt(i)
  data[location.length] = 0
  app.route_pop(token)
  assert.equal(ui.fault(), '')
}
function has(ui, ...texts) {
  for (const text of texts) assert.ok(ui.find(text), text + ' missing from ' + JSON.stringify(ui.texts()))
}

test('pages are opt-in and vuefi routes reports the exact production manifest', async (t) => {
  const dir = await project(t, {
    index: page('Home'),
    'people/[id]': page('Profile', "definePageMeta({name:'profile'})"),
    'people/new': page('New'),
    '[...path]': page('Not found'),
    'old/[id]': page('', "definePageMeta({redirect:'/people/:id'})")
  })
  const result = await check(dir)
  assert.deepEqual(
    result.routes.map((r) => r.path),
    ['/', '/people/new', '/old/:id', '/people/:id', '/:path(.*)*']
  )
  const { stdout } = await promisify(execFile)(process.execPath, [
    path.join(root, 'bin/vuefi.js'),
    'routes',
    dir
  ])
  assert.match(stdout, /\/people\/:id\s+profile\s+pages[/\\]people[/\\]\[id\]\.vue/)
  assert.match(stdout, /→ \/people\/:id/)
  assert.match(stdout, /5 routes detected/)
  await save(dir, 'App.vue', page('No router'))
  const basic = await check(dir)
  assert.deepEqual(basic.routes, [])
  assert.equal(basic.files.length, 1)
  assert.doesNotMatch(basic.body, /USE_ROUTER|routing\/|route_history/)
  const ui = await preview(dir)
  assert.equal(ui.app.route_url, undefined)
  has(ui, 'No router')
})

test('literal, required, optional and catch-all segments resolve in priority order', async (t) => {
  const dir = await project(t, {
    index: page('Home'),
    'people/new': page('New'),
    'people/[id]': page('<p>person {{route.params.id}}</p><p>{{route.name}}</p>', 'const route=useRoute()'),
    'docs/[[locale]]/about': page('locale={{r.params.locale}}', 'const r=useRoute()'),
    'shop/[[a]]/[[b]]': page('pick={{r.params.a}}/{{r.params.b}}', 'const r=useRoute()'),
    'old/[id]': page('', "definePageMeta({redirect:'/people/:id'})"),
    '[...path]': page('missing={{r.params.path}}', 'const r=useRoute()')
  })
  const ui = await preview(dir)
  for (const [target, text] of [
    ['/people/new', 'New'],
    ['/people/5', 'person 5'],
    ['/docs/fr/about', 'locale=fr'],
    ['/docs/about', 'locale='],
    ['/shop', 'pick=/'],
    ['/shop/a/b', 'pick=a/b'],
    ['/shop/a', 'pick=a/'],
    ['/unknown/path', 'missing=unknown/path'],
    ['/people/%61%2Fb', 'person a/b'],
    ['/old/909?tab=stats#info', 'person 909']
  ]) {
    visit(ui, target)
    has(ui, text)
  }
  assert.equal(url(ui), '/people/909?tab=stats#info')
  has(ui, 'people-id')
})

test('named locations preserve UTF-8, repeated query keys, encoded slashes, hashes and empty values', async (t) => {
  const dir = await project(t, {
    index: page(
      "<RouterLink id=\"a\" :to=\"{ name: 'item-id', params: { id: value }, query: { tag: ['un','a+b & b'], n: 9, f: false, q: '' }, hash: 'état' }\">Open</RouterLink>",
      "const value=ref('été / 1')"
    ),
    'item/[id]': page(
      "<p>{{ r.path }}</p><p>{{r.params.id}}</p><p>{{r.query.tag}}</p><p>{{r.queryAll('tag').join('|')}}</p><p>{{r.query.n}}/{{r.query.f}}/{{r.query.q}}</p><p>{{r.hash}}</p><p v-for=\"tag in r.queryAll('tag')\">{{tag}}</p>",
      "import {useRoute} from 'vue-router'\nconst r=useRoute()"
    )
  })
  const ui = await preview(dir)
  ui.tap('a')
  assert.equal(url(ui), '/item/%C3%A9t%C3%A9%20%2F%201?tag=un&tag=a%2Bb%20%26%20b&n=9&f=false&q=#%C3%A9tat')
  has(ui, 'été / 1', 'un', 'a+b & b', 'un|a+b & b', '9/false/', '#état')
  visit(ui, '/item/%F0%9F%98%80?tag=a+b&n=3&tag=2#x')
  has(ui, 'a b|2', '#x')
  assert.equal(url(ui), '/item/%F0%9F%98%80?tag=a%20b&n=3&tag=2#x')
  const good = url(ui)
  for (const bad of [
    '//host/test',
    'https://invalid',
    '/item/../parent',
    '/item/%C1%81',
    '/item/%00',
    '/item/%F4%BF%BF%BF',
    '/item/%E2',
    '/item/%ED%A0%80',
    '/item/?q=%',
    '/item/1?' + 'x=1&'.repeat(65),
    '/item/' + 'é'.repeat(220)
  ]) {
    visit(ui, bad)
    assert.equal(url(ui), good, bad)
  }
  visit(ui, '/no/match')
  has(ui, '404 - Page not found')
})

test('push, go, replace, back, reload, forward, history bounds and state outside the outlet', async (t) => {
  const dir = await project(
    t,
    {
      index: page('Home'),
      'a/[id]': page(
        '<p>{{ route.params.id }}={{ count }}</p><button id="inc" @click="count++">+</button>',
        'const route=useRoute()\nconst count=ref(0)'
      )
    },
    page(
      '<p>{{r.historyLength}}/{{r.canGoBack}}/{{r.canGoForward}}/{{changes}}</p>' +
        '<button id="go" @click="r.go(\'/a/10\')">go</button><button id="push" @click="r.push(\'/a/11\')">push</button>' +
        '<button id="replace" @click="r.replace({path:\'/a/12\',query:{x:1}})">replace</button>' +
        '<button id="back" @click="r.back()">back</button><button id="forward" @click="r.forward()">forward</button>' +
        '<button id="skip" @click="r.go(-2)">skip</button><button id="reload" @click="r.reload()">reload</button>' +
        '<RouterView/>',
      'const r=useRouter()\nconst changes=ref(0)\nr.afterEach(()=>changes++)'
    )
  )
  const ui = await preview(dir)
  has(ui, 'Home', '1/false/false/1')
  ui.tap('skip')
  ui.tap('back')
  ui.tap('go')
  ui.tap('inc')
  ui.tap('push')
  ui.tap('push')
  has(ui, '11=1', '3/true/false/3')
  ui.tap('replace')
  has(ui, '12=1', '3/true/false/4')
  assert.equal(url(ui), '/a/12?x=1')
  ui.tap('back')
  has(ui, '10=1', '3/true/true/5')
  ui.tap('forward')
  ui.tap('reload')
  has(ui, '12=0', '3/true/false/7')
  ui.tap('skip')
  has(ui, 'Home', '3/false/true/8')
  ui.tap('go')
  ui.tap('forward')
  has(ui, '10=0', '2/true/false/9')
  visit(ui, '/a/13')
  ui.app.route_delta(0)
  has(ui, '13=0', '3/true/false/11')
})

test('layout slots and nested outlets retain parent state and inherit metadata across siblings', async (t) => {
  const dir = await project(t, {
    'layouts/default': page('<button id="theme" @click="n++">layout {{n}}</button><slot/>', 'const n=ref(0)'),
    'layouts/wide': page('<p>Wide</p><slot/>'),
    index: page('Home'),
    'users/[id]': page(
      '<button id="parent" @click="n++">parent {{r.params.id}}={{n}}</button><RouterView/>',
      "definePageMeta({requiresAuth:true,title:'Account'})\nconst n=ref(0)\nconst r=useRoute()"
    ),
    'users/[id]/index': page('Profile {{r.params.id}}', 'const r=useRoute()'),
    'users/[id]/notes': page(
      'Notes {{r.params.id}} {{r.meta.title}} {{r.meta.requiresAuth}} {{r.meta.rank}}',
      "definePageMeta({title:'Journal',rank:4})\nconst r=useRoute()"
    ),
    settings: page('Settings', "definePageMeta({layout:'wide'})"),
    blank: page('No layout', 'definePageMeta({layout:false})')
  })
  const ui = await preview(dir)
  ui.tap('theme')
  visit(ui, '/users/1')
  ui.tap('parent')
  has(ui, 'layout 1', 'parent 1=1', 'Profile 1')
  visit(ui, '/users/2/notes')
  has(ui, 'layout 1', 'parent 2=1', 'Notes 2 Journal true 4')
  visit(ui, '/')
  has(ui, 'layout 1', 'Home')
  visit(ui, '/users/1/notes')
  has(ui, 'layout 1', 'parent 1=0')
  visit(ui, '/settings')
  has(ui, 'Wide', 'Settings')
  visit(ui, '/blank')
  assert.deepEqual(ui.texts(), ['No layout'])
  visit(ui, '/')
  has(ui, 'Home', 'layout 0')
})

test('global and page guards stop, redirect or allow before changing the cursor', async (t) => {
  const dir = await project(
    t,
    {
      index: page('Home'),
      login: page('Login'),
      vault: page('Secret', 'definePageMeta({ requiresAuth: true })'),
      'notes/[id]': page(
        '<button id="unlock" @click="locked=false">Note {{r.params.id}}</button>',
        "const locked=ref(true)\nconst r=useRoute()\nonBeforeRouteLeave(()=>!locked.value)\nonBeforeRouteUpdate((to,from)=>{if(to.params.id==='2')return false})"
      ),
      loop: "<script setup>definePageMeta({redirect:'/loop'})</script>",
      guarded: page('Guarded')
    },
    page(
      '<p>last={{after}}</p><p>{{router.error}}</p><RouterView/><button id="skip" @click="router.back()">back</button>',
      "const router=useRouter()\nconst after=ref('')\nrouter.beforeEach((to,from)=>{if(to.meta.requiresAuth)return {name:'login', query:{from:to.path}}; if(to.name==='guarded')return '/guarded'})\nrouter.afterEach((to,from)=>{after.value=from.path+'>'+to.fullPath})"
    )
  )
  const ui = await preview(dir)
  visit(ui, '/vault')
  assert.equal(url(ui), '/login?from=%2Fvault')
  has(ui, 'Login', 'last=/>/login?from=%2Fvault')
  visit(ui, '/notes/1')
  visit(ui, '/notes/2')
  assert.equal(url(ui), '/notes/1')
  ui.tap('skip')
  has(ui, 'Note 1')
  visit(ui, '/notes/3')
  has(ui, 'Note 3')
  ui.tap('unlock')
  ui.tap('skip')
  has(ui, 'Note 1')
  for (const path of ['/loop', '/guarded']) {
    visit(ui, path)
    assert.equal(url(ui), '/notes/1')
    has(ui, 'Route redirect loop')
  }
  visit(ui, '/')
  has(ui, 'Home')
  assert.equal(ui.fault(), '')
})

test('mount, watch, watchEffect, timers, unmount and reload follow the active page', async (t) => {
  const dir = await project(
    t,
    {
      index: page('Home'),
      'book/[id]': page(
        '<p>{{mounted}}:{{updates}}:{{ticks}}:{{latest}}</p>',
        "const r=useRoute()\nconst mounted=ref(0)\nconst updates=ref(0)\nconst ticks=ref(0)\nconst latest=ref('')\nonMounted(()=>mounted++)\nwatch(()=>r.params.id,()=>updates++)\nwatchEffect(()=>{latest.value=r.fullPath})\nsetInterval(()=>ticks++,100)\nonUnmounted(()=>uefi.copy('left '+r.params.id))"
      )
    },
    page('<RouterView/><input id="paste" v-model="result"/>', "const result=ref('')")
  )
  const ui = await preview(dir)
  const { app } = ui
  app.advance(100)
  visit(ui, '/book/4')
  has(ui, '1:0:0:/book/4')
  app.advance(100)
  visit(ui, '/book/5?lang=fr')
  has(ui, '1:1:1:/book/5?lang=fr')
  visit(ui, '/book/5?lang=en')
  has(ui, '1:1:1:/book/5?lang=en')
  visit(ui, '/')
  app.advance(100)
  ui.tap('paste')
  app.key_event(118, 2, 1)
  app.key_event(118, 2, 0)
  has(ui, 'left 5')
  visit(ui, '/book/9')
  has(ui, '1:0:0:/book/9')
  app.advance(100)
  app.route_delta(0)
  has(ui, '1:0:0:/book/9')
})

test('scroll restoration covers the document, nested scroll containers and fragments', async (t) => {
  const dir = await project(t, {
    index: page(
      '<div ref="pane" style="height:100px;overflow-y:auto"><div id="top" style="height:600px"/></div>' +
        '<div style="height:600px" id="space"/><button id="end">End</button>',
      'const pane=ref(null)'
    ),
    other: page('<p id="other">Other</p><div style="height:900px"/>')
  })
  const ui = await preview(dir, 400, 300)
  const start = ui.id('top').y
  const wheel = (x, y, n) => ui.app.pointer(x, y, 0, n)
  wheel(25, 45, -1)
  assert.ok(ui.id('top').y < start)
  wheel(50, 175, -2)
  const inner = ui.id('top').y,
    outer = ui.id('space').y
  assert.ok(outer < 100)
  visit(ui, '/other')
  assert.ok(ui.id('other').y >= 0)
  ui.app.route_delta(-1)
  assert.equal(ui.id('top').y, inner)
  assert.equal(ui.id('space').y, outer)
  visit(ui, '/other')
  visit(ui, '/#end')
  assert.ok(ui.id('end').y < 300)
})

test('RouterLink active classes, replace, mouse, keyboard and custom click cancellation', async (t) => {
  const dir = await project(
    t,
    { index: page('Home'), a: page('A'), 'a/show': page('Show') },
    page(
      '<RouterLink id="a" to="/a" active-class="bg-[#1a3344]" exact-active-class="text-white" class="px-6 py-3">To A</RouterLink>' +
        '<RouterLink id="b" class="p-3" to="/a/show?color=blue" replace>Show</RouterLink>' +
        '<RouterLink id="c" to="/" @click.prevent="n++">Cancel {{n}}</RouterLink>' +
        '<p>{{router.historyLength}}</p><RouterView/>',
      'const n=ref(0)\nconst router=useRouter()'
    ) + '<style>.router-link-exact-active{background-color:#bada55}</style>'
  )
  const ui = await preview(dir)
  const bg = (id) => {
    const box = ui.id(id)
    return ui.rgb[(box.y + 3) * 1280 + box.x + 3]
  }
  assert.ok(ui.id('a').focused)
  ui.app.key(13)
  assert.equal(url(ui), '/a')
  assert.equal(bg('a'), 0x1a3344)
  ui.tap('b')
  assert.equal(url(ui), '/a/show?color=blue')
  assert.equal(bg('a'), 0x1a3344)
  assert.equal(bg('b'), 0xbada55)
  ui.tap('c')
  has(ui, 'Cancel 1', '2')
  assert.equal(url(ui), '/a/show?color=blue')
  ui.app.route_delta(-1)
  assert.equal(url(ui), '/')
})

test('5,000 navigations reuse a fixed history ring and ignore out-of-range deltas', async (t) => {
  const dir = await project(t, { index: page('Home'), '[id]': page('{{r.params.id}}', 'const r=useRoute()') })
  const ui = await preview(dir, 160, 80)
  const { app } = ui
  const bytes = app.memory.buffer.byteLength
  for (let i = 1; i <= 5000; i++) {
    visit(ui, '/' + i)
    app.route_ack()
  }
  assert.equal(app.route_size(), 64)
  assert.equal(app.route_position(), 63)
  assert.equal(stringAt(app.memory, app.route_saved(0)), '/4937')
  assert.equal(app.memory.buffer.byteLength, bytes)
  app.route_delta(-63)
  has(ui, '4937')
  for (const delta of [-1, 64, -2147483648, 2147483647]) app.route_delta(delta)
  assert.equal(url(ui), '/4937')
  app.route_delta(60)
  has(ui, '4997')
  visit(ui, '/end')
  assert.equal(app.route_position(), 61)
  assert.equal(app.route_size(), 62)
  app.route_delta(1)
  has(ui, 'end')
  assert.equal(ui.fault(), '')
})

for (const name of ['fade', 'slide', 'scale', 'paper'])
  test(
    'out-in route transition ' + name + ' renders both phases and accepts queued navigation',
    async (t) => {
      const bg = (color) =>
        '<template><main style="background-color:' + color + ';height:120px">' + color + '</main></template>'
      const custom =
        name === 'paper'
          ? '<style>.paper-leave-to,.paper-enter-from{background-color:#e4eed0;opacity:0.3}</style>'
          : ''
      const dir = await project(
        t,
        { index: bg('#d04010'), b: bg('#1050d0'), 'b/[id]': page('Other') },
        '<template><Transition name="' +
          name +
          '" mode="out-in" duration="120"><RouterView /></Transition></template>' +
          custom
      )
      const ui = await preview(dir, 320, 240)
      const { app } = ui
      const color = () => ui.rgb[50 * 320 + 65]
      assert.equal(color(), 0xd04010)
      visit(ui, '/b')
      assert.equal(url(ui), '/')
      app.advance(60)
      assert.notEqual(color(), 0xd04010)
      assert.notEqual(color(), 0x1050d0)
      app.advance(60)
      assert.equal(url(ui), '/b')
      has(ui, '#1050d0')
      app.advance(60)
      if (!custom) assert.notEqual(color(), 0x1050d0)
      app.advance(60)
      assert.equal(color(), 0x1050d0)
      visit(ui, '/b/1')
      visit(ui, '/b/2')
      app.advance(120)
      assert.equal(url(ui), '/b/1')
      app.advance(120)
      assert.equal(url(ui), '/b/2')
      assert.equal(ui.fault(), '')
    }
  )

test('leaving a page releases its pending HTTP channel and stale response token', async (t) => {
  const file = page(
    '<p>{{label}}</p>',
    "const route=useRoute()\nconst label=ref('loading')\nasync function load(){const res=await fetch('https://example.org/books/'+route.params.id); label.value=await res.text()}\nonMounted(load)\nwatch(()=>route.fullPath,load)"
  )
  const ui = await preview(await project(t, { index: page('Home'), 'books/[id]': file }))
  const { app } = ui
  function channel() {
    app.advance(20)
    const result = []
    for (let i = 0; app.web_pending(i) >= 0; i++) {
      const token = app.web_pending(i)
      if (token) result.push([i, token])
    }
    return result
  }
  visit(ui, '/books/4')
  const first = channel()
  assert.equal(first.length, 1)
  visit(ui, '/books/5')
  const second = channel()
  assert.equal(second.length, 1)
  assert.notDeepEqual(first, second)
  app.web_input(...first[0], 0, 3)
  assert.deepEqual(channel(), second)
  has(ui, 'loading')
  visit(ui, '/books/5?lang=fr')
  const filtered = channel()
  assert.equal(filtered.length, 1)
  assert.notDeepEqual(filtered, second)
  visit(ui, '/')
  assert.deepEqual(channel(), [])
  app.web_input(...second[0], 0, 3)
  app.advance(500)
  has(ui, 'Home')
  assert.equal(ui.fault(), '')
})

test('invalid routes fail at the source, without generating broken native code', async (t) => {
  const plain = page('Index')
  for (const [files, message, app] of [
    [{}, /Add pages\/index.vue/],
    [{ 'a/[id]': plain, 'a/[other]': plain }, /Ambiguous route/],
    [{ 'a/[id]': plain, 'a/[[id]]': plain }, /Duplicate route name/],
    [{ 'a/[id]/[id]': plain }, /distinct name/],
    [{ 'a/[...rest]/b': plain }, /final segment/],
    [{ 'a/[wrong': plain }, /static file name/],
    [{ index: page('Test', "definePageMeta({layout:'absent'})") }, /Missing layouts\/absent/],
    [{ index: plain, 'layouts/default': plain }, /slot/i],
    [{ index: page('Test', "definePageMeta({redirect:'https://example.org'})") }, /internal path/],
    [{ index: page('Test', 'definePageMeta({title: getTitle()})') }, /literal strings/],
    [
      { index: page('Test', 'definePageMeta({level: 3})'), b: page('B', "definePageMeta({level:'3'})") },
      /same type/
    ],
    [{ index: page('<RouterView/>') }, /child page/],
    [{ index: page('<RouterLink to="https://example.org"/>') }, /internal path/],
    [{ index: page('<RouterLink to="/a/%EF"/>') }, /UTF-8/],
    [{ index: page('<RouterLink to="/a/.."/>') }, /Dot segments/],
    [{ index: page('', "definePageMeta({redirect:'/notes/:oops'})") }, /Unknown redirect parameter/],
    [{ index: page('Test', "definePageMeta({redirect:'/about'})") }, /never mounts/],
    [{ index: page('<RouterLink :to="{name:\'other\'}"/>') }, /Unknown route name/],
    [{ index: page('<RouterLink :to="{name:\'a-id\'}"/>'), 'a/[id]': plain }, /requires params.id/],
    [
      { index: page('<RouterLink :to="{name:\'a-id\',params:{foo:3}}"/>'), 'a/[id]': plain },
      /Unknown parameter/
    ],
    [{ index: plain }, /one main/, page('<RouterView/><RouterView/>')],
    [
      { index: plain },
      /synchronous/,
      page('<RouterView/>', 'const router=useRouter()\nrouter.beforeEach(async ()=>true)')
    ],
    [{ index: plain }, /out-in/, page('<Transition mode="in-out"><RouterView/></Transition>')],
    [{ index: plain }, /Add <RouterView/, page('a', 'const router=useRouter()')]
  ]) {
    const dir = await project(t, files, app)
    await assert.rejects(async () => check(dir), message)
  }
})

// Deliberately separate host-side traversal and the native commit. Real
// browsers deliver popstate followed by hashchange after history.go().
function browser(hash) {
  const host = new EventTarget()
  const stack = [{ hash }]
  let pos = 0
  host.performance = { timeOrigin: 1 }
  host.location = { hash }
  host.history = {
    get state() {
      return stack[pos].data
    },
    get length() {
      return stack.length
    },
    replaceState(data, unused, hash) {
      stack[pos] = { hash, data }
      host.location.hash = hash
    },
    pushState(data, unused, hash) {
      pos++
      stack.length = pos
      this.replaceState(data, unused, hash)
    },
    go(delta) {
      assert.ok(stack[pos + delta], 'unexpected browser traversal ' + delta + ' from ' + pos)
      queueMicrotask(() => {
        pos += delta
        host.location.hash = stack[pos].hash
        host.dispatchEvent(new Event('popstate'))
        host.dispatchEvent(new Event('hashchange'))
      })
    }
  }
  return host
}
test('a reload or an older browser entry can cross the edge of the native history', async (t) => {
  const dir = await project(t, { index: page('Home'), '[id]': page('Item') })
  const { data } = await build(dir, { preview: true })
  const host = browser('#/')
  const state = (position) => ({ vuefi: { session: 0, token: position + 1, position } })
  host.history.replaceState(state(0), '', '#/')
  host.history.pushState(state(1), '', '#/first')
  host.history.pushState(state(2), '', '#/second')
  const app = (await WebAssembly.instantiate(data)).instance.exports
  const bridge = routeBridge(
    host,
    () => app,
    () => bridge.sync()
  )
  const settle = () => new Promise((resolve) => setImmediate(resolve))
  bridge.prepare()
  app.init(320, 200)
  bridge.sync()
  host.history.go(-1)
  await settle()
  assert.equal(url({ app }), '/first')
  assert.equal(app.route_position(), 0)
  app.route_delta(1)
  bridge.sync()
  await settle()
  assert.equal(host.location.hash, '#/second')
  for (let i = 3; i < 69; i++) {
    host.history.pushState(null, '', '#/' + i)
    host.dispatchEvent(new Event('hashchange'))
  }
  assert.equal(app.route_size(), 64)
  host.history.go(-63)
  await settle()
  assert.equal(url({ app }), '/5')
  host.history.go(-1)
  await settle()
  assert.equal(url({ app }), '/4')
  assert.equal(app.route_position(), 0)
  assert.equal(app.route_size(), 64)
  app.route_delta(1)
  bridge.sync()
  await settle()
  assert.equal(host.location.hash, '#/5')
})

test('hash preview, native back, cancelled browser traversal and reload share one history', async (t) => {
  const dir = await project(
    t,
    {
      index: page('Home'),
      'item/[id]': page('Item'),
      locked: page('Locked', 'onBeforeRouteLeave(()=>false)')
    },
    page('<RouterView/><button @click="router.push(\'/\')">Return</button>', 'const router=useRouter()')
  )
  const { data } = await build(dir, { preview: true })
  const host = browser('#/item/5?q=%C3%A9#pic')
  let app
  const bridge = routeBridge(
    host,
    () => app,
    () => bridge.sync()
  )
  const start = async () => {
    bridge.save()
    app = (await WebAssembly.instantiate(data)).instance.exports
    bridge.prepare()
    app.init(320, 200)
    bridge.restore()
    bridge.sync()
  }
  const settle = () => new Promise((resolve) => setImmediate(resolve))
  await start()
  assert.equal(url({ app }), '/item/5?q=%C3%A9#pic')
  app.key(13)
  bridge.sync()
  assert.equal(host.location.hash, '#/')
  assert.equal(host.history.length, 2)
  await start()
  assert.equal(app.route_size(), 2)
  app.route_delta(-1)
  bridge.sync()
  await settle()
  assert.equal(host.location.hash, '#/item/5?q=%C3%A9#pic')
  assert.equal(app.route_position(), 0)
  host.history.go(1)
  await settle()
  assert.equal(url({ app }), '/')
  assert.equal(app.route_size(), 2)
  host.history.pushState(null, '', '#/locked')
  host.dispatchEvent(new Event('hashchange'))
  assert.equal(url({ app }), '/locked')
  host.history.go(-1)
  await settle()
  assert.equal(host.location.hash, '#/locked')
  assert.equal(app.route_position(), 2)
  assert.equal(host.history.length, 3)
  host.history.pushState(null, '', '#/blocked')
  host.dispatchEvent(new Event('hashchange'))
  await settle()
  assert.equal(host.location.hash, '#/locked')
  assert.equal(host.history.state.vuefi.position, 2)
  host.history.go(-1)
  await settle()
  assert.equal(host.location.hash, '#/locked')
})

test('dev rebuilds the native route table when pages appear and disappear', { timeout: 80000 }, async (t) => {
  const dir = await project(t, { index: page('Welcome') })
  const events = new EventEmitter()
  const ready = () => once(events, 'ready', { signal: AbortSignal.timeout(24000) })
  const done = ready()
  const server = await serve(dir, {
    port: 0,
    report(r) {
      if (r.phase === 'ready') events.emit('ready', r)
      if (r.phase === 'error') events.emit('error', new Error(r.message))
    }
  })
  t.after(() => server.close())
  assert.match(await (await fetch(server.url + '/routes.js')).text(), /export function routeBridge/)
  async function load([r], text) {
    const res = await fetch(server.url + '/app.wasm?v=' + r.revision)
    assert.equal(res.status, 200)
    const ui = await simulate(await res.arrayBuffer(), 320, 200)
    visit(ui, '/fresh')
    has(ui, text)
  }
  await load(await done, '404 - Page not found')
  const added = ready()
  await save(dir, 'pages/fresh.vue', page('New page'))
  await load(await added, 'New page')
  const removed = ready()
  await fs.unlink(path.join(dir, 'pages/fresh.vue'))
  await load(await removed, '404 - Page not found')
})

test('native Alt+Arrow shortcuts and USB side buttons traverse without clicks or auto-repeat', async (t) => {
  const dir = await project(t, { index: page('Home'), a: page('A'), b: page('B') })
  const ui = await preview(dir)
  const { app } = ui
  visit(ui, '/a')
  visit(ui, '/b')
  app.key_event(65538, 4, 1)
  app.key_event(65538, 4, 2)
  app.key_event(65538, 4, 0)
  assert.equal(url(ui), '/a')
  app.pointer_input(40, 40, 6, 0, 0, 0)
  assert.equal(url(ui), '/')
  app.pointer_input(40, 40, 7, 0, 0, 0)
  assert.equal(url(ui), '/a')
  app.key_event(65539, 4, 1)
  app.key_event(65539, 4, 0)
  assert.equal(url(ui), '/b')
})

test('Waypost starter creates an editable, offline routed project, including bracketed page names', async (t) => {
  const dir = await scratch(t)
  const cli = path.join(root, 'bin/vuefi.js')
  const { stdout } = await promisify(execFile)(
    process.execPath,
    [cli, 'new', 'atlas', '-t', 'router', '-y'],
    { cwd: dir }
  )
  assert.match(stdout, /vuefi routes/)
  const app = path.join(dir, 'atlas')
  const file = 'pages/trails/[id].vue'
  assert.equal(
    await fs.readFile(path.join(app, file), 'utf8'),
    await fs.readFile(path.join(example('router'), file), 'utf8')
  )
  const ui = await preview(app, 640, 480)
  for (const name of ['ridge', 'lake', 'pines']) {
    const box = ui.id(name)
    assert.ok(box.x >= 0 && box.x + box.w <= 640 && box.y + box.h <= 480)
  }
  ui.tap('ridge')
  assert.equal(url(ui), '/trails/ridge?view=notes')
  ui.tap('profile')
  has(ui, '+ 420 m')
  ui.tap('next')
  has(ui, 'Mirror Lake')
  ui.tap('back')
  has(ui, '+ 420 m')
  ui.tap('back')
  has(ui, 'Where to next?')
  assert.ok(ui.id('back').disabled)
  visit(ui, '/trails/unknown')
  has(ui, 'Off the map')
})

test('declarative redirects interpolate parameters and preserve or replace each URL part independently', async (t) => {
  const dir = await project(t, {
    index: page('Home'),
    'old/[[id]]': "<script setup>definePageMeta({redirect:'/articles/:id#top'})</script>",
    'before/[id]': "<script setup>definePageMeta({redirect:'/articles/:id?lang=en'})</script>",
    'articles/[[id]]': page('<RouterLink id="more" :to="{hash:\'references\'}">More</RouterLink>')
  })
  const ui = await preview(dir)
  visit(ui, '/old?lang=fr#previous')
  assert.equal(url(ui), '/articles?lang=fr#top')
  visit(ui, '/old/a%2Fb?lang=fr&tag=b#previous')
  assert.equal(url(ui), '/articles/a%2Fb?lang=fr&tag=b#top')
  ui.tap('more')
  assert.equal(url(ui), '/articles/a%2Fb?lang=fr&tag=b#references')
  visit(ui, '/before/5?lang=fr#section')
  assert.equal(url(ui), '/articles/5?lang=en#section')
})

test('child navigation retains the layout request, leaving its layout releases it', async (t) => {
  const dir = await project(t, {
    index: page('Home'),
    a: page('A'),
    blank: page('No layout', 'definePageMeta({layout:false})'),
    'layouts/default': page(
      '<slot/>',
      "async function load(){await fetch('https://example.org/layout')}\nonMounted(load)"
    )
  })
  const ui = await preview(dir)
  const { app } = ui
  app.advance(20)
  const token = app.web_pending(0)
  assert.ok(token > 0)
  visit(ui, '/a')
  app.advance(20)
  assert.equal(app.web_pending(0), token)
  visit(ui, '/blank')
  app.advance(20)
  assert.equal(app.web_pending(0), 0)
})

test('a looping audio player detaches on departure and starts afresh on back', async (t) => {
  const dir = await project(t, { index: page('Home'), play: page('<audio src="./test.wav" loop autoplay/>') })
  await save(dir, 'pages/test.wav', signal())
  const ui = await preview(dir)
  const { app } = ui
  assert.equal(app.pcm(32, 0), 0)
  visit(ui, '/play')
  assert.ok(app.pcm(32, 0))
  visit(ui, '/')
  assert.equal(app.pcm(32, 0), 0)
  app.route_delta(-1)
  assert.ok(app.pcm(32, 0))
})

test('a conditionally removed outlet disposes its child and remounts on the same URL', async (t) => {
  const dir = await project(
    t,
    {
      index: page(
        '<p>Online</p>',
        "async function load(){await fetch('https://example.org/item')}\nonMounted(load)\nonUnmounted(()=>{if(true)return})"
      ),
      'layouts/default': page('<slot/>')
    },
    page(
      '<button id="toggle" @click="shown=!shown">Show</button><RouterView v-if="shown"/>',
      'const shown=ref(true)'
    )
  )
  const ui = await preview(dir)
  const { app } = ui
  app.advance(15)
  const token = app.web_pending(0)
  assert.ok(token > 0)
  ui.tap('toggle')
  app.advance(15)
  assert.equal(app.web_pending(0), 0)
  assert.equal(ui.find('Online'), undefined)
  ui.tap('toggle')
  has(ui, 'Online')
  app.advance(15)
  assert.ok(app.web_pending(0) > 0)
  assert.notEqual(app.web_pending(0), token)
})

test('a cycle of mount hooks stops across transition frames and remains recoverable', async (t) => {
  const bouncing = (next) =>
    page('Bounce', "const router=useRouter()\nonMounted(()=>router.replace('" + next + "'))")
  const dir = await project(
    t,
    { index: page('Home'), a: bouncing('/b'), b: bouncing('/a') },
    page(
      '<Transition duration="8"><RouterView/></Transition><p>{{router.error}}</p>',
      'const router=useRouter()'
    )
  )
  const ui = await preview(dir, 320, 200)
  visit(ui, '/a')
  for (let i = 0; i < 48; i++) ui.app.advance(8)
  has(ui, 'Navigation cycle')
  visit(ui, '/')
  ui.app.advance(8)
  ui.app.advance(8)
  has(ui, 'Home')
  assert.equal(ui.fault(), '')
})

test('links on keyed rows retain their parameters and typed query after reordering', async (t) => {
  const dir = await project(
    t,
    {
      index: page(
        '<button id="swap" @click="flipped=!flipped">Reverse</button>' +
          '<router-link v-for="i in 3" :key="i" :id="\'item\'+i" :to="{ name: \'item-id\', params: {id: flipped ? 4-i : i}, query: { reverse: flipped } }">Go {{i}}</router-link>',
        'const flipped=ref(false)'
      ),
      'item/[id]': page('{{r.params.id}} / {{r.query.reverse}}', 'const r=useRoute()')
    },
    '<template><router-view/></template>'
  )
  const ui = await preview(dir)
  ui.tap('swap')
  ui.tap('item1')
  assert.equal(url(ui), '/item/3?reverse=true')
  has(ui, '3 / true')
})
