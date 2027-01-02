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
const tailwindTemplates = new Map([
  ['tailwind', 'System dashboard · light and dark themes'],
  ['tw-wifi', 'Wi-Fi · network list and secure input'],
  ['tw-calculator', 'Integer keypad · grid and key feedback'],
  ['tw-explorer', 'File browser · volumes and folders'],
  ['tw-boot', 'Boot launcher · two companion apps'],
  ['tw-gallery', 'Landscapes · filters and slideshow'],
  ['tw-player', 'Movie player · captions · requires FFmpeg']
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
  ['usb-network', 'USB Ethernet · tethering, DHCP and HTTPS'],
  ...tailwindTemplates,
  ['router', 'Waypost · trail atlas with pages, parameters and history'],
  ['three', 'Facet · animated 3D scenes and a local glTF model']
])
// A PC kit is composed at creation time from the separately usable
// examples. The gallery lists each example once and needs no kit variants.
export const projectTemplates = new Map([
  ...templates,
  ['pc-kit', 'Hardware, media and three network modes on one USB drive']
])
const examples = fileURLToPath(new URL('../examples/', import.meta.url))
// Keep the numbers shown in the wizard in sync with the standalone list.
const connected = [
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
const groups = [
  ['Start here', ['minimal', 'counter', 'hello', 'calculator']],
  ['Video and audio', ['testcard', 'cinema', 'studio', 'audio', 'library', 'audio-test', 'large-video']],
  ['Forms and documents', ['forms', 'widgets', 'fieldbook', 'editor']],
  ['Graphics and games', ['motion', 'orbits', 'sketch', 'viewer', 'game', 'lantern']],
  [
    'Firmware tools',
    ['dashboard', 'diagnostics', 'pulse', 'explorer', 'setup', 'boot', 'departure', 'devices']
  ],
  ['Connected', connected],
  ['Collections', ['pc-kit']],
  ['Tailwind CSS', [...tailwindTemplates.keys()]],
  ['Navigation', ['router']],
  ['3D', ['three']]
]
const names = groups.flatMap(([, items]) => items)

export function listTemplates(log = console.log) {
  let index = 0
  for (const [category, items] of groups) {
    log('\n  ' + category)
    for (const key of items) {
      const n = String(++index).padStart(2)
      log(`   ${n}  ${key.padEnd(13)} ${projectTemplates.get(key)}`)
    }
  }
  log('')
}
function nameError(name) {
  if (!/^[a-z0-9][a-z0-9_-]{0,63}$/.test(name) || name === 'node_modules')
    return 'Use a project name of 1–64 lowercase letters, digits, hyphens or underscores. Start with a letter or digit and avoid node_modules.'
  if (existsSync(name)) return `${name} already exists. Pick a new name to preserve its contents.`
}

const networkTemplates = new Map([
  ['wifi', 'wifi'],
  ['usb', 'usb-network'],
  ['ethernet', 'network']
])
function dedicatedInterface(template) {
  return ['wifi', 'tw-wifi'].includes(template) ? 'wifi' : template === 'usb-network' ? 'usb' : undefined
}

const privateWifiGuide = [
  '',
  '### Optional private Wi-Fi ISO',
  '',
  '1. Run `npx vuefi wifi` once. It saves the driver in `vuefi.config.json` and keeps existing values in `.env`.',
  '2. Edit `WIFI_SSID` and `WIFI_PASSWORD` in `.env`. Keep the quotes around values containing # or spaces.',
  '3. Run `npx vuefi build` and boot `dist/private/<project>.iso`. For the Acer ACPI target use `dist/acer-app/private/<project>.iso`. Rebuild after changing networks.',
  '',
  '**The private ISO and any drive made from it contain your password in plain text.** Keep both private.',
  'For sharing, run `npx vuefi build --public` and use only the public image printed by the CLI. See the [Wi-Fi guide](https://github.com/FrancoisBasset/vuefi/blob/master/docs/wifi.md).',
  ''
]

function networkGuide(kind, template) {
  if (template === 'pc-kit')
    return [
      '## PC Kit',
      '',
      'Build once. Copy all of `dist/EFI` to an empty FAT32 test drive. The menu opens the applications in `apps/`.',
      'Use 1 for hardware (F8 checks drivers), 2 for sound and 3 for local films. Esc returns to the menu.',
      'F1 selects Ethernet, F2 Wi-Fi and F3 USB tethering (RNDIS). Then press 4 to test the connection, 5 for HTTP, 6 for video or 7 for radio.',
      'For Wi-Fi, manual input stays in tool 4. Tools 5–7 use the profile from the private ISO. Each tool starts its own connection.',
      'Use `npx vuefi dev apps/usb-video` to preview a single tool. Use `npx vuefi run --network nat --audio hda` for the whole kit with virtual Ethernet and USB.',
      '',
      ...networkGuide(kind ?? 'wifi', 'wifi')
    ]
  if (kind === 'acer9560')
    return [
      '## Acer PH317-52 · experimental Wi-Fi station',
      '',
      'Only for Insyde V1.26 and the Intel 9560 (8086:A370 / 8086:0034 revision 10).',
      'The Vue component launches a separate EFI application. Confirmation ends UEFI boot services.',
      'On the Acer, press F2 to open the station, then F2 and Enter to scan for nearby networks.',
      'F3 takes a name and password before handoff. F5 reads the optional profile below.',
      'For direct boot, run `npx vuefi network --acer9560` and use `dist/acer9560/<project>.iso` or `dist/acer9560/private/<project>.iso` after Wi-Fi setup.',
      'See the [hardware guide](https://github.com/FrancoisBasset/vuefi/blob/master/docs/acer9560.md) for the USB layout.',
      'Choose a visible open or WPA2-Personal (CCMP) network. F10 powers off. The session ends after five minutes without a key.',
      'The connection belongs to the station. The Vue launcher cannot use it for fetch.',
      ...privateWifiGuide
    ]
  if (kind === 'intel9560')
    return [
      '## Intel Wireless-AC 9560 · experimental',
      '',
      'Build for PCI 8086:A370, subsystem 8086:0034, revision 10. Keep the whole dist/EFI directory together on a FAT32 drive.',
      'Use a visible WPA2-Personal (AES) or open network. The browser and QEMU cannot test a physical radio.',
      'If the radio is blocked, check airplane mode. On Linux, `vuefi network` shows Wi-Fi switches. Their state can change at UEFI startup.',
      'Acer PH317-52 with Insyde V1.26 can use the separate [ACPI station](https://github.com/FrancoisBasset/vuefi/blob/master/docs/acer9560.md).',
      dedicatedInterface(template) === 'wifi'
        ? 'Use Scan to retry after the switch opens, then select your network. F5 uses the optional profile.'
        : 'You can include a private network profile in the ISO.',
      ...privateWifiGuide
    ]
  if (kind === 'wifi')
    return [
      '## Wi-Fi on a physical PC',
      '',
      'Your firmware must provide Wi-Fi 2. QEMU NAT and the browser preview do not expose a Wi-Fi radio.',
      dedicatedInterface(template) === 'wifi'
        ? 'You can choose an access point and enter the password in the app.'
        : 'The firmware app reads the profile from the boot drive at startup.',
      ...privateWifiGuide
    ]
  if (kind === 'usb' || kind === 'ethernet')
    return [
      '## Network',
      '',
      kind === 'usb'
        ? 'Enable RNDIS tethering on a trusted USB device. Data charges may apply.'
        : 'Connect an Ethernet cable. The firmware needs a compatible SNP driver.',
      'Use `npx vuefi run --network nat` for QEMU. The [network guide](https://github.com/FrancoisBasset/vuefi/blob/master/docs/network.md) describes the demo server and the firmware drivers.',
      ''
    ]
  return []
}

function starterFile(file) {
  const name = path.basename(file).toLowerCase()
  if (name === '.env.example') return true
  return (
    !['dist', 'node_modules', '.vuefi', '.env', 'wifi.cfg'].includes(name) &&
    !name.endsWith('.iso') &&
    !name.startsWith('.env.')
  )
}

async function copyStarter(dir, template, adapter) {
  const starter = path.join(examples, template)
  if (adapter === 'acer9560') {
    await fs.copyFile(new URL('../tools/acer9560/App.vue', import.meta.url), path.join(dir, 'App.vue'))
    for (const name of ['vuefi.config.json', '.env.example'])
      await fs.copyFile(path.join(starter, name), path.join(dir, name))
    return
  }
  await fs.cp(starter, dir, {
    recursive: true,
    filter: starterFile
  })
  const intel = adapter === 'intel9560'
  if (intel && dedicatedInterface(template) === 'wifi') {
    const file = path.join(dir, 'vuefi.config.json')
    const config = JSON.parse(await fs.readFile(file, 'utf8'))
    config.network.driver = adapter
    await fs.writeFile(file, JSON.stringify(config, null, 2) + '\n')
  }
  if (adapter && !dedicatedInterface(template)) {
    // Templates carry variable references only. Wi-Fi setup is explicit.
    const options = intel ? { preferredInterface: 'wifi', driver: adapter } : { preferredInterface: adapter }
    if (options.preferredInterface === 'wifi') {
      options.autoReconnect = false
      options.wifi = { ssid: '${WIFI_SSID}', password: '${WIFI_PASSWORD}', security: 'wpa2', hidden: false }
      await fs.copyFile(path.join(examples, 'wifi', '.env.example'), path.join(dir, '.env.example'))
    }
    await fs.writeFile(
      path.join(dir, 'vuefi.config.json'),
      JSON.stringify({ network: options }, null, 2) + '\n',
      { flag: 'wx' }
    )
  }
}

async function copyPcKit(dir, wifiDriver) {
  await fs.copyFile(new URL('../tools/pc/App.vue', import.meta.url), path.join(dir, 'App.vue'))
  const apps = path.join(dir, 'apps')
  await fs.mkdir(apps)
  for (const name of ['devices', 'audio-test', 'large-video', 'network', 'wifi', 'usb-network'])
    await copyStarter(path.join(apps, name), name, name === 'wifi' ? wifiDriver : undefined)
  for (const adapter of networkTemplates.keys()) {
    for (const [suffix, template] of [
      ['http', 'http-client'],
      ['video', 'streaming'],
      ['radio', 'radio']
    ])
      await copyStarter(
        path.join(apps, adapter + '-' + suffix),
        template,
        adapter === 'wifi' && wifiDriver ? wifiDriver : adapter
      )
  }
  // Prepare one optional boot profile at the kit root. The menu itself
  // has no network calls. Every tool is a separate native application.
  for (const file of ['vuefi.config.json', '.env.example'])
    await fs.copyFile(path.join(apps, 'wifi', file), path.join(dir, file))
}

export async function scaffold(name, template, { yes = false, log = console.log, network } = {}) {
  if (network !== undefined) {
    if (network === 'acer9560' && template !== undefined && template !== 'wifi')
      throw new Error(
        'The acer9560 station needs the wifi starter. Use vuefi new station --network acer9560.'
      )
    if (!['intel9560', 'acer9560'].includes(network) && !networkTemplates.has(network))
      throw new Error(
        'Choose wifi, usb or ethernet, or the experimental intel9560 driver or acer9560 station with vuefi new --network.'
      )
    template ??= networkTemplates.get(network) ?? 'wifi'
  }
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
          if (projectTemplates.has(choice)) template = choice
          else log(`     Choose a name from the list or a number from 1 to ${names.length}.`)
        }
      }
    } finally {
      rl.close()
    }
  }
  name ??= 'my-first-app'
  template ??= defaultTemplate
  if (!projectTemplates.has(template))
    throw new Error(`Unknown template "${template}". Run vuefi new --list to see all starters.`)
  const dedicated = dedicatedInterface(template)
  if (network !== undefined) {
    // The kit retains all three interfaces. Only its Wi-Fi tools may opt in.
    const intelKit = template === 'pc-kit' && network === 'intel9560'
    if (!intelKit && !dedicated && !connected.includes(template))
      throw new Error('Choose a Connected template with --network. Try -t streaming or -t http-client.')
    if (
      dedicated &&
      network !== dedicated &&
      !(['intel9560', 'acer9560'].includes(network) && dedicated === 'wifi')
    )
      throw new Error('The ' + template + ' starter requires --network ' + dedicated + '.')
  }
  const adapter = network ?? dedicated
  const dir = path.resolve(name)
  try {
    await fs.mkdir(dir)
  } catch (error) {
    if (error.code === 'EEXIST')
      throw new Error(`${name} already exists. Pick a new name to preserve its contents.`)
    throw error
  }
  const manifest = {
    name,
    private: true,
    version: '0.1.0',
    scripts: {
      dev: 'vuefi dev',
      build: 'vuefi build',
      check: 'vuefi check',
      deps: 'vuefi deps',
      qemu: 'vuefi run'
    },
    devDependencies: { vuefi: 'https://codeload.github.com/FrancoisBasset/vuefi/tar.gz/refs/heads/master' }
  }
  if (template === 'router') manifest.scripts.routes = 'vuefi routes'
  if (
    template === 'pc-kit' ||
    ((connected.includes(template) || dedicated === 'wifi') && !['usb', 'ethernet'].includes(adapter))
  )
    manifest.scripts.wifi = 'vuefi wifi'
  if (template === 'pc-kit') await copyPcKit(dir, network)
  else await copyStarter(dir, template, adapter)
  await fs.writeFile(path.join(dir, 'package.json'), JSON.stringify(manifest, null, 2) + '\n')
  await fs.writeFile(
    path.join(dir, '.gitignore'),
    'node_modules/\n.env.*\n!.env.example\n.env\n.vuefi/\nWIFI.CFG\ndist/\n*.iso\n'
  )
  await fs.writeFile(
    path.join(dir, 'README.md'),
    [
      '# ' + name,
      '',
      'Built with [VueFI](https://github.com/FrancoisBasset/vuefi) · ' + projectTemplates.get(template),
      '',
      'Edit App.vue. If this project has moved away from the original VueFI installation, run `npm install` first.',
      '',
      ...(template === 'three'
        ? [
            'Use F1, F2 and F3 to switch scenes, P to pause and the arrow keys to rotate. The bundled Three adapter works offline. [3D guide](https://github.com/FrancoisBasset/vuefi/blob/master/docs/three.md).',
            ''
          ]
        : []),
      ...(template === 'router'
        ? [
            'Run `npm run routes` to see the atlas. Edit `pages/index.vue` or `pages/trails/[id].vue`, then open `/#/trails/lake?view=profile` in the preview. [Routing guide](https://github.com/FrancoisBasset/vuefi/blob/master/docs/routing.md).',
            ''
          ]
        : []),
      'Tailwind CSS is ready. Try `class="p-4 text-blue-600"` or read the [native utility guide](https://github.com/FrancoisBasset/vuefi/blob/master/docs/tailwind.md).',
      '',
      '- `npm run dev` starts the live preview server. Compatible style edits preserve refs.',
      '- `npm run check` checks components, styles and original media.',
      '- `npm run build` writes the production `dist/EFI/BOOT/BOOTX64.EFI` and a hybrid UEFI image. By default the image is `dist/' +
        name +
        '.iso`.',
      '- `npm run build -- --dev` keeps runtime diagnostics and writes separate files under `dist/dev/`.',
      '- `npm run qemu -- --media usb` boots a development ISO as a virtual USB drive in QEMU with OVMF.',
      '- `npm run qemu -- --media cdrom` uses the optical boot path.',
      '',
      ...networkGuide(adapter, template).map((line) => line.replaceAll('<project>', name)),
      'Writing an ISO to a USB drive erases it. Read the [firmware guide](https://github.com/FrancoisBasset/vuefi/blob/master/docs/uefi.md) first.',
      '',
      'Use Tab or the arrow keys to navigate, Enter to activate, Esc to exit.',
      ''
    ].join('\n')
  )
  return { name, template, network: adapter }
}
