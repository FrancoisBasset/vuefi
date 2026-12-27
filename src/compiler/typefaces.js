// Load trusted project fonts on the build host. The EFI never contains
// a parser for SFNT, CFF, WOFF or TrueType bytecode.
import fs from 'node:fs'
import path from 'node:path'
import opentype from 'opentype.js'

const families = new Set(['inter', 'system-ui', 'sans-serif', 'monospace'])
const weights = new Map([
  ['normal', 0],
  ['400', 0],
  ['bold', 1],
  ['700', 1]
])

export function typeface(build, source, rule, point, fail) {
  const values = new Map()
  for (const entry of rule.nodes) {
    if (entry.type === 'comment') continue
    if (
      entry.type !== 'decl' ||
      entry.important ||
      !['src', 'font-family', 'font-style', 'font-weight'].includes(entry.prop) ||
      values.has(entry.prop)
    )
      fail('Use one font-family, src, font-weight and font-style per @font-face.')
    values.set(entry.prop, entry.value.trim())
  }
  const name = values
    .get('font-family')
    ?.replace(/^["'](.*)["']$/, '$1')
    .toLowerCase()
  if (!name || !/^[a-z][a-z0-9 _-]{0,62}$/.test(name) || families.has(name))
    fail('Give @font-face a distinct font-family name.')
  const weight = weights.get(values.get('font-weight')?.toLowerCase() || 'normal')
  if (weight === undefined || !['normal', undefined].includes(values.get('font-style')))
    fail('Use normal style with weight normal, 400, bold or 700.')
  const match =
    /^url\(\s*(["']?)([^"']+\.(?:otf|ttf|woff))\1\s*\)(?:\s+format\((["']?)(?:opentype|truetype|woff)\3\))?$/i.exec(
      values.get('src') || ''
    )
  if (!match) fail('Use a local or pinned TTF, OTF or WOFF file in src: url("./Font.ttf").')
  const file = source.resolve(match[2], point, path.extname(match[2]))
  if (fs.statSync(file).size > 16 * 1024 * 1024) fail('Use a font up to 16 MiB.')
  let family = source.families.get(name)
  if (!family) {
    if (build.families.length >= 16) fail('Use at most 16 custom families.')
    family = { id: build.families.length + 1, fonts: [] }
    build.families.push(family)
    source.families.set(name, family)
  }
  if (family.fonts[weight]) fail('Use each family and weight once in this component.')
  let font
  try {
    font = opentype.loadSync(file)
    if (!font?.unitsPerEm || !font.tables?.cmap || !font.glyphs.length) throw Error()
  } catch {
    fail('Could not decode ' + path.basename(file) + '. Use a valid static OpenType or TrueType font.')
  }
  family.fonts[weight] = font
  build.dependencies.add(file)
}
export function resolveFamily(source, names, fail) {
  for (const key of names) {
    if (families.has(key)) return { family: 0, mono: Number(key === 'monospace') }
    const match = source.families.get(key)
    if (match) return { family: match.id, mono: 0 }
  }
  fail('Unknown font-family. Declare @font-face first or use Inter, system-ui, sans-serif or monospace.')
}
