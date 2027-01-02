#!/usr/bin/env node
import { parseArgs } from 'node:util'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { defaultTemplate, listTemplates, scaffold, projectTemplates } from '../src/scaffold.js'

const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url)))
const tty = process.stdout.isTTY && !process.env.CI
const color = tty && !('NO_COLOR' in process.env) && process.env.TERM !== 'dumb'
const tone = (code, text) => (color ? `\x1b[${code}m${text}\x1b[0m` : text)
const mint = (text) => tone('38;5;85', text)
const dim = (text) => tone('2', text)
const log = console.log
const badge = mint('  ▾ VueFI') + dim('  ' + version)
function help() {
  log(`
${badge}     From a Vue component to bare metal.

  ${mint('vuefi new')} [name] [-t template] [-y]    Create a project
  ${mint('vuefi new --list')}                       Browse starter projects by category
  ${mint('vuefi dev')} [dir] [--port 5173]          Start the live development preview
  ${mint('vuefi check')} [dir]                      Check syntax, types and assets
  ${mint('vuefi deps')} [dir]                       List modules, versions and native adapters
  ${mint('vuefi cache clean')}                      Clear this project's downloaded modules, keep the lock
  ${mint('vuefi routes')} [dir]                     List routes, page files, names and redirects
  ${mint('vuefi build')} [dir] [--no-iso]           Write production EFI and ISO files under dist/
  ${mint('vuefi build --dev')} [dir]                Keep firmware diagnostics under dist/dev/
  ${mint('vuefi wifi')} [dir]                       Detect Wi-Fi, save the driver and prepare .env
  ${mint('vuefi run')} [dir] [--media usb]          Boot a development build under QEMU + OVMF
  ${mint('vuefi media')} <file>                     Prepare a VFM or MP4 for a file picker
  ${mint('vuefi asset')} <https-url>               Pin an SVG or font for offline builds
  ${mint('vuefi devices')}                          List host audio and network controllers
  ${mint('vuefi audio')}                            Inspect audio devices and codecs
  ${mint('vuefi network')}                          Inspect network controllers
  ${mint('vuefi network --demo')} [--port 8181]     Serve the local network examples
  ${mint('vuefi network --acer9560')}              Build a standalone ACPI Wi-Fi station for PH317-52
  ${mint('vuefi network --prepare')}                Export a loose profile for a FAT folder
  ${mint('vuefi doctor')}                           Check installed tools
  ${mint('vuefi help')}                             Show this guide

  -t, --template   Choose a starter by name, e.g. testcard for video and sound
  -y, --yes        Skip questions (defaults to my-first-app and ${defaultTemplate})
  --dev            Enable runtime diagnostics and their shortcuts (build only)
  --offline        Resolve CDN modules from the project cache only
  --frozen-lockfile  Refuse new CDN URLs outside vuefi.lock.json
  --public         Build <project>.iso without a Wi-Fi profile (build or network --acer9560)
  --no-iso         Write EFI files and sidecars, leaving an existing ISO untouched
  --media-storage  Override video and audio placement for build/run (auto, embedded or external)
  --video          Offer one local MP4, MOV or M4V with network --demo
  --sha256         Verify the public asset against a known SHA-256 digest
  --quality        Video size for media (compact, standard, high, hd or fullhd)
  --fps            Frame rate for media (1 to 50, default 24)
  --compression    Video storage for media (adaptive, jpeg or h264)
  --inspect        Test original video playback and FAT32 limits without converting
  --split          Verify and split an original MP4 into 1 GiB parts for FAT
  --vfm1           Create media for players built before VueFI 0.25
  --media          Boot the ISO as usb (default) or cdrom, or use folder to expose dist/dev
  --network        new: wifi, usb, ethernet, intel9560 or acer9560 (PH317-52)
                   wifi: auto (detect again), firmware, intel9560 or acer9560
                   build, check: use network.driver by default, or force acer9560
                   run: QEMU networking (nat or none, default none)
                   dev: simulate auto, slow or offline (default auto)
  --audio          Choose a QEMU sound card for run (auto, ac97, hda or none)
  -h, --help       Show help             -v, --version   Show version

  ${dim('Try it')}
    npx vuefi new orbit -t dashboard
    cd orbit
    npx vuefi dev
    npx vuefi build

  Tailwind CSS is built in. Try vuefi new my-app -t tailwind
  Set "tailwind" to false in vuefi.config.json to disable utilities.

  ${dim('Tab to focus · Enter to activate · Esc to leave the app')}
`)
}

