import fs from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { compileForBuild } from './compiler/index.js'
import { bytes } from './compiler/font.js'
import { planISO } from './media/iso.js'
import { isoName } from './media/name.js'
import { readConfig } from './compiler/network.js'
import { isoProfile } from './wifi.js'
import { sameData, writePayload } from './media/extent.js'
import { embedMedia } from './media/convert.js'
import { checkDirect, decoderProgram } from './media/probe.js'

const exec = promisify(execFile)
const runtime = fileURLToPath(new URL('../runtime', import.meta.url))

export function toolchain() {
  const { platform, arch, env } = process
  if (env.VUEFI_TOOLCHAIN === 'system') {
    return { cc: ['clang'], efi: ['lld-link'], wasm: ['wasm-ld'], env }
  }
  try {
    const require = createRequire(import.meta.resolve('@zigc/cli/package.json'))
    const zig = require.resolve(`@zigc/${platform}-${arch}/bin/zig${platform === 'win32' ? '.exe' : ''}`)
    const lib = path.dirname(require.resolve('@zigc/lib/package.json'))
    return {
      cc: [zig, 'cc'],
      efi: [zig, 'lld-link'],
      wasm: [zig, 'wasm-ld'],
      env: { ...env, ZIG_LIB_DIR: lib }
    }
  } catch {
    throw new Error(
      `No bundled toolchain for ${platform}/${arch}. Run npm install --include=optional or use VUEFI_TOOLCHAIN=system with Clang and LLD.`
    )
  }
}

async function native(cmd, args, options) {
  try {
    await exec(cmd[0], [...cmd.slice(1), ...args], { ...options, windowsHide: true, timeout: 90000 })
  } catch (error) {
    if (error.code === 'ENOENT') throw new Error('Missing compiler tool ' + cmd[0] + '. Run vuefi doctor.')
    throw new Error('Native compilation failed.\n' + (error.stderr || error.message).slice(0, 3000))
  }
}

export function inspectEFI(data, subsystem = 10) {
  const fail = (message) => {
    throw new Error('Invalid EFI output. ' + message)
  }
  if (data.length < 256 || data.toString('ascii', 0, 2) !== 'MZ') fail('Missing MZ header.')
  const pe = data.readUInt32LE(60)
  if (pe + 264 > data.length || data.readUInt32LE(pe) !== 0x4550) fail('Missing PE signature.')
  const opt = pe + 24
  if (
    data.readUInt16LE(pe + 4) !== 0x8664 ||
    data.readUInt16LE(opt) !== 0x20b ||
    data.readUInt16LE(opt + 68) !== subsystem ||
    !data.readUInt32LE(opt + 16)
  )
    fail(subsystem === 11 ? 'Expected x64 EFI Boot Service Driver.' : 'Expected x64 EFI Application.')
  if (data.readUInt32LE(opt + 120) || data.readUInt32LE(opt + 124)) fail('Unexpected runtime imports.')
  if (!data.readUInt32LE(opt + 152) || !data.readUInt32LE(opt + 156)) fail('Missing base relocations.')
  return { bytes: data.length, entry: data.readUInt32LE(opt + 16) }
}

async function workspace(task) {
  const tools = toolchain()
  const cwd = await fs.mkdtemp(path.join(os.tmpdir(), 'vuefi-'))
  const opts = {
    cwd,
    env: {
      ...tools.env,
      ZIG_GLOBAL_CACHE_DIR: path.join(cwd, 'cache'),
      ZIG_LOCAL_CACHE_DIR: path.join(cwd, 'local')
    }
  }
  try {
    return await task({ tools, opts, cwd })
  } finally {
    await fs.rm(cwd, { force: true, recursive: true })
  }
}

// Reuse one decoder across the entry point and companion applications.
// Syntax-only projects never start a native toolchain during a check.
export async function check(project, { onStage = () => {}, acerApp, offline, frozen } = {}) {
  const { config } = readConfig(project)
  acerApp ??= config?.network?.driver === 'acer9560'
  const extra = await companions(project)
  if (acerApp && extra.length)
    throw new Error('Build the Acer application as a single project without apps/.')
  const sources = new Set(),
    checks = []
  for (const dir of [project, ...extra.map((app) => app.dir)]) {
    onStage('Checking components')
    const program = await compileForBuild(dir, {
      check: true,
      offline,
      frozen,
      onStage,
      acerApp,
      prefix: path.relative(project, dir),
      defaultTailwind: config?.tailwind
    })
    for (const file of program.files) sources.add(file)
    checks.push(...program.checks)
  }
  if (checks.length) await workspace((job) => verifyOriginals(job, checks, onStage, (entry) => entry.file))
  return { files: sources.size, originals: checks.length }
}

