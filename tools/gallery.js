// Assemble the example volume using the same build path as a multi-image project.
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { build, companions } from '../src/build.js'
import { galleryTemplates } from '../src/scaffold.js'
import { run } from '../src/qemu.js'

export const gallery = fileURLToPath(new URL('./gallery/', import.meta.url))
const example = (name) => fileURLToPath(new URL('../examples/' + name, import.meta.url))

export async function buildGallery(root = gallery) {
  const include = [...galleryTemplates.keys()].map((name) => ({ name, dir: example(name) }))
  for (const app of [...include]) include.push(...(await companions(app.dir)))
  return build(root, { include })
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const result = await buildGallery()
  console.log(`✓ ${result.outputs.length + 1} native images in tools/gallery/dist/EFI`)
  console.log('✓ Hybrid UEFI image in tools/gallery/dist/vuefi.iso')
  if (process.argv.includes('--run')) await run(result.iso, 'usb')
}
