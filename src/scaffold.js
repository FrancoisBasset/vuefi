import fs from 'node:fs/promises'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createInterface } from 'node:readline/promises'

export const galleryTemplates = new Map([
  ['counter', 'Click, count, reset'],
  ['hello', 'Hello UEFI and a name field'],
  ['dashboard', 'Live clock and system cards'],
  ['calculator', 'Integer keypad'],
  ['explorer', 'Read-only volume browser'],
  ['diagnostics', 'Firmware report'],
  ['game', 'Night Shift · four puzzles'],
  ['boot', 'Custom EFI launcher']
])
export const defaultTemplate = 'minimal'
export const templates = new Map([
  [defaultTemplate, 'A name field and a button, no CSS'],
  ...galleryTemplates,
  ['departure', 'Departures · video intro and two bootable utilities (requires FFmpeg)'],
  ['pulse', 'Frame monitor · live timing charts and interactive inspection'],
  ['lantern', 'Firefly ferry · Canvas game with keyboard and pointer controls'],
  ['sketch', 'Ink and paper · draw, erase and undo on a Canvas'],
  ['library', 'Media library · stream files from a volume (requires FFmpeg)'],
  ['viewer', 'Landscapes · zoom, rotate and open pictures from disk'],
  ['audio', 'Field radio · stereo ambience, metering and playlists (requires FFmpeg)'],
  ['editor', 'Daybook · text selection, local clipboard and history'],
  ['widgets', 'Field kit · interactive native control gallery (requires FFmpeg)'],
  ['motion', 'Form and time · CSS easing, transitions and playback'],
  ['setup', 'Axis · configure this session and inspect firmware'],
  ['orbits', 'Orbit lab · Canvas, SVG and MathML'],
  ['fieldbook', 'Shoreline trail · slots and a live table'],
  ['forms', 'Flight plan · controls, validation and modal review'],
  ['cinema', 'First light · video and sound (requires FFmpeg)'],
  ['studio', 'Cue Studio · scrub a waveform and mark video frames (requires FFmpeg)'],
  ['testcard', 'Signal check · movie, stereo and pointer diagnostics without FFmpeg']
])
const examples = fileURLToPath(new URL('../examples/', import.meta.url))
const names = [...templates.keys()]
function nameError(name) {
  if (!/^[a-z0-9][a-z0-9_-]{0,63}$/.test(name) || name === 'node_modules')
    return 'Use a project name of 1–64 lowercase letters, digits, hyphens or underscores. Start with a letter or digit and avoid node_modules.'
  if (existsSync(name)) return `${name} already exists. Pick a new name to preserve its contents.`
}

export async function scaffold(name, template, { yes = false, log = console.log } = {}) {
  const invalid = name !== undefined && nameError(name)
  if (invalid) throw new Error(invalid)
  if (process.stdin.isTTY && process.stdout.isTTY && !process.env.CI && !yes && (!name || !template)) {
    const rl = createInterface({ input: process.stdin, output: process.stdout })
    const ask = async (label, fallback) =>
      (await rl.question(`  ◆  ${label} (${fallback})  `)).trim() || fallback
    try {
      while (!name) {
        const answer = await ask('Project name', 'my-first-app')
        const issue = nameError(answer)
        if (issue) log('     ' + issue)
        else name = answer
      }
      if (!template) {
        log('')
        names.forEach((key, index) => log(`     ${index + 1}  ${key.padEnd(14)} ${templates.get(key)}`))
        log('')
        while (!template) {
          const answer = await ask('Template name or number', defaultTemplate)
          const choice = names[Number(answer) - 1] ?? answer
          if (templates.has(choice)) template = choice
          else log(`     Choose a name from the list or a number from 1 to ${names.length}.`)
        }
      }
    } finally {
      rl.close()
    }
  }
  name ??= 'my-first-app'
  template ??= defaultTemplate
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
      '- `npm run build` writes `dist/EFI/BOOT/BOOTX64.EFI` and the hybrid UEFI image `dist/vuefi.iso`.',
      '- `npm run qemu -- --media usb` boots the ISO as a virtual USB drive in QEMU with OVMF.',
      '- `npm run qemu -- --media cdrom` uses the optical boot path.',
      '',
      'Writing an ISO to a USB drive erases it. Read the [firmware guide](https://github.com/FrancoisBasset/vuefi/blob/master/docs/uefi.md) first.',
      '',
      'Use Tab or the arrow keys to navigate, Enter to activate, Esc to exit.',
      ''
    ].join('\n')
  )
  return { name, template }
}