export async function checkMovie(file, size) {
  let details
  const entry = {
    onMovie(info) {
      details = info
    },
    file,
    size,
    video: true,
    ext: path.extname(file).slice(1).toLowerCase(),
    ranged: true,
    fail(message) {
      throw new Error(message)
    }
  }
  await workspace((job) =>
    verifyOriginals(
      job,
      [entry],
      () => {},
      () => file
    )
  )
  return details
}
async function verifyOriginals(job, checks, onStage, input) {
  onStage('Checking original media')
  const program = decoderProgram(checks)
  const { data } = await targetBuild(job, program, { preview: true, probe: true, onStage })
  await checkDirect(checks, data, input)
}

async function linkProject(
  project,
  { preview = false, dev, onStage, storage, previewCache, prefix, acerApp, defaultTailwind, offline, frozen }
) {
  const mediaCache = previewCache?.media
  onStage('Compiling components')
  const program = await compileForBuild(project, {
    mediaCache,
    editable: !!previewCache,
    offline,
    frozen,
    onStage,
    prefix,
    acerApp,
    defaultTailwind
  })
  return workspace(async (job) => {
    const { cwd } = job
    const notices = await Promise.all(
      [
        'LICENSE',
        'THIRD_PARTY.md',
        ...(program.network ? ['runtime/vendor/lwip/COPYING'] : []),
        ...(program.tls
          ? ['runtime/vendor/mbedtls/LICENSE', 'runtime/vendor/mbedtls/tf-psa-crypto/LICENSE']
          : []),
        ...(program.wuffs ? ['runtime/vendor/LICENSE-MIT'] : []),
        ...(program.mp3 ? ['runtime/vendor/LICENSE-CC0'] : []),
        ...(program.vorbis ? ['runtime/vendor/LICENSE-stb'] : []),
        ...(program.aac ? ['runtime/vendor/LICENSE-maac'] : []),
        ...(program.movies ? ['runtime/vendor/avc/NOTICE.md', 'runtime/vendor/avc/LICENSE-APACHE'] : [])
      ].map((name) => fs.readFile(new URL('../' + name, import.meta.url), 'utf8'))
    )
    const metadata = `__attribute__((used,section(".vuefi"))) const u8 vuefi_notices[] = ${bytes(notices.join('\n'))};\n`
    const { header: media, external } = await embedMedia(
      program.clips,
      cwd,
      onStage,
      storage,
      preview,
      program.attachments,
      mediaCache
    )
    const header = program.assets + '\n' + media + (preview ? '' : metadata)
    await fs.writeFile(path.join(cwd, 'assets.h'), header)
    const prepared = [...program.clips.values()].flatMap((media) => (media.prepared ? [media.prepared] : []))
    const originals = preview ? [] : program.checks
    if (originals.length || (prepared.length && !previewCache)) {
      // Read back the exact bytes that will be shipped. The temporary
      // verifier can only read the original resources being checked.
      await verifyOriginals(job, [...originals, ...prepared], onStage, (entry) =>
        entry.ranged ? entry.file : path.join(cwd, entry.id + '.bin')
      )
    }
    return targetBuild(job, program, { preview, dev, onStage, external, header, previewCache })
  })
}

