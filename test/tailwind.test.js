import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { once, EventEmitter } from 'node:events'
import { createRequire } from 'node:module'
import { PNG } from 'pngjs'
import { compile, compileForBuild } from '../src/compiler/index.js'
import { build, check } from '../src/build.js'
import { serve } from '../src/dev/server.js'
import { applyStyles } from '../src/dev/state.js'
import { parseColor } from '../src/compiler/colors.js'
import { example, preview, scratch, simulate } from './support.js'

const save = (dir, file, text) => fs.writeFile(path.join(dir, file), text)
const config = (dir, tailwind) => save(dir, 'vuefi.config.json', JSON.stringify({ tailwind }))
const pixel = (ui, width, x, y) => ui.rgb[y * width + x]
function at(ui, width, id, dx = 3, dy = 3) {
  const n = ui.id(id)
  return pixel(ui, width, n.x + dx, n.y + dy)
}

test('Tailwind is opt-out, respects local classes and adds no Preflight or runtime parser', async (t) => {
  const dir = await scratch(
    t,
    '<template><main class="container"><p>Hello</p><button>Play</button></main></template><style>.container{padding:10px}</style>'
  )
  const enabled = await compileForBuild(dir, { check: true })
  await config(dir, false)
  const classic = compile(dir, { check: true })
  assert.equal(enabled.body, classic.body)
  await save(
    dir,
    'App.vue',
    '<template><main class="p-0 bg-slate-950 text-white"><h1>Hi</h1></main></template>'
  )
  const off = compile(dir, { check: true })
  assert.doesNotMatch(off.body, /s.bg=132632;/)
  await config(dir, true)
  const host = compile(dir, { check: true })
  const cli = await compileForBuild(dir, { check: true })
  assert.equal(host.body, cli.body)
  assert.match(cli.body, /s.bg=132632;/)
  assert.doesNotMatch(cli.body, /bg-slate|tailwind|oklch|--color-/i)
  const ui = await preview(dir, 360, 240)
  assert.equal(ui.find('Hi').x, 0)
  assert.equal(ui.find('Hi').h, 40)
  assert.equal(ui.rgb[0], 0x020618)
  await config(dir, 'off')
  await assert.rejects(check(dir), /tailwind to true or false/)
  await config(dir, false)
  await save(dir, 'App.vue', '<template><p>Hi</p></template><style>p{@apply p-4}</style>')
  await assert.rejects(check(dir), /Enable tailwind/)
})

test('companion applications inherit the project option and can override it locally', async (t) => {
  const dir = await scratch(t, '<template><p>Home</p></template>')
  const child = path.join(dir, 'apps', 'Tools')
  await fs.mkdir(child, { recursive: true })
  await save(child, 'App.vue', '<template><p class="bg-not-a-color">Tools</p></template>')
  await config(dir, false)
  assert.equal((await check(dir)).files, 3) // Two components and the project config.
  assert.equal((await build(dir)).outputs.length, 1)
  await config(child, true)
  await assert.rejects(check(dir), /Tools.*App.vue:1:.*bg-not-a-color/)
})

test('every color in the installed Tailwind theme compiles for surfaces, labels and borders', async (t) => {
  const dir = await scratch(t)
  const theme = await fs.readFile(createRequire(import.meta.url).resolve('tailwindcss/theme.css'), 'utf8')
  const colors = [...theme.matchAll(/^\s*--color-([\w-]+):\s*([^;]+);/gm)]
  assert.ok(colors.length >= 288)
  const tiles = colors.map(([, name]) => `<p class="bg-${name} text-${name} border-${name}">Sample</p>`)
  await save(dir, 'App.vue', '<template><main>' + tiles.join('') + '</main></template>')
  const { body } = await compileForBuild(dir, { check: true })
  for (const [, name, raw] of colors) {
    const rgb = parseColor(raw, assert.fail) & 0xffffff
    for (const key of ['bg', 'color', 'stroke'])
      assert.ok(body.includes(`s.${key}=${rgb};`), key + '-' + name)
  }
  assert.equal(parseColor('oklch(98.5% 0 none)', assert.fail), 0xfffafafa)
  assert.equal(parseColor('oklch(14.5% 0 none)', assert.fail), 0xff0a0a0a)
})

