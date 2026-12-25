// Assemble the example volume using the same build path as a multi-image project.
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { build, companions } from '../src/build.js'
import { templates } from '../src/scaffold.js'
import { run } from '../src/qemu.js'

export const gallery = fileURLToPath(new URL('./gallery/', import.meta.url))
const example = (name) => fileURLToPath(new URL('../examples/' + name, import.meta.url))

export async function buildGallery(root = gallery) {
  const include = [...templates.keys()].map((name) => ({ name, dir: example(name) }))
  for (const app of [...include]) include.push(...(await companions(app.dir)))
  return build(root, { include })
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const result = await buildGallery()
  if (process.argv.includes('--json')) console.log(JSON.stringify([result.output, ...result.outputs]))
  else console.log(`✓ ${result.outputs.length + 1} native images in tools/gallery/dist/EFI`)
  if (process.argv.includes('--run')) await run(path.join(gallery, 'dist'))
}
