import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { makeAvi } from './avi.js'
import { build } from '../src/build.js'
import { root, scratch, preview, makeRecipe } from './support.js'

// Interact with the source as published. An example can compile yet
// still be unusable if focus, scrolling or value propagation regresses.
const recipes = {
  routing(ui) {
    assert.ok(ui.id('back').disabled)
    ui.tap('open')
    assert.ok(ui.find('Fiche 909'))
    ui.tap('next')
    assert.ok(ui.find('Fiche 910'))
    ui.tap('back')
    assert.ok(ui.find('/fiche/909?onglet=stats#info'))
    ui.tap('forward')
    assert.ok(ui.find('Fiche 910'))
  },
  tailwind(ui) {
    assert.ok(ui.find('Clics · 0'))
    ui.tap('count')
    ui.tap('theme')
    assert.ok(ui.find('Clics · 1'))
    assert.ok(ui.find('Thème clair'))
    assert.equal(ui.rgb[0], 0x020618)
  },
  sizing(ui) {
    const delta = () => ui.id('distance').y - ui.id('name').y
    assert.equal(ui.id('name').w, 132)
    assert.equal(ui.id('name').h, 48)
    const w = ui.id('distance').w,
      unit = ui.id('unit').x,
      rise = delta()
    ui.tap('lines')
    assert.equal(delta(), rise + 24)
    assert.ok(ui.id('lines').focused)
    ui.tap('names')
    assert.ok(ui.id('name').w < 60 && ui.id('distance').w > w)
    assert.equal(ui.id('name').h, 24)
    assert.equal(ui.id('unit').x, unit)
    ui.app.key(110)
    assert.equal(ui.id('distance').w, w)
  },
  position(ui) {
    const { x, y, w, h } = ui.id('movie')
    const button = ui.id('toggle')
    assert.ok(button.focused)
    assert.equal(button.x, x + (w - button.w) / 2)
    assert.equal(button.y, y + (h - button.h) / 2)
    assert.equal(ui.id('marker').x, ui.id('a').x)
    ui.tap('toggle')
    ui.app.advance(2160)
    assert.ok(ui.find('V · Pause'))
    assert.equal(ui.id('marker').x, ui.id('b').x)
    ui.app.key(100)
    assert.equal(ui.id('toggle').x, x + w - button.w - 12)
    assert.equal(ui.id('toggle').y, y + h - button.h - 12)
    assert.ok(ui.id('toggle').focused)
    ui.tap('toggle')
    assert.ok(ui.find('V · Lecture'))
    ui.tap('c')
    ui.app.advance(1500)
    assert.ok(ui.find('4 s / 6 s'))
    assert.equal(ui.id('marker').x, ui.id('c').x)
    ui.tap('move')
    assert.equal(ui.id('toggle').x, button.x)
    assert.equal(ui.id('movie').x, x)
  },
  navigation(ui) {
    assert.ok(ui.find('Source 1') && ui.id('image').focused && ui.find('./card.mp4'))
    ui.app.key(9)
    ui.app.key(13)
    assert.ok(ui.id('son').focused && ui.find('Source 2') && ui.find('./tone.wav'))
    ui.app.key(9)
    ui.app.key(13)
    const at = ui.app.pcm(4096, 0)
    assert.ok(at && new Int16Array(ui.app.memory.buffer, at, 8192).some((s) => s !== 0))
    ui.tap('son')
    assert.ok(ui.find('Source 2') && ui.app.pcm(16, 0))
    ui.tap('image')
    assert.ok(ui.find('Source 3') && ui.find('24 images/s'))
    assert.equal(ui.app.pcm(16, 0), 0)
  },
  alignment(ui) {
    assert.equal(ui.id('a').x, ui.id('strip').x)
    const y = ui.id('toggle').y,
      width = ui.id('crop').w
    ui.tap('crop')
    assert.equal(ui.id('a').x, ui.id('strip').x - 56)
    ui.tap('order')
    assert.ok(ui.id('first').x > ui.id('last').x)
    ui.tap('toggle')
    assert.ok(ui.id('info').hidden)
    assert.equal(ui.id('toggle').y, y)
    assert.ok(ui.id('crop').w > width)
    ui.app.key(100)
    assert.equal(ui.id('crop').w, width)
  },
  testcard(ui) {
    assert.ok(ui.find('Image 1 sur 144'))
    ui.click('Lecture / pause')
    ui.app.advance(500)
    assert.ok(ui.find('Image 13 sur 144'))
    ui.click('Test gauche')
    ui.app.advance(500)
    assert.ok(ui.find('Image 13 sur 144'))
    const at = ui.app.pcm(4096, 0)
    assert.ok(at)
    const data = new Int16Array(ui.app.memory.buffer, at, 8192)
    assert.ok(data.some((sample, i) => !(i % 2) && sample !== 0))
    assert.ok(data.every((sample, i) => !(i % 2) || sample === 0))
  },
  responsive(ui) {
    assert.ok(ui.find('1,20 m'))
    const low = ui.id('water').y
    ui.app.key(13)
    assert.ok(ui.find('4,80 m') && ui.id('water').y < low)
    assert.equal(ui.id('buoy').y, ui.id('water').y - 48)
    ui.tap('switch')
    assert.equal(ui.id('water').y, low)
  },
  selection(ui) {
    ui.click('Copier la note')
    assert.equal(ui.id('result').text, '[Vol ORION à 12 h.\nFR-2418\nPorte 6]')
    ui.app.key(9)
    ui.app.key_event(118, 2, 1)
    ui.app.key_event(118, 2, 0)
    assert.equal(ui.id('memo').text, 'Vol ORION à 12 h. FR-2418 Porte 6')
  },
  unicode(ui) {
    assert.ok(ui.find('🔧') && ui.find('Ariane 🚀'))
    ui.app.key(13)
    assert.ok(ui.find('📡') && ui.find('Transmission'))
    ui.app.key(9)
    ui.app.key(65544)
    assert.ok(!ui.rgb.includes(0xb42c38))
    ui.type('X')
    assert.ok(ui.rgb.includes(0xb42c38))
    ui.app.key(8)
    ui.app.key(8)
    assert.equal(ui.id('flight-name').text, 'Ariane ')
  },
  captions(ui) {
    assert.ok(ui.find('Tour') && ui.find('2 / 2') && ui.rgb.includes(0x00ffff) && ui.rgb.includes(0xffff00))
    ui.click('K · Une voix')
    assert.ok(ui.find('Delta') && ui.find('1 / 2') && !ui.rgb.includes(0x00ffff))
    ui.click('J · Deux voix')
    assert.ok(ui.find('Tour') && ui.rgb.includes(0x00ffff))
  },
  opacity(ui) {
    assert.ok(ui.id('fade').focused && ui.find('50 %'))
    ui.app.key(65539)
    assert.ok(ui.find('60 %'))
    ui.app.key(65544)
    assert.ok(ui.find('100 %') && ui.rgb.includes(0xffc252))
    ui.app.key(65543)
    assert.ok(ui.find('0 %') && !ui.rgb.includes(0xffc252))
  },
  generated(ui) {
    assert.ok(ui.id('sample').focused && ui.find('0') && ui.find('Brest'))
    ui.click('0')
    ui.app.key(13)
    assert.ok(ui.find('2') && ui.find('En service') && ui.rgb.includes(0x14825e))
    ui.click('Effacer')
    assert.ok(ui.find('0') && ui.find('En attente') && ui.rgb.includes(0xce7935))
  },
  validation(ui) {
    ui.type('VF')
    ui.app.key(13)
    assert.ok(ui.find('Deux lettres majuscules et deux chiffres'))
    ui.type('42')
    ui.app.key(13)
    assert.ok(ui.find('Colis VF42') && ui.find('Code complet'))
    ui.click('Effacer')
    assert.ok(ui.find('Format AA00'))
  },
  button(ui) {
    ui.click('Inclure les journaux')
    ui.click('Ajouter au rapport')
    assert.ok(ui.find('Ajouts 1'))
  },
  choices(ui) {
    ui.tap('zone')
    ui.app.key(65537)
    ui.app.key(13)
    assert.ok(ui.rgb.includes(0xdb5926) && !ui.rgb.includes(0x148362))
    ui.tap('tasks', 0.3, 0.2)
    ui.tap('city')
    ui.app.key(65537)
    ui.app.key(13)
    assert.ok(ui.find('Zone B · 1 choix · Lille'))
  },
  details(ui) {
    ui.click('Écran')
    assert.ok(ui.find('1280 × 800 pixels').w > 0)
    ui.click('Écran')
    assert.ok(ui.find('Changements 2'))
  },
  dialog(ui) {
    ui.click('Effacer')
    ui.app.key(65540)
    assert.ok(ui.find('Annulé') && ui.find('Mesures 7'))
    ui.click('Effacer')
    ui.click('Confirmer')
    assert.ok(ui.find('Compteur effacé') && ui.find('Mesures 0'))
  },
  fields(ui) {
    ui.type('usb')
    assert.ok(ui.find('USB 1') && !ui.find('NVMe'))
  },
  files(ui) {
    ui.tap('tool')
    ui.app.key(13)
    ui.app.key(65537)
    ui.app.key(13)
    assert.ok(ui.find('Choix \\EFI\\DEMO.EFI'))
    ui.click('Oublier le choix')
    assert.ok(ui.find('Aucun fichier choisi'))
  },
  indicators(ui) {
    for (let i = 0; i < 4; i++) ui.click('Vérifier')
    assert.ok(ui.find('Terminé'))
  },
  links(ui) {
    const before = ui.id('end').y
    ui.click('Aller à la fin')
    assert.ok(ui.id('end').focused && ui.id('end').y < before)
    ui.app.key(13)
    assert.ok(ui.find('Parcours terminé'))
  },
  lists(ui) {
    ui.click('Ajouter')
    assert.ok(ui.find('Disque 3') && ui.find('3 à vérifier'))
  },
  math(ui) {
    ui.click('Ajouter')
    assert.ok(ui.find('9').y < ui.find('16').y)
  },
  pickers(ui) {
    ui.app.key(13)
    ui.app.key(65542)
    ui.app.key(13)
    assert.ok(ui.find('2024-02-29 à 10:30 · #1c7561'))
  },
  textarea(ui) {
    ui.click('Tout sélectionner')
    ui.type('Notes')
    assert.ok(ui.find('5 / 512'))
  },
  relations(ui) {
    assert.ok(ui.id('mission').focused && ui.rgb.includes(0xf0f5fb))
    ui.type('Arc')
    ui.click('Balise vérifiée')
    assert.ok(ui.find('Départ autorisé') && ui.rgb.includes(0xdaf6e7))
    ui.click('Recommencer')
    assert.ok(ui.find('Contrôles en attente') && ui.rgb.includes(0x87460a))
  },
  selectors(ui) {
    ui.click('Thème')
    ui.click('Écran 5')
    assert.ok(ui.find('Choix 5'))
  },
  timetable(ui) {
    assert.equal(ui.id('am').h, 84)
    ui.click('Ajouter')
    assert.equal(ui.id('am').h, 126)
    assert.equal(ui.id('pm').x, ui.id('am').x)
    ui.click('Séparer')
    assert.equal(ui.id('am').h, 134)
    assert.equal(ui.id('caption').y, ui.id('board').y)
  },
  table(ui) {
    ui.click('Fin')
    ui.click('Ouvrir 8')
    assert.ok(ui.find('Position 360, 180 · Disque 8'))
  },
  flex(ui) {
    assert.equal(ui.id('bay').w, 160)
    ui.click('Largeur (C)')
    ui.click('Inverser (R)')
    assert.equal(ui.id('cape').w, 320)
    assert.ok(ui.id('bay').x > ui.id('lake').x)
    ui.click('Grand Lac')
    assert.ok(ui.find('Trajet Grand Lac'))
  },
  grid(ui) {
    ui.click('Inverser')
    ui.click('Étapes')
    assert.ok(ui.find('Étape 5'))
  },
  svg(ui) {
    if (ui.find('Niveau 65 %')) {
      const slider = ui.id('dial')
      ui.tap('dial', 0.99, 0.5)
      assert.ok(ui.find('Niveau 100 %'), ui.texts())
      const panel = ui.id('gauge')
      const at = (y) => ui.rgb[(panel.y + y) * 1280 + panel.x + 100]
      assert.notEqual(at(74), 0xffffff)
      ui.tap('gauge', 0.5, 0.37)
      assert.equal(at(74), 0xffffff)
      assert.notEqual(at(126), 0xffffff)
      assert.ok(slider.w > 50)
    } else {
      assert.ok(ui.find('Cliquez dans la cible'))
    }
  },
  canvas(ui) {
    ui.click('Inverser')
  },
  mp4(ui) {
    assert.ok(ui.find('Image 1 sur 288'), ui.texts())
    ui.click('À mi-parcours')
    ui.app.advance(500)
    assert.ok(ui.find('Image 145 sur 288'), ui.texts())
    ui.click('Lecture / pause')
    ui.app.advance(500)
    assert.ok(ui.find('Image 157 sur 288'), ui.texts())
    ui.click('Début')
    assert.ok(ui.find('Image 1 sur 288'), ui.texts())
  },
  avi(ui) {
    ui.tap('picker')
    for (const code of [13, 100, 13]) ui.app.key(code)
    assert.ok(ui.find('Image 1 sur 60'), ui.texts())
    ui.app.key(9)
    ui.app.key(32)
    ui.app.advance(500)
    assert.ok(ui.find('Image 15 sur 60'), ui.texts())
    ui.click('Fermer le film')
    assert.ok(!ui.texts().some((line) => line.startsWith('Image ')))
  },
  media(ui) {
    if (ui.find('Écouter un WAV')) {
      ui.tap('piste')
      const picker = ui.rgb.slice()
      ui.app.key(65540)
      assert.ok(ui.id('piste').focused)
      assert.ok(ui.rgb.some((pixel, i) => pixel !== picker[i]))
      assert.ok(ui.find('Choose file...'))
      return
    }
    if (ui.find('Inverser')) {
      assert.ok(ui.find('Premier canal · -100'))
      ui.click('Gauche')
      assert.ok(ui.find('2 sons · Dernier bouton · Gauche'), ui.texts())
      ui.click('Inverser')
      assert.ok(ui.find('Premier canal · 100'))
      ui.click('Droite')
      assert.ok(ui.find('2 sons · Dernier bouton · Droite'), ui.texts())
      return
    }
    ui.click('Aller à 1,5 s')
    assert.ok(ui.find('Piste English'))
    ui.click('Sous-titres')
    assert.ok(ui.find('Piste Français'))
    ui.click('Sous-titres')
    assert.ok(ui.find('Piste désactivée'))
  },
  modules(ui) {
    assert.ok(ui.find('80%'))
    ui.tap('boost')
    ui.tap('boost')
    assert.ok(ui.find('100%'))
  },
  three(ui) {
    const first = ui.rgb.slice()
    ui.app.advance(32)
    assert.notDeepEqual(first, ui.rgb)
    ui.tap('pause')
    assert.ok(ui.find('Reprendre'))
  },
  guide(ui) {
    ui.app.key(65)
    ui.app.key(9)
    ui.app.key(13)
    assert.ok(ui.find('Salut A !'))
    ui.click('Retour')
    assert.ok(ui.find('A'))
  }
}