test('official palette, arbitrary values, slash opacity and theme color conversion', async (t) => {
  assert.equal(parseColor('oklch(100% 0 0 / 50%)', assert.fail), 0x80ffffff)
  assert.equal(parseColor('color-mix(in oklab, #ff000080 50%, transparent)', assert.fail), 0x40ff0000)
  const ui = await preview(
    await scratch(
      t,
      `<template>
        <main class="p-0 gap-0 bg-white">
          <div id="red" class="h-4 bg-red-500" />
          <div id="mix" class="h-4 bg-black/50" />
          <div id="a" class="bg-[#1a2b3c] w-[123px] h-[19px]" />
          <div id="var" style="background: var(--color-blue-500); height: 12px" />
          <div id="current" class="text-emerald-500 bg-current h-3" />
        </main>
      </template>`
    ),
    400,
    240
  )
  assert.equal(at(ui, 400, 'red'), 0xfb2c36)
  assert.equal(at(ui, 400, 'mix'), 0x7f7f7f)
  assert.equal(at(ui, 400, 'a'), 0x1a2b3c)
  assert.equal(ui.id('a').w, 123)
  assert.equal(ui.id('a').h, 19)
  assert.equal(at(ui, 400, 'var'), 0x2b7fff)
  assert.equal(at(ui, 400, 'current'), 0x00bc7d)
})

test('responsive grid, spans, custom breakpoints, fractions and negative offsets resolve per screen', async (t) => {
  const dir = await scratch(
    t,
    `<template>
      <main class="p-4 gap-3">
        <section class="grid grid-cols-2 md:grid-cols-4 gap-4">
          <div id="first" class="h-6 col-span-2 bg-black" />
          <div id="last" class="h-6 bg-red-500" />
        </section>
        <div id="bar" class="h-4 w-1/2 -ml-2 bg-black max-md:bg-white wide:bg-[#123456] 2xl:bg-[#ff1100]" />
      </main>
    </template>
    <style>
    @theme {
      --breakpoint-wide: 64rem;
    }
    </style>`
  )
  const { data } = await build(dir, { preview: true })
  for (const width of [640, 767, 768, 1024, 1536]) {
    const ui = await simulate(data, width, 300)
    const first = ui.id('first'),
      last = ui.id('last'),
      bar = ui.id('bar')
    assert.equal(first.x, 16)
    assert.equal(last.y - first.y, width < 768 ? 40 : 0)
    assert.equal(first.w, width < 768 ? width - 32 : (width - 48) / 2)
    assert.equal(bar.x, 8)
    assert.equal(bar.w, Math.floor((width - 32) / 2))
    assert.equal(
      at(ui, width, 'bar'),
      width < 768 ? 0xffffff : width < 1024 ? 0 : width < 1536 ? 0x123456 : 0xff1100
    )
  }
})

test('ch lengths follow the selected font before responsive overrides, even on an empty box', async (t) => {
  const dir = await scratch(
    t,
    `<script setup>
    const large = ref(false)
    </script>
    <template>
      <main class="p-0">
        <button id="swap" @click="large = !large">Resize</button>
        <div
          id="prose"
          class="max-w-prose w-full font-mono h-6 bg-neutral-50"
          :class="large ? 'text-xl' : 'text-base'"
        />
        <div id="spot" class="w-[8.5ch] xl:w-12 h-4 font-mono text-xl bg-neutral-900/90" />
      </main>
    </template>`
  )
  const { data } = await build(dir, { preview: true })
  const ui = await simulate(data, 1152, 260)
  // The native monospace advance is 13 px at 16 px and 16 px at 20 px.
  assert.equal(ui.id('prose').w, 65 * 13)
  assert.equal(at(ui, 1152, 'prose'), 0xfafafa)
  ui.tap('swap')
  assert.equal(ui.id('prose').w, 65 * 16)
  assert.equal(ui.id('spot').w, 8.5 * 16)
  assert.equal((await simulate(data, 1280, 260)).id('spot').w, 48)
})

