// Compare data-only relinks with independent builds. Wall-clock times vary
// with the host compiler. Only correctness and reuse are assertions.
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import test from 'node:test'
import { build } from '../src/build.js'
import { applyStyles } from '../src/dev/state.js'
import { PreviewCache } from '../src/dev/cache.js'
import { templates } from '../src/scaffold.js'
import { example, scratch, simulate } from './support.js'

const names = process.argv.includes('--all') ? templates.keys() : ['counter', 'cinema', 'studio', 'library']
for (const name of names) {
  test(`Live CSS · ${name}`, async (t) => {
    const dir = await scratch(t)
    await fs.cp(example(name), dir, {
      recursive: true,
      filter: (file) => !['dist', 'node_modules'].includes(path.basename(file))
    })
    const app = path.join(dir, 'App.vue')
    let source = await fs.readFile(app, 'utf8')
    if (!source.includes('<style>')) source += '\n<style>main{background:#ffffff}</style>\n'
    const color = /(<style>[\s\S]*?\bbackground(?:-color)?\s*:\s*#)[\da-f]{6}\b/i
    assert.match(source, color)
    const previewCache = new PreviewCache()
    t.after(() => previewCache.close())
    let live, first
    const timings = []
    const { media } = previewCache
    for (let i = 0; i < 6; i++) {
      await fs.writeFile(
        app,
        source.replace(color, (_, prefix) => prefix + '426ba' + i)
      )
      const begin = performance.now()
      live = await build(dir, { preview: true, previewCache })
      timings.push(Math.round(performance.now() - begin))
      if (!i) first = live
      assert.equal(live.relinked, i !== 0)
      assert.equal(live.styleCode, first.styleCode)
    }
    const table = Buffer.alloc(4 * live.styleValues.length)
    live.styleValues.forEach((v, i) => table.writeInt32LE(v, 4 * i))
    const start = performance.now()
    const clean = await build(dir, { preview: true })
    const elapsed = Math.round(performance.now() - start)
    assert.equal(live.stateLayout, clean.stateLayout)
    for (const [w, h] of [
      [800, 600],
      [1280, 800]
    ]) {
      const a = await simulate(live.data, w, h)
      const b = await simulate(clean.data, w, h)
      const c = await simulate(first.data, w, h)
      assert.ok(applyStyles(c.app, table))
      for (const dt of [0, 250, 890]) {
        if (dt) {
          a.app.advance?.(dt)
          b.app.advance?.(dt)
          c.app.advance?.(dt)
        }
        assert.equal(a.fault(), '')
        assert.deepEqual(a.nodes(), b.nodes())
        assert.deepEqual(c.nodes(), b.nodes())
        assert.equal(
          c.rgb.findIndex((v, i) => v !== b.rgb[i]),
          -1,
          'in-place pixel mismatch'
        )
        assert.equal(
          a.rgb.findIndex((c, i) => c !== b.rgb[i]),
          -1,
          'pixel mismatch'
        )
      }
    }
    const cold = timings.shift()
    const median = timings.toSorted((a, b) => a - b)[2]
    t.diagnostic(
      `${name} · first ${cold} ms · relink ${timings.join(', ')} ms · median ${median} ms · fresh ${elapsed} ms · ${media.hits} hits · ${media.bytes} cached media bytes · ${previewCache.bytes} cached code bytes · ${table.length} CSS bytes`
    )
  })
}
