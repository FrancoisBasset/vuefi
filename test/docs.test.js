import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { build } from '../src/build.js'
import { root, scratch, preview } from './support.js'

test('all documented Vue components compile, including the two-file example', async (t) => {
  let total = 0
  const docs = (await fs.readdir(path.join(root, 'docs')))
    .filter((name) => name.endsWith('.md'))
    .map((name) => 'docs/' + name)
  for (const file of ['README.md', ...docs]) {
    const md = await fs.readFile(path.join(root, file), 'utf8')
    const dir = await scratch(t)
    if (file === 'docs/media.md')
      await fs.cp(path.join(root, 'examples/cinema'), dir, {
        recursive: true,
        filter: (f) => path.basename(f) !== 'dist'
      })
    for (const [, source] of md.matchAll(/```vue\n([\s\S]*?)\n```/g)) {
      total++
      if (source.includes('defineProps(')) {
        await fs.writeFile(path.join(dir, 'CounterCard.vue'), source)
        continue
      }
      await fs.writeFile(path.join(dir, 'App.vue'), source)
      await build(dir)
      const ui = await preview(dir)
      assert.ok(ui.texts().length)
      if (file === 'docs/selectors.md') {
        ui.click('Thème')
        ui.click('Écran 5')
        assert.ok(ui.find('Choix 5'))
      }
      if (file === 'docs/table.md') {
        ui.click('Fin')
        ui.click('Ouvrir 8')
        assert.ok(ui.find('Position 360, 180 · Disque 8'))
      }
      if (file === 'docs/grid.md') {
        ui.click('Inverser')
        ui.click('Étapes')
        assert.ok(ui.find('Étape 5'))
      }
      if (file === 'docs/canvas.md') {
        ui.click('Inverser')
        assert.equal(ui.fault(), '')
      }
      if (file === 'docs/guide.md') {
        ui.app.key(65)
        ui.app.key(9)
        ui.app.key(13)
        assert.ok(ui.find('Salut A !'))
        ui.click('Retour')
        assert.ok(ui.find('A'))
      }
    }
  }
  assert.ok(total >= 23, 'Documentation unexpectedly lost a component example')
})

test('repository documentation has no missing relative links', async () => {
  const docs = (await fs.readdir(path.join(root, 'docs')))
    .filter((name) => name.endsWith('.md'))
    .map((name) => 'docs/' + name)
  for (const file of ['README.md', 'CONTRIBUTING.md', ...docs]) {
    const md = await fs.readFile(path.join(root, file), 'utf8')
    for (const [, target] of md.matchAll(/\]\(([^)#\s]+)(?:#[^)]*)?\)/g)) {
      if (/^https?:/.test(target)) continue
      await fs.access(path.resolve(root, path.dirname(file), target))
    }
  }
})