test('class extraction follows individual reactive fields, list insertions and legitimate value keys', async (t) => {
  const dir = await scratch(
    t,
    `<script setup>
    const state = reactive({ title: 'bg-invalid-caption', tone: 'bg-blue-500' })
    const rows = ref([{ name: 'First', value: 'bg-white' }])
    function swap() {
      state.title = 'bg-still-a-caption'
      state.tone = 'bg-red-500'
      rows.value[0].value = 'bg-blue-500'
      rows.value.push({ name: 'Next', value: 'bg-emerald-500' })
    }
    </script>
    <template>
      <main class="p-3">
        <button id="swap" @click="swap">Change</button>
        <div id="state" class="h-6" :class="state.tone" />
        <p v-for="row in rows" :key="row.name" class="p-4" :class="row.value">{{ row.name }}</p>
        <p>{{ state.title }}</p>
      </main>
    </template>`
  )
  const ui = await preview(dir, 400, 320)
  const cell = (name) => {
    const box = ui.find(name)
    return pixel(ui, 400, box.x + 2, box.y + 2)
  }
  assert.equal(at(ui, 400, 'state'), 0x2b7fff)
  assert.equal(cell('First'), 0xffffff)
  ui.tap('swap')
  assert.equal(at(ui, 400, 'state'), 0xfb2c36)
  assert.equal(cell('First'), 0x2b7fff)
  assert.equal(cell('Next'), 0x00bc7d)
  assert.ok(ui.find('bg-still-a-caption'))
})

test('gradient opacity, repeated bitmaps, inline grids and decorated labels preserve pixel geometry', async (t) => {
  const dir = await scratch(
    t,
    `<template>
      <main class="p-4 gap-5">
        <div id="fade" class="h-6 w-24 bg-linear-to-r from-[#ff0000]/50 to-[#0000ff]/50" />
        <div id="tiles" class="bg-[url('./tile.png')] bg-auto bg-left-top bg-repeat-x h-4 w-16" />
        <section id="pair" class="inline-grid grid-cols-2 w-24 gap-2">
          <div id="l" class="h-4 bg-black" />
          <div id="r" class="h-4 bg-black" />
        </section>
        <p id="label" class="text-black underline decoration-2 decoration-[#ff0000] underline-offset-4">
          Test
        </p>
      </main>
    </template>`
  )
  const png = new PNG({ width: 2, height: 1 })
  png.data.writeUInt32BE(0x123456ff)
  png.data.writeUInt32BE(0x789abcff, 4)
  await save(dir, 'tile.png', PNG.sync.write(png))
  const ui = await preview(dir, 400, 240)
  assert.equal(at(ui, 400, 'fade', 0, 10), 0xff7f7f)
  assert.equal(at(ui, 400, 'fade', 95, 10), 0x7f7fff)
  assert.equal(at(ui, 400, 'tiles', 18, 0), 0x123456)
  assert.equal(at(ui, 400, 'tiles', 19, 0), 0x789abc)
  assert.equal(at(ui, 400, 'tiles', 19, 1), 0xffffff)
  assert.equal(ui.id('r').x - ui.id('l').x, 52)
  assert.equal(ui.id('r').y, ui.id('l').y)
  const { x, y } = ui.id('label')
  const rows = Array.from({ length: 36 }, (_, i) => pixel(ui, 400, x + 3, y + i))
  assert.equal(rows.filter((c) => c === 0xff0000).length, 2)
})

