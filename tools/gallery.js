// Assemble the example volume using the same build path as a multi-image project.
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { build, companions } from '../src/build.js'
import { galleryTemplates, templates } from '../src/scaffold.js'
import { run } from '../src/qemu.js'

export const gallery = fileURLToPath(new URL('./gallery/', import.meta.url))
export const showcase = fileURLToPath(new URL('./showcase/', import.meta.url))
const example = (name) => fileURLToPath(new URL('../examples/' + name, import.meta.url))

export async function buildGallery(root = gallery, catalog = galleryTemplates) {
  const include = [...catalog.keys()].map((name) => ({ name, dir: example(name) }))
  for (const app of [...include]) include.push(...(await companions(app.dir)))
  return build(root, { include })
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const result = process.argv.includes('--all')
    ? await buildGallery(showcase, templates)
    : await buildGallery()
  console.log(`✓ ${result.outputs.length + 1} native images and ${result.assets.length} media files`)
  console.log('✓ Hybrid UEFI image in ' + path.relative(process.cwd(), result.iso))
  if (process.argv.includes('--run')) await run(result.iso, 'usb', result.audio)
}