async function targetBuild(
  { tools, opts, cwd },
  program,
  { preview, dev, probe = false, onStage, external = new Map(), header, previewCache }
) {
  await fs.writeFile(path.join(cwd, 'app.c'), program.body)
  const target = preview ? 'wasm' : 'efi'
  if (!probe) onStage(preview ? 'Rendering preview' : 'Compiling x86-64 code')
  const ranges = preview ? [...external.values()].map((item) => item.range).filter(Boolean) : []
  const flags = [
    '-DVUEFI_DEV=' + Number(preview || dev === true),
    '-DUSE_HOST_FILES=' + Number(!!program.hostFiles || ranges.length > 0),
    program.clips?.size || (preview && external.size) ? '-std=c23' : '-std=c11',
    '-DUSE_PACKAGED=' + Number(preview && !probe && (external.size > 0 || program.stream)),
    '-DUSE_STREAM=' +
      Number(
        program.stream || (program.clips?.size > 0 && [...external.values()].some((item) => item.media))
      ),
    '-ffreestanding',
    '-fshort-wchar',
    '-fno-builtin',
    '-fno-stack-protector',
    '-fwrapv',
    '-fno-math-errno',
    '-ffp-contract=off',
    '-Oz',
    '-g0',
    '-I',
    runtime,
    ...(program.wuffs || program.mp3 ? ['-I', path.join(runtime, 'vendor', 'freestanding')] : []),
    '-Werror',
    '-Wno-parentheses-equality',
    '-Wno-unused-function',
    '-Wno-unused-variable',
    '-Wno-unused-parameter'
  ]
  const machine = preview
    ? ['-target', tools.cc.length > 1 ? 'wasm32-freestanding' : 'wasm32-unknown-unknown', '-DPREVIEW=1']
    : ['-target', 'x86_64-windows-msvc', '-mno-red-zone', '-mno-stack-arg-probe']
  const signature = previewCache?.signature(program, header, [...tools.cc, ...machine, ...flags], external)
  const previous = await previewCache?.reuse(signature, cwd)
  if (!previous) await native(tools.cc, [...machine, ...flags, '-c', 'app.c', '-o', 'app.o'], opts)
  if (program.movies) {
    // A separate translation unit keeps codec macros local and allows
    // the hot prediction/deblocking loops to optimize for throughput.
    const decoder = path.join(runtime, 'avc.c')
    const args = [
      ...machine,
      ...flags,
      '-O2',
      '-fno-strict-aliasing',
      '-ffunction-sections',
      '-fdata-sections',
      '-c',
      decoder,
      '-o',
      'avc.o'
    ]
    const key = previewCache && JSON.stringify([...tools.cc, ...args])
    if (key && previewCache.decoder?.key === key) {
      await fs.writeFile(path.join(cwd, 'avc.o'), previewCache.decoder.data)
    } else {
      await native(tools.cc, args, opts)
      if (key) previewCache.decoder = { key, data: await fs.readFile(path.join(cwd, 'avc.o')) }
    }
  }
  const styles = program.styleValues
  if (styles?.length) {
    await fs.writeFile(path.join(cwd, 'values.c'), `int vuefi_css[]={${styles.join(',')}};\n`)
    await native(
      tools.cc,
      [...machine, '-ffreestanding', '-g0', '-O0', '-c', 'values.c', '-o', 'values.o'],
      opts
    )
  }
  if (!probe) onStage(preview ? 'Linking preview' : 'Linking EFI Application')
  const link = preview
    ? ['--no-entry', '--export-memory', '--strip-all', '-o', 'app.wasm', 'app.o']
    : [
        '/entry:efi_main',
        '/subsystem:efi_application',
        '/nodefaultlib',
        '/machine:x64',
        '/timestamp:0',
        '/opt:ref',
        '/out:app.efi',
        'app.o'
      ]
  if (program.network && !preview && !program.acerApp) {
    onStage('Compiling Ethernet, IPv4 and IPv6')
    const lwip = path.join(runtime, 'vendor', 'lwip')
    const port = path.join(runtime, 'net', 'port')
    await native(
      tools.cc,
      [
        ...machine,
        '-I',
        port,
        '-I',
        lwip,
        '-I',
        path.join(lwip, 'include'),
        ...flags,
        '-fno-strict-aliasing',
        '-ffunction-sections',
        '-fdata-sections',
        '-c',
        path.join(runtime, 'net', 'stack.c'),
        '-o',
        'stack.o'
      ],
      opts
    )
    link.push('stack.o')
  }
  if (!preview && program.tls) {
    onStage('Compiling HTTPS and trusted certificates')
    const { buildTls } = await import('./tls.js')
    link.push(...(await buildTls({ runtime, tools, machine, opts, native, anchors: program.anchors })))
  }
  if (styles?.length) link.push('values.o')
  if (program.movies) link.push('avc.o')
  await native(tools[target], link, opts)
  const data = await fs.readFile(path.join(cwd, 'app.' + target))
  if (preview) {
    if (!WebAssembly.validate(data)) throw new Error('Invalid WebAssembly preview.')
  } else inspectEFI(data)
  if (preview && !previous && program.checks?.length)
    await checkDirect(program.checks, data, undefined, ranges)
  if (previewCache && !previous) await previewCache.remember(signature, cwd)
  return {
    data,
    ...(previewCache ? { styleCode: signature, styleValues: styles, relinked: !!previous } : {}),
    files: program.files,
    stateLayout: program.stateLayout,
    web: program.web,
    network: program.network,
    networkAdapter: program.networkAdapter,
    entropy: program.entropy,
    intel9560: program.intel9560,
    acer9560: program.acer9560,
    acerApp: program.acerApp,
    audio: program.audio,
    ranges,
    external
  }
}