test('reactive arrays, objects, computed values, assignments, dark and v-for record fields', async (t) => {
  const ui = await preview(
    await scratch(
      t,
      `<script setup>
      const on = ref(false)
      const tone = computed(() => (on.value ? 'bg-red-500' : 'bg-blue-500'))
      const other = ref('bg-black')
      const rows = reactive([
        { label: 'Alpha', tone: 'bg-[#123456]' },
        { label: 'Beta', tone: 'bg-[#abcdef]' }
      ])
      function flip() {
        on.value = !on.value
        other.value = 'bg-emerald-500'
      }
      </script>
      <template>
        <main :class="[{ dark: on }, on ? 'p-6' : 'p-2']">
          <button id="flip" @click="flip">Flip</button>
          <div id="tone" class="h-5" :class="tone" />
          <div id="other" :class="[other,'h-5',on &amp;&amp; 'w-12']" />
          <div id="mode" class="h-5 bg-white dark:bg-slate-950" />
          <p v-for="row in rows" :key="row.label" class="p-2" :class="row.tone">{{ row.label }}</p>
        </main>
      </template>`
    ),
    440,
    360
  )
  assert.equal(at(ui, 440, 'tone'), 0x2b7fff)
  assert.equal(at(ui, 440, 'other'), 0)
  assert.equal(at(ui, 440, 'mode'), 0xffffff)
  for (const [name, rgb] of [
    ['Alpha', 0x123456],
    ['Beta', 0xabcdef]
  ]) {
    const row = ui.find(name)
    assert.equal(pixel(ui, 440, row.x + 1, row.y + 1), rgb)
  }
  ui.tap('flip')
  assert.equal(at(ui, 440, 'tone'), 0xfb2c36)
  assert.equal(ui.id('tone').x, 24)
  assert.equal(ui.id('other').w, 48)
  assert.equal(at(ui, 440, 'other'), 0x00bc7d)
  assert.equal(at(ui, 440, 'mode'), 0x020618)
})

test('group, peer, arbitrary descendants, state changes and a custom theme variant', async (t) => {
  const ui = await preview(
    await scratch(
      t,
      `<template>
        <main class="night [&_.child]:h-6">
          <section class="group/row p-3">
            <div id="item" class="child bg-white group-hover/row:bg-blue-500" />
          </section>
          <input id="toggle" type="checkbox" class="peer" />
          <div id="status" class="child bg-white peer-checked:bg-red-500" />
          <div id="custom" class="child night:bg-slate-950" />
        </main>
      </template>
      <style>
      @custom-variant night (&:where(.night,.night *));
      </style>`
    ),
    400,
    280
  )
  assert.equal(ui.id('item').h, 24)
  assert.equal(at(ui, 400, 'custom'), 0x020618)
  assert.equal(at(ui, 400, 'item'), 0xffffff)
  ui.app.pointer(18, 18, 0)
  assert.equal(at(ui, 400, 'item'), 0x2b7fff)
  assert.equal(at(ui, 400, 'status'), 0xffffff)
  ui.tap('toggle')
  assert.equal(at(ui, 400, 'status'), 0xfb2c36)
  assert.equal(at(ui, 400, 'item'), 0xffffff)
})

test('shared theme, custom utility, @apply variants, explicit CSS priority and important modifier', async (t) => {
  const dir = await scratch(
    t,
    `<script setup>
    import Chip from './Chip.vue'
    </script>
    <template>
      <main class="p-0">
        <Chip />
        <div id="local" class="bg-white h-3" />
        <div id="force" class="bg-red-500! h-3" />
      </main>
    </template>
    <style>
    @theme {
      --color-fjord: #123456;
      --spacing: 5px;
    }
    @utility tile {
      @apply p-2 bg-fjord;
    }
    #local,
    #force {
      background-color: #223344;
    }
    </style>`
  )
  await save(
    dir,
    'Chip.vue',
    `<template>
      <div id="chip" class="tile"><p id="inside" class="part">Test</p></div>
    </template>
    <style scoped>
    .part {
      height: 28px;
      @apply bg-black px-2 hover:bg-blue-500;
      padding-left: 7px;
    }
    </style>`
  )
  const ui = await preview(dir, 400, 240)
  assert.equal(ui.id('inside').x, 10)
  assert.equal(at(ui, 400, 'chip'), 0x123456)
  assert.equal(at(ui, 400, 'inside'), 0)
  assert.equal(at(ui, 400, 'local'), 0x223344)
  assert.equal(at(ui, 400, 'force'), 0xfb2c36)
  ui.app.pointer(12, 12, 0)
  assert.equal(at(ui, 400, 'inside'), 0x2b7fff)
})