function privateNotice() {
  log('  Private ISO · Wi-Fi credentials are stored in plain text. Keep the image and drive private.')
  log('  Use --public to build a separate ISO without the Wi-Fi profile.')
}

function progress() {
  const symbols = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏']
  let stage,
    i = 0
  function draw() {
    if (stage && tty && color)
      process.stdout.write(`\r\x1b[2K  ${mint(symbols[i++ % symbols.length])}  ${stage}`)
  }
  const timer = color ? setInterval(draw, 85) : null
  return {
    set(label) {
      stage = label
      draw()
    },
    stop() {
      clearInterval(timer)
      if (color) process.stdout.write('\r\x1b[2K')
    }
  }
}
async function doctor() {
  const { toolchain } = await import('../src/build.js')
  const { firmware, qemuReady } = await import('../src/qemu.js')
  const chain = toolchain()
  log(badge, '\n')
  log('  Node       ' + process.version + ' · ' + process.platform + '/' + process.arch)
  const bundled = chain.cc.length === 2
  for (const [tool, args] of bundled
    ? [[chain.cc[0], ['version']]]
    : Object.values(chain)
        .filter(Array.isArray)
        .map((x) => [x[0], ['--version']])) {
    const result = spawnSync(tool, args, { env: chain.env, encoding: 'utf8', timeout: 10000 })
    if (result.status !== 0)
      throw new Error('Cannot start ' + tool + '. Reinstall with npm install --include=optional.')
    log('  ' + (bundled ? 'Zig' : tool).padEnd(11) + result.stdout.split('\n')[0])
  }
  log('  QEMU       ' + (qemuReady() ? 'available' : 'optional · install qemu-system-x86_64 for run'))
  log('  OVMF       ' + (firmware()?.code ?? 'optional · set VUEFI_OVMF for run'))
  for (const [name, bin] of [
    ['FFmpeg', process.env.VUEFI_FFMPEG || 'ffmpeg'],
    ['ffprobe', process.env.VUEFI_FFPROBE || 'ffprobe']
  ]) {
    const available = spawnSync(bin, ['-version'], { stdio: 'ignore', timeout: 4000 }).status === 0
    log(
      '  ' +
        name.padEnd(11) +
        (available ? 'available' : 'optional · install FFmpeg for automatic conversion')
    )
  }
}
async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    strict: true,
    options: {
      template: { type: 'string', short: 't' },
      list: { type: 'boolean' },
      yes: { type: 'boolean', short: 'y' },
      port: { type: 'string' },
      'no-iso': { type: 'boolean' },
      offline: { type: 'boolean' },
      'frozen-lockfile': { type: 'boolean' },
      dev: { type: 'boolean' },
      public: { type: 'boolean' },
      media: { type: 'string' },
      audio: { type: 'string' },
      network: { type: 'string' },
      prepare: { type: 'boolean' },
      acer9560: { type: 'boolean' },
      demo: { type: 'boolean' },
      video: { type: 'string' },
      sha256: { type: 'string' },
      quality: { type: 'string' },
      fps: { type: 'string' },
      compression: { type: 'string' },
      vfm1: { type: 'boolean' },
      split: { type: 'boolean' },
      inspect: { type: 'boolean' },
      'media-storage': { type: 'string' },
      help: { type: 'boolean', short: 'h' },
      version: { type: 'boolean', short: 'v' }
    }
  })
  const [command = 'help', arg] = positionals
  // An omitted target uses network.driver. QEMU always uses virtual hardware.
  let acerApp
  if (command === 'run') acerApp = false
  if ((command === 'build' || command === 'check') && values.network === 'acer9560') acerApp = true
  if (values.version) return log(version)
  if (values.help || command === 'help') return help()
  const modules = { offline: !!values.offline, frozen: !!values['frozen-lockfile'] }
  if (
    (modules.offline || modules.frozen) &&
    !['dev', 'check', 'build', 'run', 'routes', 'deps'].includes(command)
  )
    throw new Error('Use module options with dev, build, check, run, routes or deps.')
  if (positionals.length > 2 || (['doctor', 'network', 'audio', 'devices'].includes(command) && arg))
    throw new Error('Unexpected argument. See vuefi help.')
  if (
    (command !== 'new' && (values.yes || values.template !== undefined || values.list)) ||
    (!values.demo && values.video !== undefined) ||
    (command !== 'asset' && values.sha256 !== undefined) ||
    (command !== 'network' && (values.prepare || values.demo || values.acer9560)) ||
    [values.prepare, values.demo, values.acer9560].filter(Boolean).length > 1 ||
    (command !== 'dev' && !values.demo && values.port !== undefined) ||
    (command !== 'build' && (values['no-iso'] || values.dev)) ||
    (values.public && (values['no-iso'] || (command !== 'build' && !values.acer9560))) ||
    (command !== 'media' &&
      (values.quality !== undefined ||
        values.fps !== undefined ||
        values.compression !== undefined ||
        values.vfm1 ||
        values.split ||
        values.inspect)) ||
    (command !== 'run' && (values.media !== undefined || values.audio !== undefined)) ||
    (!['dev', 'run', 'new', 'wifi'].includes(command) && !acerApp && values.network !== undefined) ||
    (!['run', 'build'].includes(command) && values['media-storage'] !== undefined)
  )
    throw new Error('Option unavailable for ' + command + '. See vuefi help.')
  if (command === 'doctor') return doctor()
  if (command === 'asset') {
    const { importAsset } = await import('../src/assets.js')
    const result = await importAsset(process.cwd(), arg, values.sha256)
    log(
      badge +
        '   ' +
        (result.reused ? 'Verified local copy' : 'Saved offline copy') +
        ' · ' +
        result.size +
        ' bytes'
    )
    log('  ' + path.relative(process.cwd(), result.file))
    log('  SHA-256  ' + result.hash)
    return
  }
  if (command === 'wifi') {
    const { setupWifi } = await import('../src/wifi.js')
    const { isoName } = await import('../src/media/name.js')
    const project = path.resolve(arg ?? '.')
    const { pending, driver } = await setupWifi(project, { driver: values.network })
    log(badge + '   ' + mint('✓') + '  Wi-Fi setup · vuefi.config.json + .env')
    log('  network.driver = ' + driver + ' · vuefi build and check use this setting.')
    if (driver === 'acer9560')
      log('  PH317-52 · Insyde V1.26 · A valid boot profile ends UEFI boot services without confirmation.')
    log(
      pending.length
        ? '  Fill in ' + pending.join(' and ') + ' in .env. Existing values are preserved.'
        : '  Existing settings preserved. Edit .env to change networks.'
    )
    log(
      '  Run vuefi build to create dist/' +
        (driver === 'acer9560' ? 'acer-app/' : '') +
        'private/' +
        (await isoName(project)) +
        '.'
    )
    privateNotice()
    return
  }
  if (command === 'network' && values.acer9560) {
    const { buildAcerStation } = await import('../src/build.js')
    const spinner = progress()
    let result
    try {
      result = await buildAcerStation(process.cwd(), spinner.set, { public: values.public })
    } finally {
      spinner.stop()
    }
    log(badge + '   Experimental Intel 9560 station · Acer Predator PH317-52 · Insyde V1.26')
    log('  ' + mint('✓') + '  ' + path.relative(process.cwd(), result.iso))
    if (result.privateIso) {
      privateNotice()
      log('  Boot the private ISO. Press F5 and confirm with Enter to use its Wi-Fi profile.')
    } else log('  Boot the ISO or copy dist/acer9560/EFI to a test USB drive. No profile included.')
    log('  Press F2 in the station and confirm with Enter to scan. F10 powers off.')
    log('  Confirmation ends UEFI boot services. The station shuts down the PC on exit.')
    return
  }
  if (command === 'network' && values.demo) {
    const port = Number(values.port ?? 8181)
    if (!Number.isInteger(port) || port < 1 || port > 65535)
      throw new Error('Choose a port between 1 and 65535.')
    const { demoServer } = await import('../src/dev/demo.js')
    const demo = await demoServer(port, (line) => log('  ' + line), values.video)
    log(badge + '   Local examples · Ctrl+C to stop')
    log('  Preview   http://127.0.0.1:' + port + '/status')
    log('  QEMU      http://10.0.2.2:' + port + '/status · run --network nat')
    log('  Samples   /weather · /photos · /videos · /radio')
    if (demo.video) {
      log('  Your film ' + demo.video + ' · accessible on this computer until you stop the server')
      log('  Open the streaming starter and choose Get films → Your film')
    }
    for (const sig of ['SIGINT', 'SIGTERM']) process.once(sig, () => void demo.close())
    return
  }
  if (command === 'network' && values.prepare) {
    const { prepareWifi } = await import('../src/wifi.js')
    await prepareWifi(process.cwd())
    log('  Wi-Fi profile saved locally in .vuefi/WIFI.CFG')
    log('  Contains plaintext credentials. Keep it private. For an ISO, use vuefi wifi and vuefi build.')
    return
  }
  if (['devices', 'audio', 'network'].includes(command)) {
    const { inspectDevices } = await import('../src/devices.js')
    log(badge + '   Host hardware · ' + process.platform)
    const lines = process.platform === 'linux' ? await inspectDevices(command) : []
    for (const line of lines) log('  ' + line)
    if (!lines.length) log('  No matching hardware reported. Host inspection requires Linux sysfs.')
    log('  UEFI drivers can differ. Boot the devices starter for a firmware report.')
    return
  }
  if (command === 'media') {
    if (!arg) throw new Error('Choose a local file, e.g. vuefi media sunrise.mp4.')
    if (values.split || values.inspect) {
      const mode = values.inspect ? '--inspect' : '--split'
      if (
        values.quality !== undefined ||
        values.fps !== undefined ||
        values.compression !== undefined ||
        values.vfm1 ||
        (values.inspect && values.split)
      )
        throw new Error('Use ' + mode + ' alone to keep an original movie.')
      const { isMovie, videoLimit, partSize } = await import('../src/media/parts.js')
      const { checkMovie } = await import('../src/build.js')
      const { exportMovie } = await import('../src/media/film.js')
      const { stat } = await import('node:fs/promises')
      const file = path.resolve(arg)
      if (!isMovie(path.extname(file).slice(1).toLowerCase()))
        throw new Error('Use ' + mode + ' with a compatible MP4, MOV or M4V movie.')
      const before = await stat(file)
      const { size } = before
      if (!before.isFile() || !size || size > videoLimit)
        throw new Error('Choose a nonempty regular movie up to 128 GiB.')
      const spinner = progress()
      let info
      try {
        spinner.set('Reading the index and checking the first and last frames')
        info = await checkMovie(file, size)
      } finally {
        spinner.stop()
      }
      const after = await stat(file)
      if (
        after.size !== size ||
        after.mtimeMs !== before.mtimeMs ||
        after.ino !== before.ino ||
        after.ctimeMs !== before.ctimeMs
      )
        throw new Error('Media changed during verification. Retry after saving.')
      if (values.inspect) {
        const { codec, width, height, frames, duration, sampleRate, channels } = info
        log('  ' + mint('✓') + '  VueFI decoded the first and last frames')
        log(`  ${codec} · ${width} × ${height} · ${frames} frames · ${(duration / 1000).toFixed(3)} s`)
        log(sampleRate ? `  AAC-LC · ${sampleRate} Hz · ${channels} ch` : '  No audio track')
        log(`  ${size} bytes · ${(size / 1024 ** 2).toFixed(2)} MiB`)
        if (size > 0xffffffff) {
          log(`  FAT32 needs ${Math.ceil(size / partSize)} parts. Run vuefi media <file> --split.`)
        } else log('  Fits in one FAT32 file.')
        return
      }
      const target = await exportMovie(file, file, size, true)
      return log(
        '  ' +
          mint('✓') +
          '  ' +
          path.relative(process.cwd(), target) +
          '  Keep the VFS file and each V00, V01… part together.'
      )
    }
    const { makeMedia } = await import('../src/media/convert.js')
    const spinner = progress()
    let file, summary
    try {
      spinner.set('Converting ' + path.basename(arg))
      file = await makeMedia(arg, {
        quality: values.quality,
        fps: values.fps,
        compression: values.compression,
        legacy: values.vfm1,
        stage: (label) => spinner.set(label),
        report({ version, bytes, width, height, fps, duration, audio }) {
          const parts = [
            version === 'MP4' ? 'H.264 / MP4' : 'VFM' + version,
            (duration / 1000).toFixed(2) + ' s'
          ]
          if (width) parts.push(width + ' × ' + height + ' · ' + fps + ' fps')
          if (audio) parts.push('48 kHz stereo')
          parts.push(
            bytes < 1024 ** 2 ? (bytes / 1024).toFixed(1) + ' KiB' : (bytes / 1024 ** 2).toFixed(1) + ' MiB'
          )
          summary = parts.join(' · ')
        }
      })
    } finally {
      spinner.stop()
    }
    return log(`  ${mint('✓')}  ${path.relative(process.cwd(), file)}  ${dim(summary)}`)
  }
  if (command === 'new' && values.list) {
    if (arg !== undefined || values.template !== undefined || values.yes || values.network !== undefined)
      throw new Error('Use vuefi new --list on its own, without a project name or other options.')
    log(`\n${badge}    ${projectTemplates.size} starter projects`)
    listTemplates()
    return log(`  ${mint('npx vuefi new signal -t testcard')}\n`)
  }
  if (command === 'new') {
    log('\n' + badge + '    Make UEFI development fun again.\n')
    const project = await scaffold(arg, values.template, values)
    log(
      `\n  ${mint('✓')}  ${project.name} is ready  ${dim('· ' + project.template)}\n\n     cd ${project.name}\n     npx vuefi dev\n\n  Edit App.vue, then run ${mint('npx vuefi build')}.\n`
    )
    if (project.template === 'router')
      log(
        '  Explore pages/ with ' +
          mint('npx vuefi routes') +
          '. Try /#/trails/lake?view=profile in the preview.\n'
      )
    if (project.template === 'pc-kit') {
      log('  PC Kit includes 15 tools. Keep the whole dist/EFI directory together.')
      if (project.network === 'intel9560')
        log('  F2 selects Wi-Fi with the experimental Intel 9560 driver. Press 4 to scan.')
      log('  See README.md for Ethernet, private Wi-Fi profiles and USB tethering.')
    } else if (project.network === 'acer9560') {
      log('  Experimental Wi-Fi station · Acer Predator PH317-52 · Insyde V1.26')
      log('  The preview shows the launcher. On the Acer, press F2 to open the station.')
      log('  Press F2 again and confirm with Enter to scan. The station shuts down the PC on exit.')
      log(
        '  For F5, run vuefi wifi, edit .env and build. The private ISO contains the password in plain text.'
      )
    } else if (project.network === 'intel9560') {
      log('  Experimental Intel Wireless-AC 9560 · PCI 8086:A370 / 8086:0034 rev 10')
      if (project.template === 'wifi')
        log('  Acer PH317-52 with Insyde V1.26 and a blocked radio? Try vuefi network --acer9560.')
      log(
        project.template === 'wifi'
          ? '  Choose a visible open or WPA2 network on the PC. Use vuefi wifi for an optional private ISO.'
          : '  Run vuefi wifi, edit .env and build. The private ISO contains the password in plain text.'
      )
    } else if (project.network === 'wifi') {
      log('  Wi-Fi needs firmware support. Run vuefi wifi, edit .env and build.')
      log('  Do not share the ISO under private/. It contains the password in plain text.')
    } else if (project.network) {
      log(
        '  ' +
          (project.network === 'usb' ? 'USB RNDIS' : 'Ethernet') +
          ' selected. In QEMU, use vuefi run --network nat.'
      )
    }
    return
  }
  if (command === 'cache') {
    if (arg !== 'clean') throw new Error('Use vuefi cache clean inside the project.')
    const { cleanModules } = await import('../src/compiler/modules/remote.js')
    const count = cleanModules(process.cwd())
    return log('  ' + mint('✓') + '  Cleared ' + count + ' cached modules. Kept vuefi.lock.json.')
  }
  const root = path.resolve(arg ?? '.')
  if (command === 'deps') {
    const { compileForBuild } = await import('../src/compiler/index.js')
    const program = await compileForBuild(root, { check: true, ...modules })
    log(badge + '   Dependencies\n')
    if (!program.modules.length) return log('  No imported modules.')
    for (const entry of program.modules) {
      const status = !entry.exports.length
        ? 'No emitted code'
        : entry.adapter
          ? 'Native adapter · partial'
          : 'Compiled'
      log(
        '  ' +
          mint(entry.kind.padEnd(7)) +
          '  ' +
          entry.source +
          '  ' +
          dim(status) +
          (entry.exports.length ? '  ' + entry.exports.join(', ') : '')
      )
    }
    return log(
      '\n  ' +
        mint('✓') +
        '  ' +
        program.modules.length +
        (program.modules.length === 1 ? ' module' : ' modules') +
        ' resolved'
    )
  }
  if (command === 'routes') {
    const { compileForBuild } = await import('../src/compiler/index.js')
    const { routes } = await compileForBuild(root, { check: true, ...modules })
    log(badge + '   Routes\n')
    if (!routes.length) return log('  No routes. Add <RouterView /> to App.vue and create pages/index.vue.')
    const width = Math.max(...routes.map((r) => r.path.length))
    const names = Math.max(...routes.map((r) => r.name.length))
    for (const r of routes) {
      log(
        '  ' +
          mint(r.path.padEnd(width)) +
          '  ' +
          r.name.padEnd(names) +
          '  ' +
          dim(r.file) +
          (r.redirect ? ' → ' + r.redirect : r.layout ? '  · ' + r.layout : '')
      )
    }
    return log(
      '\n  ' + mint('✓') + '  ' + routes.length + ' route' + (routes.length === 1 ? '' : 's') + ' detected'
    )
  }
  if (command === 'dev') {
    const port = Number(values.port ?? 5173)
    if (!Number.isInteger(port) || port < 1 || port > 65535)
      throw new Error('Choose a port between 1 and 65535.')
    const { serve } = await import('../src/dev/server.js')
    const server = await serve(root, {
      ...modules,
      port,
      autoPort: values.port === undefined,
      network: values.network,
      report(state) {
        if (state.phase === 'error') console.error('\n' + state.message + '\n  Waiting for an edit…')
        if (state.phase === 'ready') {
          const note = state.reused
            ? ` · ${state.reused} cached ${state.reused === 1 ? 'clip' : 'clips'}`
            : ''
          log(
            `  ${mint('✓')}  Preview ${state.revision}  ${dim(state.ms + ' ms' + (state.relinked ? ' · relinked' : '') + note)}`
          )
        }
      }
    })
    log(
      `\n${badge}     ${mint(server.url)}\n  ${dim('Watching components, styles and local assets · Ctrl+C to stop')}\n`
    )
    for (const sig of ['SIGINT', 'SIGTERM'])
      process.once(sig, () => {
        void server.close()
      })
    return
  }
  if (command === 'check') {
    const { check } = await import('../src/build.js')
    const spinner = progress()
    let result
    try {
      result = await check(root, { onStage: spinner.set, acerApp, ...modules })
    } finally {
      spinner.stop()
    }
    const { files, originals } = result
    const tested = originals ? ` · ${originals} native media ${originals === 1 ? 'check' : 'checks'}` : ''
    return log(`  ${mint('✓')}  Checked ${files} ${files === 1 ? 'file' : 'files'}${tested}`)
  }
  if (!['build', 'run'].includes(command)) throw new Error(`Unknown command "${command}". Try vuefi help.`)
  const media = values.media ?? 'usb'
  const { audioDevices, networkDevices, run } = await import('../src/qemu.js')
  if (command === 'run') {
    audioDevices(false, values.audio)
    networkDevices(values.network)
  }
  if (!['usb', 'cdrom', 'folder'].includes(media)) throw new Error('Choose --media usb, cdrom or folder.')
  const { build } = await import('../src/build.js')
  const spinner = progress()
  const start = performance.now()
  let result
  try {
    const iso = command === 'build' ? !values['no-iso'] : media !== 'folder'
    result = await build(root, {
      ...modules,
      onStage: spinner.set,
      dev: command === 'run' || values.dev,
      iso,
      acerApp,
      public: command === 'run' || values.public,
      mediaStorage: values['media-storage']
    })
  } finally {
    spinner.stop()
  }
  log(
    `  ${mint('✓')}  ${path.relative(process.cwd(), result.output)}  ${dim((result.dev ? 'Development' : 'Production') + ' · x86-64 · ' + (result.data.length / 1024).toFixed(1) + ' KiB · ' + Math.round(performance.now() - start) + ' ms')}`
  )
  for (const file of result.outputs) log(`  ${mint('✓')}  ${path.relative(process.cwd(), file)}`)
  for (const file of result.assets) log(`  ${mint('✓')}  ${path.relative(process.cwd(), file)}`)
  const efiDir = path.relative(root, path.dirname(path.dirname(result.output)))
  if (result.privateIso) {
    privateNotice()
    if (result.acerApp)
      log(
        '  PH317-52 · Insyde V1.26 · Automatic Wi-Fi in the background. Booting this private ISO ends UEFI boot services without confirmation.' +
          (result.dev ? ' F4 changes networks. F8 shows mouse diagnostics.' : '') +
          ' F10 powers off.'
      )
    else if (result.acer9560)
      log(
        '  PH317-52 · Insyde V1.26 · In the station, press F5 then Enter. Confirmation ends boot services. Keyboard only. F10 powers off.'
      )
  } else if (result.acerApp)
    log(
      '  PH317-52 · Insyde V1.26 · No profile included. ' +
        (result.dev ? 'F2 scan, F3 enter Wi-Fi. ' : 'The app starts offline without a valid boot profile. ') +
        'For automatic Wi-Fi, run vuefi wifi, edit .env and build a private ISO.'
    )
  else if (result.acer9560)
    log(
      `  Experimental PH317-52 station. Keep all of ${efiDir}. Confirming the ACPI handoff ends boot services.`
    )
  else if (result.intel9560)
    log(
      `  Intel 9560 · experimental. Copy the complete ${efiDir} directory, including firmware, licenses and sources.`
    )
  else if (result.assets.length)
    log(`  Copy the entire ${efiDir} directory to keep external media with the application.`)
  if (result.iso) {
    const size = (result.isoBytes / 1024 ** 2).toFixed(1)
    log(
      `  ${mint('✓')}  ${path.relative(process.cwd(), result.iso)}  ${dim('UEFI · USB / CD · ' + size + ' MiB')}`
    )
  }
  if (values.public) log('  Share only the ISO listed above. Earlier private images are kept separately.')
  if (command === 'run') {
    if (media === 'folder')
      log(
        '  Folder mode exposes all of dist/dev to the guest, including any previous private development ISO.'
      )
    if (result.network && values.network !== 'nat')
      log('  Network disabled. Use vuefi run --network nat for Internet access.')
    const nic =
      result.networkAdapter === 'both'
        ? 'Virtio + USB RNDIS'
        : result.networkAdapter === 'usb'
          ? 'USB RNDIS'
          : 'Virtio'
    log(
      `  Starting QEMU · ${media} · read-only · ${values.network === 'nat' ? 'NAT · ' + nic : 'no network'}`
    )
    await run(
      media === 'folder' ? path.join(root, 'dist', 'dev') : result.iso,
      media,
      result.audio,
      values.audio,
      values.network,
      result.networkAdapter,
      result.entropy
    )
  }
}

main().catch((error) => {
  const text =
    error.code === 'EADDRINUSE'
      ? 'Port in use. Choose another --port or let vuefi dev pick a free port.'
      : error.message
  console.error('\n' + tone('31', '  ✕  VueFI') + '  ' + text + '\n')
  process.exitCode = 1
})