export async function companions(project) {
  const dir = path.join(project, 'apps')
  const entries = await fs.readdir(dir, { withFileTypes: true }).catch((error) => {
    if (error.code === 'ENOENT') return []
    throw error
  })
  const results = []
  for (const entry of entries) {
    if (!entry.isDirectory()) continue
    const name = entry.name
    results.push({ dir: path.join(dir, name), name })
  }
  return validateApps(results)
}

function validateApps(apps) {
  const seen = new Set()
  for (const { name } of apps) {
    if (!/^[A-Za-z][A-Za-z0-9_-]{0,47}$/.test(name) || seen.has(name.toLowerCase()))
      throw new Error('Use distinct ASCII application names under apps/. Invalid name ' + name)
    seen.add(name.toLowerCase())
  }
  return apps
}

async function save(project, file, data, mode) {
  const output = path.resolve(project, 'dist', file)
  let dir = path.resolve(project)
  for (const part of ['dist', ...file.split('/').slice(0, -1)]) {
    dir = path.join(dir, part)
    try {
      await fs.mkdir(dir)
    } catch (error) {
      if (error.code !== 'EEXIST' || !(await fs.lstat(dir)).isDirectory())
        throw new Error('Expected an output directory without symlinks at ' + dir)
    }
  }
  const tmp = await fs.mkdtemp(path.join(dir, '.vuefi-'))
  try {
    await writePayload(path.join(tmp, 'image'), data, mode)
    await fs.rename(path.join(tmp, 'image'), output)
  } finally {
    await fs.rm(tmp, { recursive: true, force: true })
  }
  return output
}

// The private profile belongs exclusively to the ISO file list. Never walk
// dist/ or .vuefi/ for inputs, even when replacing an older private image.
async function writeBootMedia(project, main, root, assets, children, { iso, publicImage, onStage }) {
  const profile =
    iso && !publicImage
      ? await isoProfile(project, {
          network: main.network,
          acer: main.acerApp || main.acer9560
        })
      : undefined
  let image
  try {
    if (iso) {
      onStage(profile ? 'Building private Wi-Fi ISO' : 'Building hybrid UEFI ISO')
      const files = [...children, ...assets]
      if (profile) files.push({ name: 'WIFI.CFG', data: profile })
      image = planISO(main.data, files)
    }
    for (const { name, data } of assets) main.assets.push(await save(project, root + 'EFI/' + name, data))
    for (const { name, data } of children) main.outputs.push(await save(project, root + 'EFI/' + name, data))
    main.output = await save(project, root + 'EFI/BOOT/BOOTX64.EFI', main.data)
    if (image) {
      main.privateIso = !!profile
      // Separate locations keep --public and private builds from ever
      // replacing one another, even for the same project name.
      const name = (profile ? 'private/' : '') + (await isoName(project))
      main.iso = await save(project, root + name, image, profile ? 0o600 : undefined)
      main.isoBytes = image.length
    }
  } finally {
    if (profile) {
      profile.fill(0)
      if (Buffer.isBuffer(image)) image.fill(0)
    }
  }
}