test('dynamic fragments require a finite list, bad utilities and native limits carry a location', async (t) => {
  const dir = await scratch(t)
  for (const [fragment, why] of [
    ['<div class="bg-unicorn-900"/>', /Unknown Tailwind utility "bg-unicorn-900"/],
    ['<p class="hover:perspective-near">Hi</p>', /perspective/],
    ['<p class="w-[bogus]">Hi</p>', /w-\[bogus\]/],
    ['<p :class="\'bg-\'+tone">Hi</p>', /complete class names/],
    ['<p>Hi</p></template><style>p{@apply missing-thing}</style>', /missing-thing/],
    ['<p>Hi</p></template><style>@source "..";</style>', /@source inline/]
  ]) {
    await save(
      dir,
      'App.vue',
      '<template>\n' + fragment + (fragment.includes('</template>') ? '' : '\n</template>')
    )
    await assert.rejects(check(dir), (e) => why.test(e.message) && e.message.includes('App.vue:2:'))
  }
  const src = `<script setup>
    const tone = ref('red')
    </script>
    <template><div class="size-8" :class="'bg-' + tone + '-500'" /></template>
    <style>
    @source inline("bg-red-500 bg-blue-500");
    </style>`
  await save(dir, 'App.vue', src)
  assert.equal((await preview(dir, 400, 240)).rgb[200], 0xfb2c36)
})

test('gradient stops, rings, inset rings and transparent shadows reach native pixels', async (t) => {
  const ui = await preview(
    await scratch(
      t,
      `<template>
        <main class="p-6 gap-6">
          <div id="a" class="h-10 w-24 bg-linear-to-r from-[#ff0000] to-[#0000ff]" />
          <div id="ring" class="w-24 h-10 ring-2 ring-[#ff0000] ring-offset-2 ring-offset-black" />
          <div id="inset" class="h-10 w-24 bg-black inset-ring-2 inset-ring-[#00ff00]" />
          <div id="drop" class="bg-white h-10 w-24 shadow-xl shadow-black/50" />
        </main>
      </template>`
    ),
    400,
    320
  )
  assert.equal(at(ui, 400, 'a', 0, 10), 0xff0000)
  assert.equal(at(ui, 400, 'a', 95, 10), 0x0000ff)
  assert.equal(at(ui, 400, 'ring', -3, 10), 0xff0000)
  assert.equal(at(ui, 400, 'ring', -1, 10), 0)
  assert.equal(at(ui, 400, 'ring', 4, 10), 0xffffff)
  assert.equal(at(ui, 400, 'inset', 1, 10), 0x00ff00)
  assert.equal(at(ui, 400, 'inset', 4, 10), 0)
  assert.ok(at(ui, 400, 'drop', 36, 46) < 0xeeeeee)
})

test('filters operate on pixels behind a panel and the isolated alpha of a shape', async (t) => {
  const ui = await preview(
    await scratch(
      t,
      `<template>
        <main class="relative p-0 gap-0 bg-white">
          <div class="w-[100px] h-10 bg-black" />
          <div id="glass" class="absolute top-0 left-0 w-52 h-10 backdrop-blur-md" />
          <div class="bg-[#ff0000] w-20 h-10 grayscale" id="gray" />
          <div class="h-10 w-20 bg-[#ff0000] drop-shadow-[12px_0_0_#0000ff]" id="drop" />
          <div id="tone" class="size-8 bg-[#ff0000] hue-rotate-90" />
        </main>
      </template>`
    ),
    400,
    240
  )
  assert.equal(at(ui, 400, 'glass', 50, 20), 0)
  assert.equal(at(ui, 400, 'glass', 151, 20), 0xffffff)
  assert.ok(at(ui, 400, 'glass', 99, 20) > 0x444444 && at(ui, 400, 'glass', 99, 20) < 0xbbbbbb)
  const gray = at(ui, 400, 'gray')
  assert.equal(gray % 0x010101, 0)
  assert.equal(at(ui, 400, 'drop', 85, 10), 0x0000ff)
  assert.notEqual(at(ui, 400, 'tone'), 0xff0000)
})

