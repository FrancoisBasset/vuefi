import { parseStyles } from '../styles.js'
import { keyframes } from '../motion.js'
import { resolveDeclarations } from '../variables.js'
import { expectedUtility } from './candidates.js'
import { matchUtilities, readUtilities } from './rules.js'
import { utilityValues, utilityFields } from './values.js'

export { collectUtilities } from './candidates.js'

// The generated stylesheet is shared, but selectors and their source
// locations belong to a component. Ordinary CSS is an unlayered override.
export function nativeStyles(build, sources, styles, css) {
  const sheet = styles && readUtilities(build, styles, css)
  if (sheet)
    for (const [name, fail] of styles.names) {
      if (!sheet.found.has(name) && expectedUtility(name))
        fail(
          'Unknown Tailwind utility "' +
            name +
            '". Check the class, define it in <style> or configure @theme.'
        )
    }
  for (const source of sources.values()) {
    const local = source.sheets.flatMap((s) => parseStyles(s, source, build))
    local.sort((a, b) => a.score - b.score)
    if (!sheet) {
      source.rules = local
      continue
    }
    for (const frame of sheet.frames) {
      if (source.keyframes.has(frame.params.toLowerCase())) continue
      const fail = (m) => styles.error('@keyframes ' + frame.params + ' · ' + m)
      keyframes(
        source,
        frame,
        (nodes) => {
          const entries = utilityValues(nodes, fail).map((d) => ({ ...d, when: '1' }))
          return [...resolveDeclarations(entries, new Map(build.theme))].map((d) => ({
            ...d,
            fields: utilityFields(d)
          }))
        },
        fail
      )
    }
    source.utilities = matchUtilities(build, source, sheet)
    source.rules = [...source.utilities, ...local]
    if (source.rules.length > 8192)
      source.fail(source.template, 'Use at most 8192 CSS rules per component including Tailwind.')
  }
}
