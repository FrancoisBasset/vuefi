// Host only. Pass complete candidates to the public Tailwind compiler.
// No project-wide filesystem scanning, plugins, network or Preflight.
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'

const require = createRequire(import.meta.url)
let theme
export async function render({ candidates, extensions }) {
  const { compile } = await import('tailwindcss')
  theme ??= readFileSync(require.resolve('tailwindcss/theme.css'), 'utf8')
  const compiler = await compile(theme + '\n@tailwind utilities;\n' + extensions)
  return compiler.build(candidates)
}

// Tailwind's build() accumulates classes. Cache only the resulting CSS,
// never a mutable compiler, so a deleted utility disappears immediately.
const results = new Map()
let bytes = 0
function remember(key, css) {
  if (results.has(key)) return css
  results.set(key, css)
  bytes += key.length + css.length
  while (results.size > 24 || bytes > 2 * 1024 * 1024) {
    const oldest = results.keys().next().value
    bytes -= oldest.length + results.get(oldest).length
    results.delete(oldest)
  }
  return css
}

export async function utilities(styles) {
  if (!styles?.request) return ''
  const key = JSON.stringify(styles.request)
  try {
    return results.get(key) ?? remember(key, await render(styles.request))
  } catch (e) {
    styles.error(e.message)
  }
}

export function utilitiesSync(styles) {
  if (!styles?.request) return ''
  const key = JSON.stringify(styles.request)
  if (results.has(key)) return results.get(key)
  // Only for direct synchronous callers of compile(). Pass data through
  // stdin, never through an interpolated shell command or a temporary file.
  const worker = fileURLToPath(new URL('./sync.js', import.meta.url))
  const child = spawnSync(process.execPath, [worker], {
    input: key,
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
    timeout: 30000
  })
  if (child.status !== 0) styles.error(child.error?.message || child.stderr.trim() || 'Compiler failed.')
  return remember(key, child.stdout)
}