test('Tailwind motion uses native transitions, per-stop easing and keyframes', async (t) => {
  const dir = await scratch(
    t,
    `<template>
      <main class="p-4 gap-5">
        <button
          id="hot"
          class="w-32 h-10 bg-black text-white transition-colors duration-200 ease-in-out hover:bg-white"
        >
          Run
        </button>
        <div id="pulse" class="size-8 bg-black animate-pulse" />
        <div id="move" class="size-8 bg-blue-500 animate-slide" />
        <div class="motion-reduce">
          <div id="still" class="size-8 bg-black animate-pulse motion-reduce:animate-none" />
        </div>
        <div class="flex gap-4">
          <div class="size-4 bg-black animate-bounce" />
          <div class="size-4 bg-black animate-spin" />
          <div class="size-4 bg-black animate-ping" />
        </div>
      </main>
    </template>
    <style>
    @theme {
      --animate-slide: slide 2s linear both;
      @keyframes slide {
        to {
          transform: translateX(100px);
        }
      }
    }
    </style>`
  )
  const ui = await preview(dir, 480, 400)
  const x = ui.id('move').x
  ui.app.pointer(26, 22, 0)
  ui.app.advance(100)
  const midway = at(ui, 480, 'hot', 8, 8)
  assert.ok(midway > 0x808080 && midway < 0xfefefe)
  ui.app.advance(100)
  assert.equal(at(ui, 480, 'hot', 8, 8), 0xffffff)
  for (let i = 0; i < 8; i++) ui.app.advance(100)
  assert.ok(at(ui, 480, 'pulse', 8, 8) >= 0x7e7e7e)
  assert.equal(at(ui, 480, 'still', 8, 8), 0)
  assert.equal(ui.id('move').x, x + 50)
})

test(
  'dev replaces colors without losing state and removes deleted candidates after a failed edit',
  { timeout: 45000 },
  async (t) => {
    const source = (cls) =>
      '<script setup>const n=ref(0)</script><template><main class="' +
      cls +
      '"><button id="go" @click="n++">{{ n }}</button></main></template>'
    const dir = await scratch(t, source('bg-red-500'))
    const events = new EventEmitter()
    const server = await serve(dir, {
      port: 0,
      network: 'offline',
      report: (update) => events.emit(update.phase === 'error' ? 'diagnostic' : update.phase, update)
    })
    t.after(() => server.close())
    const get = async (path) => (await fetch(server.url + path)).arrayBuffer()
    const [first] = await once(events, 'ready')
    const ui = await simulate(await get('/app.wasm'), 400, 240)
    assert.equal(ui.rgb[0], 0xfb2c36)
    ui.tap('go')
    async function edit(cls, event = 'ready') {
      const next = once(events, event)
      await save(dir, 'App.vue', source(cls))
      return (await next)[0]
    }
    const next = await edit('bg-blue-500')
    assert.equal(next.edition, first.edition)
    assert.equal(next.epoch, first.epoch)
    assert.equal(applyStyles(ui.app, await get('/styles.bin?v=' + next.revision)), true)
    assert.equal(ui.rgb[0], 0x2b7fff)
    assert.deepEqual(ui.texts(), ['1'])
    assert.match((await edit('bg-no-such-color', 'diagnostic')).message, /bg-no-such-color/)
    await edit('p-2')
    const fresh = await simulate(await get('/app.wasm'), 400, 240)
    assert.equal(fresh.rgb[0], 0xffffff)
  }
)

