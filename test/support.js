import fs from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import { fileURLToPath } from 'node:url'
import { build } from '../src/build.js'

export const root = fileURLToPath(new URL('../', import.meta.url))
export const simpleCounter = fileURLToPath(new URL('./fixtures/simple-counter.vue', import.meta.url))
export const example = (name) => path.join(root, 'examples', name)
export async function scratch(t, source) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'VueFI test '))
  t.after(() => fs.rm(dir, { force: true, recursive: true }))
  if (source) await fs.writeFile(path.join(dir, 'App.vue'), source)
  return dir
}

export function stringAt(memory, ptr) {
  if (!ptr) return ''
  const data = new Uint16Array(memory.buffer, ptr)
  let result = ''
  for (let i = 0; i < data.length && data[i]; ++i) result += String.fromCharCode(data[i])
  return result
}
export async function preview(dir, width = 1280, height = 800) {
  const { data } = await build(dir, { preview: true })
  return simulate(data, width, height)
}
export async function simulate(data, width = 1280, height = 800) {
  const { instance } = await WebAssembly.instantiate(data)
  const app = instance.exports
  app.tick(2026, 12, 25, 16, 15, 0, 0)
  const buffer = app.init(width, height)
  const rgb = new Uint32Array(app.memory.buffer, buffer, width * height)
  const fault = () => stringAt(app.memory, app.error_text())
  const nodes = () => {
    if (fault()) throw new Error(fault())
    return Array.from({ length: app.node_count() }, (_, i) => {
      const [x, y, w, h] = [0, 1, 2, 3].map((d) => app.bounds(i, d))
      return { x, y, w, h, text: stringAt(app.memory, app.node_text(i)) }
    })
  }
  const texts = () =>
    nodes()
      .map((n) => n.text)
      .filter(Boolean)
  const find = (label) => nodes().findLast((n) => n.text.trim().replace(/ +/g, ' ') === label)
  function click(label) {
    const n = find(label)
    if (!n) throw new Error('No button ' + label + ' in ' + JSON.stringify(texts()))
    app.pointer(n.x + (n.w >> 1), n.y + (n.h >> 1), 1)
  }
  return { app, rgb, nodes, texts, find, click, fault }
}