export async function build(
  project,
  {
    preview = false,
    dev = false,
    write = !preview,
    offline = false,
    frozen = false,
    iso = true,
    public: publicImage = false,
    onStage = () => {},
    include = [],
    acerApp,
    mediaStorage,
    previewCache
  } = {}
) {
  if (mediaStorage !== undefined && !['auto', 'embedded', 'external'].includes(mediaStorage))
    throw new Error('Choose --media-storage auto, embedded or external.')
  const config = preview ? null : readConfig(project).config
  acerApp ??= !preview && config?.network?.driver === 'acer9560'
  if (acerApp && (preview || include.length || (await companions(project)).length))
    throw new Error(
      'Build the Acer application as a single EFI project without apps/. Use the regular target for preview.'
    )
  const { external, ...main } = await linkProject(project, {
    preview,
    dev,
    acerApp,
    onStage,
    storage: mediaStorage,
    offline,
    frozen,
    previewCache: preview ? previewCache : undefined
  })
  main.assets = []
  main.outputs = []
  main.dev = preview || dev === true
  if (write && !preview) {
    // Validate and link all companions before replacing any working image.
    const children = []
    for (const { dir, name } of validateApps([...(await companions(project)), ...include])) {
      const {
        data,
        audio,
        network,
        networkAdapter,
        entropy,
        intel9560,
        acer9560,
        external: files
      } = await linkProject(dir, {
        dev,
        onStage,
        storage: mediaStorage,
        offline,
        frozen,
        prefix: path.relative(project, dir),
        defaultTailwind: config?.tailwind,
        acerApp: false
      })
      for (const [name, file] of files) {
        if (external.has(name) && !sameData(external.get(name).data, file.data))
          throw new Error('Multiple applications provide different attachments named ' + name)
        external.set(name, file)
      }
      main.intel9560 ||= intel9560
      main.acer9560 ||= acer9560
      main.audio ||= audio
      main.entropy ||= entropy
      main.network ||= network
      if (networkAdapter)
        main.networkAdapter =
          main.networkAdapter && main.networkAdapter !== networkAdapter ? 'both' : networkAdapter
      children.push({ name: name + '.efi', data })
    }
    if (main.intel9560 || main.acer9560 || main.acerApp) {
      const names = new Set(children.map((app) => app.name.toUpperCase()))
      if (main.intel9560 && names.has('IWM9560.EFI'))
        throw new Error('The intel9560 driver reserves the companion name IWM9560.')
      if (main.acer9560 && names.has('ACER9560.EFI'))
        throw new Error('The PH317-52 station reserves the companion name ACER9560.')
      onStage(
        main.acer9560 || main.acerApp
          ? 'Building Wi-Fi station for Acer PH317-52'
          : 'Building Intel Wireless-AC 9560 driver'
      )
      const { intelFiles, acerFiles } = await import('./intel9560.js')
      const files =
        main.acer9560 || main.acerApp
          ? await acerFiles(toolchain(), { includeDriver: main.intel9560, application: main.acerApp, dev })
          : await intelFiles(toolchain())
      for (const file of files) {
        if (file.name.endsWith('.EFI')) inspectEFI(file.data, file.name === 'IWM9560.EFI' ? 11 : 10)
        if (external.has(file.name)) throw new Error('Conflicting Wi-Fi attachment named ' + file.name)
        external.set(file.name, file)
      }
    }
    // A QEMU session or a diagnostic build must never replace a production image.
    const outputRoot = (main.dev ? 'dev/' : '') + (main.acerApp ? 'acer-app/' : '')
    await writeBootMedia(project, main, outputRoot, [...external.values()], children, {
      iso,
      publicImage,
      onStage
    })
  }
  return main
}

// Keep the one-way experimental loader in a separate output directory.
// It shares only the optional Wi-Fi profile with the user's application.
export async function buildAcerStation(project, onStage = () => {}, { public: publicImage = false } = {}) {
  const { acerFiles } = await import('./intel9560.js')
  onStage('Building Wi-Fi station for Acer PH317-52')
  const [entry, ...assets] = await acerFiles(toolchain())
  inspectEFI(entry.data)
  const main = { data: entry.data, acer9560: true, outputs: [], assets: [] }
  await writeBootMedia(project, main, 'acer9560/', assets, [], { iso: true, publicImage, onStage })
  return main
}