test('class fallthrough, forwarded class props and the theme cross component boundaries', async (t) => {
  const dir = await scratch(
    t,
    `<script setup>
    import Box from './Box.vue'
    const tone = ref('bg-blue-500')
    const night = ref(false)
    </script>
    <template>
      <main :class="{ dark: night }">
        <button id="mode" @click="night = !night">Mode</button>
        <button id="change" @click="tone = 'bg-red-500'">Change</button>
        <Box class="rounded-md p-3" :class="{ 'w-48': night }" :tone="tone" label="bg-invalid-label" />
        <div id="bound" v-bind="{ class: 'bg-green-500 h-4' }" />
      </main>
    </template>`
  )
  await save(
    dir,
    'Box.vue',
    `<script setup>
    import Inner from './Inner.vue'
    const props = defineProps({ tone: String, label: String })
    </script>
    <template><Inner :ink="props.tone" :text="props.label" /></template>`
  )
  await save(
    dir,
    'Inner.vue',
    `<script setup>
    const props = defineProps({ ink: String, text: String })
    </script>
    <template>
      <article id="box" class="bg-white dark:bg-black">
        <p id="inner" :class="props.ink">{{ props.text }}</p>
      </article>
    </template>`
  )
  const ui = await preview(dir, 400, 280)
  assert.equal(at(ui, 400, 'bound'), 0x00c950)
  assert.equal(ui.id('inner').x - ui.id('box').x, 12)
  assert.equal(at(ui, 400, 'inner'), 0x2b7fff)
  assert.equal(at(ui, 400, 'box', 8, 8), 0xffffff)
  ui.tap('mode')
  assert.equal(ui.id('box').w, 192)
  assert.equal(at(ui, 400, 'box', 8, 8), 0)
  ui.tap('change')
  assert.equal(at(ui, 400, 'inner'), 0xfb2c36)
  assert.equal(ui.id('inner').text, 'bg-invalid-label')
})

test('the Tailwind dashboard switches the palette of child cards and displays device data', async () => {
  const ui = await preview(example('tailwind'), 800, 600)
  const card = () => {
    const { x, y } = ui.find('Free memory')
    return pixel(ui, 800, x + 1, y - 4)
  }
  assert.equal(card(), 0xffffff)
  ui.tap('theme')
  assert.equal(ui.rgb[0], 0x09171b)
  assert.equal(card(), 0x142b30)
  ui.tap('details')
  assert.ok(ui.find('Display width'))
  assert.ok(ui.find('800'))
  ui.tap('details')
  ui.tap('theme')
  assert.equal(card(), 0xffffff)
})

test('Tailwind starters use real storage, launch, input and media APIs', async (t) => {
  const open = (name) => preview(example('tw-' + name), 800, 600)
  const calc = await open('calculator')
  calc.type('7*8=')
  assert.equal(calc.id('answer').text, '56')
  const files = await open('explorer')
  files.tap('volume')
  assert.ok(files.find('• BACKUP.EFI'))
  files.click('• NOTES.TXT')
  assert.ok(files.texts().some((s) => s.includes('bytes')))
  const boot = await open('boot')
  boot.click('System status')
  assert.ok(boot.find('Test image launch in QEMU'))
  const wifi = await open('wifi')
  assert.equal(wifi.id('join').disabled, true)
  wifi.tap('scan')
  assert.ok(wifi.find('Use the EFI application to scan for Wi-Fi'))
  const gallery = await open('gallery')
  const sample = () => at(gallery, 800, 'photo', 170, 130)
  assert.notEqual(sample() % 0x10101, 0)
  gallery.tap('mono')
  for (let i = 0; i < 4; i++) gallery.app.advance(100)
  assert.equal(sample() % 0x10101, 0)
  gallery.tap('next')
  assert.ok(gallery.find('Still water'))
  const player = await open('player')
  if (player.close) t.after(() => player.close())
  player.tap('play')
  assert.ok(player.find('Pause'))
  player.tap('loop')
  assert.ok(player.find('Loop off'))
})

test('every row of the published Tailwind utility table compiles as written', async (t) => {
  const dir = await scratch(t)
  const md = await fs.readFile(new URL('../docs/tailwind.md', import.meta.url), 'utf8')
  const table = md.split('<!-- utilities -->')[1].split('<!-- /utilities -->')[0]
  const rows = [...table.matchAll(/^\| ([^|]+) \| `([^`]+)` \|$/gm)]
  assert.ok(rows.length >= 32)
  for (const [, label, classes] of rows) {
    await save(
      dir,
      'App.vue',
      '<template><section class="' + classes + '"><p>' + label + '</p></section></template>'
    )
    await assert.doesNotReject(compileForBuild(dir, { check: true }), label)
  }
})
