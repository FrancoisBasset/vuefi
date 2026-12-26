import fs from 'node:fs/promises'
import path from 'node:path'
import { PNG } from 'pngjs'
import { makeFilm } from './film.js'

export async function makeFraming(dir) {
  await makeFilm(dir)
  const png = new PNG({ width: 8, height: 4 })
  for (let i = 0; i < 32; i++) png.data.writeUInt32BE(i % 8 < 4 ? 0x59d0f7ff : 0x296abfff, i * 4)
  await fs.writeFile(path.join(dir, 'strip.png'), PNG.sync.write(png))
  await fs.copyFile(new URL('./fixtures/fill.vue', import.meta.url), path.join(dir, 'App.vue'))
}
