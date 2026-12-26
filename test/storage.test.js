import test from 'node:test'
import assert from 'node:assert/strict'
import { preview, scratch } from './support.js'

test('file picker switches mounted volumes, filters file types and preserves qualified file paths', async (t) => {
  const dir = await scratch(
    t,
    `<script setup>
  const path=ref('')
  const changes=ref(0)
  </script>
  <template><main>
  <input id="pick" type="file" accept=".efi" v-model="path" @change="changes++"/>
  <p>{{path}} {{changes}}</p>
  <button @click="uefi.refresh()">Scan</button>
  <button @click="uefi.selectVolume(0)">Boot</button>
  <button @click="uefi.selectVolume(-1)">Gone</button>
  <p v-for="vol in uefi.volumes" :key="vol.prefix">{{ vol.label }} {{ vol.boot }} {{vol.readOnly}} {{vol.freeMiB}}/{{vol.sizeMiB}}</p>
  <p>{{uefi.volume}} {{uefi.path}}</p>
  <p v-for="f in uefi.files" :key="f.name">{{ f.path }}</p>
  <p>{{uefi.status}}</p>
  </main></template>`
  )
  const ui = await preview(dir, 800, 600)
  assert.ok(ui.find('VUEFI true true 8/16'), ui.texts())
  assert.ok(ui.find('EXTRAS false true 42/64'))
  assert.ok(ui.find('0 \\'))
  ui.tap('pick')
  for (const key of [65536, 13, 65537, 13, 13]) ui.app.key(key)
  assert.ok(ui.find('FS1:\\BACKUP.EFI 1'), ui.texts())
  assert.ok(ui.find('FS1:\\NOTES.TXT'))
  assert.ok(ui.find('1 FS1:\\'))
  ui.click('Scan')
  assert.ok(ui.find('1 FS1:\\'))
  ui.click('Gone')
  assert.ok(ui.find('Volume not available'))
  ui.click('Boot')
  assert.ok(ui.find('0 \\'))
  assert.ok(ui.find('FS1:\\BACKUP.EFI 1'))
  ui.tap('pick')
  for (const key of [13, 65537, 13]) ui.app.key(key)
  assert.equal(ui.id('pick').text, '\\EFI\\DEMO.EFI')
  assert.ok(ui.find('\\EFI\\DEMO.EFI 2'))
})
test('page edges, invalid indices and paths do not change the active directory', async (t) => {
  const ui = await preview(
    await scratch(
      t,
      `<template>
  <main>
  <button @click="uefi.nextFiles()">Next</button>
  <button @click="uefi.previousFiles()">Back</button>
  <button @click="uefi.open(14)">Bad</button>
  <p>{{uefi.filePage}} {{uefi.moreFiles}} {{uefi.files[0].path}}</p>
  <p>{{uefi.status}}</p>
  </main>
  </template>`
    )
  )
  ui.click('Back')
  ui.click('Next')
  ui.click('Bad')
  assert.ok(ui.find('0 false \\EFI'))
  assert.ok(ui.find('Entry not found'))
})