test('all documented Vue components compile, including the two-file example', async (t) => {
  let total = 0
  const tested = new Set()
  const docs = (await fs.readdir(path.join(root, 'docs')))
    .filter((name) => name.endsWith('.md'))
    .map((name) => 'docs/' + name)
  for (const file of ['README.md', ...docs]) {
    const md = await fs.readFile(path.join(root, file), 'utf8')
    const dir = await scratch(t)
    if (file === 'docs/position.md') await makeRecipe(dir, 'position')
    if (file === 'docs/routing.md') await makeRecipe(dir, 'routing')
    if (file === 'docs/modules.md')
      await fs.symlink(path.join(root, 'node_modules'), path.join(dir, 'node_modules'), 'junction')
    if (file === 'docs/navigation.md') await makeRecipe(dir, 'navigation')
    if (file === 'docs/testcard.md') await makeRecipe(dir, 'testcard')
    if (file === 'docs/mp4.md') await makeRecipe(dir, 'mp4')
    if (file === 'docs/captions.md') await makeRecipe(dir, 'captions')
    if (file === 'docs/avi.md') await makeAvi(dir, 'detail.avi', { audio: false })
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
      const app = await build(dir)
      assert.ok(app.isoBytes > app.data.length, file)
      const ui = await preview(dir)
      assert.ok(ui.texts().length, file)
      const name = path.basename(file, '.md')
      if (Object.hasOwn(recipes, name)) {
        recipes[name](ui)
        tested.add(name)
      }
      assert.equal(ui.fault(), '', file)
    }
  }
  assert.deepEqual(tested, new Set(Object.keys(recipes)))
  assert.ok(total >= 44, 'Documentation unexpectedly lost a component example')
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

test('the guide index covers every documentation page and installation examples use the packed version', async () => {
  const read = (name) => fs.readFile(path.join(root, name), 'utf8')
  const guide = await read('docs/README.md')
  const links = new Set([...guide.matchAll(/\]\(([^)#/\s]+\.md)\)/g)].map((m) => m[1]))
  const pages = (await fs.readdir(path.join(root, 'docs'))).filter(
    (name) => name.endsWith('.md') && name !== 'README.md'
  )
  assert.deepEqual([...links].sort(), pages.sort())
  const { name, version } = JSON.parse(await read('package.json'))
  for (const file of ['README.md', 'docs/guide.md', 'docs/kit.md']) {
    const archives = (await read(file)).match(/vuefi-\d+\.\d+\.\d+\.tgz/g) ?? []
    assert.deepEqual([...new Set(archives)], [name + '-' + version + '.tgz'], file)
  }
})
