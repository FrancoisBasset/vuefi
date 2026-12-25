import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createInterface } from 'node:readline/promises'

export const templates = new Map([
  ['counter', 'Click, count, reset'],
  ['hello', 'Hello UEFI and a name field'],
  ['dashboard', 'Live clock and system cards'],
  ['calculator', 'Integer keypad'],
  ['explorer', 'Read-only volume browser'],
  ['diagnostics', 'Firmware report'],
  ['game', 'Night Shift · four puzzles'],
  ['boot', 'Custom EFI launcher']
])
const examples = fileURLToPath(new URL('../examples/', import.meta.url))
const validName = (name) => /^[a-z0-9][a-z0-9_-]{0,63}$/.test(name) && name !== 'node_modules'
const names = [...templates.keys()]

export async function scaffold(name, template, { yes = false, log = console.log } = {}) {
  if (process.stdin.isTTY && process.stdout.isTTY && !yes && (!name || !template)) {
    const rl = createInterface({ input: process.stdin, output: process.stdout })
    const ask = async (label, fallback) =>
      (await rl.question(`  ◆  ${label} (${fallback})  `)).trim() || fallback
    try {
      if (!name) name = await ask('Project name', 'my-first-app')
      if (!template) {
        log('')
        names.forEach((key, index) => log(`     ${index + 1}  ${key.padEnd(14)} ${templates.get(key)}`))
        log('')
        const answer = await ask('Template name or number', 'counter')
        template = names[Number(answer) - 1] ?? answer
      }
    } finally {
      rl.close()
    }
  }
  name ??= 'my-first-app'
  template ??= 'counter'
  if (!validName(name))
    throw new Error(
      'Use a project name of 1–64 lowercase letters, digits, hyphens or underscores. Start with a letter or digit.'
    )
  if (!templates.has(template)) throw new Error('Pick a template from ' + names.join(', ') + '.')
  const dir = path.resolve(name)
  try {
    await fs.mkdir(dir)
  } catch (error) {
    if (error.code === 'EEXIST')
      throw new Error(`${name} already exists. Pick a new name to preserve its contents.`)
    throw error
  }
  const starter = path.join(examples, template)
  const manifest = {
    name,
    private: true,
    version: '0.1.0',
    scripts: { dev: 'vuefi dev', build: 'vuefi build', check: 'vuefi check', qemu: 'vuefi run' },
    devDependencies: { vuefi: 'https://codeload.github.com/FrancoisBasset/vuefi/tar.gz/refs/heads/master' }
  }
  await fs.cp(starter, dir, {
    recursive: true,
    filter: (file) => !['dist', 'node_modules', '.vuefi'].includes(path.basename(file))
  })
  await fs.writeFile(path.join(dir, 'package.json'), JSON.stringify(manifest, null, 2) + '\n')
  await fs.writeFile(path.join(dir, '.gitignore'), 'dist/\nnode_modules/\n.vuefi/\n')
  await fs.writeFile(
    path.join(dir, 'README.md'),
    [
      '# ' + name,
      '',
      'Built with [VueFI](https://github.com/FrancoisBasset/vuefi) · ' + templates.get(template),
      '',
      'Edit App.vue. If this project has moved away from the original VueFI installation, run `npm install` first.',
      '',
      '- `npm run dev` starts the live preview server. Compatible style edits preserve refs.',
      '- `npm run check` checks components and styles.',
      '- `npm run build` writes `dist/EFI/BOOT/BOOTX64.EFI`.',
      '- `npm run qemu` boots in QEMU with OVMF (optional).',
      '',
      'Use Tab or the arrow keys to navigate, Enter to activate, Esc to exit.',
      ''
    ].join('\n')
  )
  return { name, template }
}
