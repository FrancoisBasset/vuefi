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
  ['departure', 'Video intro and two EFI utilities · requires FFmpeg'],
  ['pulse', 'Frame monitor · live charts and timing inspection'],
  ['lantern', 'Firefly ferry · Canvas game with keyboard and pointer'],
  ['sketch', 'Ink and paper · draw, erase and undo on a Canvas'],
  ['library', 'Stream files from a volume · requires FFmpeg'],
  ['viewer', 'Landscapes · zoom, rotate and open pictures from disk'],
  ['audio', 'Field radio · meters and playlists · requires FFmpeg'],
  ['editor', 'Daybook · text selection, local clipboard and history'],
  ['widgets', 'Field kit · native control gallery · requires FFmpeg'],
  ['motion', 'Form and time · CSS easing, transitions and playback'],
  ['setup', 'Axis · configure this session and inspect firmware'],
  ['orbits', 'Orbit lab · Canvas, SVG and MathML'],
  ['fieldbook', 'Shoreline trail · slots and a live table'],
  ['forms', 'Flight plan · controls, validation and modal review'],
  ['cinema', 'First light · video and sound · requires FFmpeg'],
  ['studio', 'Waveform and frame markers · requires FFmpeg'],
  ['testcard', 'Movie, stereo and pointer checks · no FFmpeg needed'],
  ['devices', 'PCI audio and network report · export to a test drive'],
  ['audio-test', 'Sound check · outputs, channels and master volume'],
  ['large-video', 'Long distance · disk player for movies and split files'],
  ['network', 'Network status · addresses, DNS and reconnect'],
  ['wifi', 'Wi-Fi · scan, choose an access point and join'],
  ['http-client', 'HTTP client · GET, progress and JSON'],
  ['weather', 'Weather · HTTPS, JSON and a local sample'],
  ['remote-gallery', 'Photo journal · remote images, HTTP and JSON'],
  ['streaming', 'Screening room · MP4 over HTTP and a JSON catalog'],
  ['radio', 'Live MP3 · listen to a continuous HTTP stream'],
  ['downloads', 'Download a file · confirm a new copy or verify in memory'],
  ['connected-dashboard', 'Link monitor · traffic, requests and response time'],
  ['usb-network', 'USB Ethernet · tethering, DHCP and HTTPS']
])
const examples = fileURLToPath(new URL('../examples/', import.meta.url))
// Keep the numbers shown in the wizard in sync with the standalone list.
const groups = [
  ['Start here', ['minimal', 'counter', 'hello', 'calculator']],
  ['Video and audio', ['testcard', 'cinema', 'studio', 'audio', 'library', 'audio-test', 'large-video']],
  ['Forms and documents', ['forms', 'widgets', 'fieldbook', 'editor']],
  ['Graphics and games', ['motion', 'orbits', 'sketch', 'viewer', 'game', 'lantern']],
  [
    'Firmware tools',
    ['dashboard', 'diagnostics', 'pulse', 'explorer', 'setup', 'boot', 'departure', 'devices']
  ],
  [
    'Connected',
    [
      'network',
      'wifi',
      'http-client',
      'weather',
      'remote-gallery',
      'streaming',
      'radio',
      'downloads',
      'connected-dashboard',
      'usb-network'
    ]
  ]
]
const names = groups.flatMap(([, items]) => items)

export function listTemplates(log = console.log) {
  let index = 0
  for (const [category, items] of groups) {
    log('\n  ' + category)
    for (const key of items) {
      const n = String(++index).padStart(2)
      log(`   ${n}  ${key.padEnd(13)} ${templates.get(key)}`)
    }
  }
  log('')
}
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
        listTemplates(log)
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
  if (!templates.has(template))
    throw new Error(`Unknown template "${template}". Run vuefi new --list to see all starters.`)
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
  await fs.writeFile(
    path.join(dir, '.gitignore'),
    'dist/\nnode_modules/\n.vuefi/\n.env\n.env.*\n!.env.example\nWIFI.CFG\n'
  )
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
      '- `npm run check` checks components, styles and original media.',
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
