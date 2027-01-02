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
  const { data, ranges } = await build(dir, { preview: true })
  return simulate(data, width, height, ranges)
}
export async function simulate(data, width = 1280, height = 800, ranges = []) {
  const { instance, close } = ranges.length
    ? await (await import('../src/media/probe.js')).openPreview(data, ranges)
    : await WebAssembly.instantiate(data, {
        vuefi: {
          random(ptr, size) {
            crypto.getRandomValues(new Uint8Array(instance.exports.memory.buffer, ptr, size))
            return 1
          }
        }
      })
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
  function id(name) {
    const index = nodes().findIndex((n, i) => stringAt(app.memory, app.node_id(i)) === name)
    if (index < 0) throw new Error('Missing id ' + name)
    const n = nodes()[index]
    return {
      ...n,
      index,
      focused: !!app.node_state(index, 0),
      hidden: !!app.node_state(index, 1),
      disabled: !!app.node_state(index, 2),
      checked: !!app.node_state(index, 3),
      invalid: !!app.node_state(index, 4)
    }
  }
  function tap(name, px = 0.5, py = 0.5) {
    const n = id(name),
      x = n.x + Math.floor(n.w * px),
      y = n.y + Math.floor(n.h * py)
    app.pointer(x, y, 1, 0)
    app.pointer(x, y, 0, 0)
  }
  function type(text) {
    for (const c of text) app.key(c.charCodeAt(0))
  }
  return { app, rgb, nodes, texts, find, click, fault, id, tap, type, close }
}

// Let firmware tests boot the exact component shown in a guide.
export async function makeRecipe(dir, name) {
  const md = await fs.readFile(path.join(root, 'docs', name + '.md'), 'utf8')
  if (name === 'routing') {
    const pages = md.matchAll(/```vue title="(pages\/[\w/\[\]-]+\.vue)"\n([\s\S]*?)\n```/g)
    for (const [, file, source] of pages) {
      await fs.mkdir(path.dirname(path.join(dir, file)), { recursive: true })
      await fs.writeFile(path.join(dir, file), source)
    }
  }
  if (name === 'position')
    await fs.copyFile(path.join(example('testcard'), 'card.mp4'), path.join(dir, 'card.mp4'))
  if (name === 'testcard' || name === 'navigation') {
    for (const file of ['card.mp4', 'tone.wav'])
      await fs.copyFile(path.join(example('testcard'), file), path.join(dir, file))
  }
  if (name === 'mp4') {
    await fs.copyFile(path.join(example('library'), 'cove.mp4'), path.join(dir, 'cove.mp4'))
  }
  if (name === 'captions') {
    await fs.copyFile(path.join(example('cinema'), 'flight.mp4'), path.join(dir, 'flight.mp4'))
    const cues = /```vtt\n([\s\S]*?)\n```/.exec(md)
    await fs.writeFile(path.join(dir, 'radio.vtt'), cues[1])
  }
  const component = /```vue\n([\s\S]*?)\n```/.exec(md)
  if (!component) throw new Error('No Vue component in ' + name + '.md')
  await fs.writeFile(path.join(dir, 'App.vue'), component[1])
}
