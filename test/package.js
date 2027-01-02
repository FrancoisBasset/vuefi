// Exercise the real npm tarball, including ancestor binary lookup after cd.
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import { execFile, spawn } from 'node:child_process'
import { once } from 'node:events'
import { createInterface } from 'node:readline'
import { parseArgs, promisify } from 'node:util'
import { exportKit } from './kit.js'
import { root, simulate, makeRecipe } from './support.js'
import { inspectEFI } from '../src/build.js'
import { makeAvi, aviProject } from './avi.js'
import { makeTrack } from './compressed.js'

const { values } = parseArgs({ options: { export: { type: 'string' } } })
if (values.export !== undefined) {
  if (!values.export.trim()) throw new Error('Choose a directory name for --export.')
  try {
    await fs.lstat(values.export)
    throw new Error('Choose a new directory for the kit. The destination already exists.')
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
}
const exec = promisify(execFile)
const cwd = await fs.mkdtemp(path.join(os.tmpdir(), 'vuefi package '))
const npm = (dir, ...args) =>
  exec(process.execPath, [process.env.npm_execpath, ...args], {
    cwd: dir,
    timeout: 180000,
    env: { ...process.env, CI: 'true', npm_config_audit: 'false', npm_config_fund: 'false' }
  })
// Exercise a global install without touching the user's prefix. A separate
// root prevents the local node_modules above from rescuing a broken CLI.
async function checkGlobal(tarball) {
  const home = await fs.mkdtemp(path.join(os.tmpdir(), 'vuefi global '))
  const prefix = path.join(home, 'prefix')
  try {
    await npm(
      home,
      'install',
      '--global',
      '--prefix',
      prefix,
      '--ignore-scripts',
      '--prefer-offline',
      path.join(cwd, tarball.filename)
    )
    const windows = process.platform === 'win32'
    const bin = windows ? prefix : path.join(prefix, 'bin')
    const cli = path.join(bin, windows ? 'vuefi.cmd' : 'vuefi')
    await fs.access(cli)
    const pkg = path.join(prefix, windows ? '' : 'lib', 'node_modules', 'vuefi')
    assert.ok(!(await fs.lstat(pkg)).isSymbolicLink())
    const env = { ...process.env, PATH: bin + path.delimiter + process.env.PATH, CI: 'true' }
    const run = (dir, ...args) =>
      windows
        ? exec(process.execPath, [path.join(pkg, 'bin/vuefi.js'), ...args], { cwd: dir, env })
        : exec('vuefi', args, { cwd: dir, env })
    assert.equal((await run(home, '--version')).stdout.trim(), tarball.version)
    assert.match((await run(home, 'new', '--list')).stdout, /testcard/)
    await run(home, 'new', 'portable', '-t', 'pc-kit', '-y')
    const kit = path.join(home, 'portable')
    assert.equal((await fs.readdir(path.join(kit, 'apps'))).length, 15)
    assert.match((await run(kit, 'check')).stdout, /Checked/)
    await run(home, 'new', 'atlas', '-t', 'router', '-y')
    const atlas = path.join(home, 'atlas')
    assert.match((await run(atlas, 'routes')).stdout, /\/trails\/:id\s+trails-id/)
    await run(atlas, 'build')
    const routed = await fs.readFile(path.join(atlas, 'dist/EFI/BOOT/BOOTX64.EFI'))
    inspectEFI(routed)
    assert.ok((await fs.readFile(path.join(atlas, 'dist/atlas.iso'))).includes(routed))
    console.log('✓ Global CLI builds Waypost from the packed page and layout directories')
    await run(home, 'new', 'first', '-t', 'counter', '-y')
    const project = path.join(home, 'first')
    await run(project, 'build')
    const efi = await fs.readFile(path.join(project, 'dist/EFI/BOOT/BOOTX64.EFI'))
    inspectEFI(efi)
    assert.ok((await fs.readFile(path.join(project, 'dist/first.iso'))).includes(efi))
    console.log('✓ Global CLI builds a bootable counter outside the local project')
    await run(home, 'new', 'palette', '-t', 'tailwind', '-y')
    const palette = path.join(home, 'palette')
    assert.match((await run(palette, 'check')).stdout, /Checked/)
    await run(palette, 'build')
    const dashboard = await fs.readFile(path.join(palette, 'dist/EFI/BOOT/BOOTX64.EFI'))
    inspectEFI(dashboard)
    assert.ok((await fs.readFile(path.join(palette, 'dist/palette.iso'))).includes(dashboard))
    console.log('✓ Global CLI compiles Tailwind CSS without local dependencies or configuration')
  } finally {
    await fs.rm(home, { recursive: true, force: true })
  }
}

// Run the installed CLI directly so shutdown targets the server, not a parent npm process.
async function checkDev(dir) {
  const cli = path.join(cwd, 'node_modules/vuefi/bin/vuefi.js')
  const dev = spawn(process.execPath, [cli, 'dev'], {
    cwd: dir,
    env: { ...process.env, CI: 'true' },
    stdio: ['ignore', 'pipe', 'pipe']
  })
  const exit = once(dev, 'exit')
  const timeout = setTimeout(() => dev.kill('SIGKILL'), 45000)
  let url,
    errors = ''
  dev.stderr.on('data', (chunk) => {
    errors += chunk
  })
  try {
    for await (const line of createInterface({ input: dev.stdout })) {
      url ??= line.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0]
      if (!url || !line.includes('Preview 1')) continue
      for (const resource of ['/', '/client.js', '/state.js', '/style.css']) {
        const response = await fetch(url + resource)
        assert.ok(response.ok, 'Missing preview resource ' + resource)
        await response.arrayBuffer()
      }
      const wasm = await (await fetch(url + '/app.wasm')).arrayBuffer()
      const ui = await simulate(wasm)
      ui.click('View devices →')
      assert.ok(ui.find('1280 px'))
      console.log('✓ Installed CLI served an interactive dashboard')
      return
    }
    throw new Error('The installed preview never became ready. ' + errors)
  } finally {
    dev.kill('SIGTERM')
    await exit
    clearTimeout(timeout)
  }
}

try {
  const { stdout } = await npm(root, 'pack', '--json', '--pack-destination', cwd)
  const [tarball] = JSON.parse(stdout)
  assert.ok(tarball.files.every((f) => !f.path.includes('dist/') && !f.path.includes('node_modules/')))
  const paths = new Set(tarball.files.map((f) => f.path))
  for (const font of ['emoji', 'symbols', 'math', 'braille'])
    assert.ok(paths.has('src/compiler/fonts/' + font + '.woff'), 'Missing fallback ' + font)
  for (const file of [
    'wuffs-v0.4.c',
    'minimp3.h',
    'stb_vorbis.c',
    'maac.h',
    'avc/NOTICE.md',
    'avc/LICENSE-APACHE',
    'avc/h264bsd_decoder.c',
    'freestanding/memory.h',
    'LICENSE-maac',
    'vorbis.patch',
    'LICENSE-stb',
    'LICENSE-MIT',
    'LICENSE-CC0',
    'freestanding/stdlib.h',
    'freestanding/string.h'
  ])
    assert.ok(paths.has('runtime/vendor/' + file), 'Missing decoder file ' + file)
  for (const name of [
    'examples/three/crystal.gltf',
    'src/compiler/modules/three/binding.js',
    'src/compiler/modules/remote.js',
    'runtime/three/render.h',
    'runtime/modules/native.h',
    'runtime/uefi/entropy.h',
    'examples/router/pages/[...path].vue',
    'examples/router/pages/trails/[id].vue',
    'examples/router/layouts/default.vue',
    'src/compiler/router/records.js',
    'src/dev/routes.js',
    'runtime/routing/url.h',
    'runtime/routing/match.h',
    'runtime/routing/history.h',
    'runtime/routing/preview.h',
    'runtime/vendor/mbedtls/LICENSE',
    'runtime/vendor/mbedtls/tf-psa-crypto/LICENSE',
    'runtime/net/tls/sources.list',
    'runtime/net/tls/session.c',
    'runtime/vendor/mbedtls/library/ssl_tls.c',
    'runtime/vendor/lwip/COPYING',
    'runtime/vendor/lwip/core/tcp.c',
    'runtime/net/port/arch/cc.h',
    'runtime/net/wifi.h',
    'runtime/net/intel9560.h',
    'drivers/iwm9560/port/pci.c',
    'drivers/iwm9560/acer/entry.c',
    'drivers/iwm9560/acer/application.h',
    'runtime/uefi/session.h',
    'runtime/afterboot/platform.h',
    'runtime/afterboot/channel.h',
    'runtime/afterboot/arena.h',
    'runtime/afterboot/time.h',
    'drivers/iwm9560/acer/sources.list',
    'tools/acer9560/App.vue',
    'tools/acer9560/target.h',
    'tools/acer9560/handoff.h',
    'drivers/iwm9560/hostap/LICENSE',
    'drivers/iwm9560/firmware/LICENCE.iwlwifi_firmware',
    'drivers/iwm9560/firmware/iwlwifi-9000-pu-b0-jf-b0-46.ucode',
    'drivers/iwm9560/COPYING',
    'examples/wifi/.env.example',
    'examples/wifi/vuefi.config.json'
  ])
    assert.ok(paths.has(name), 'Missing package file ' + name)
  assert.ok(
    [...paths].every(
      (name) =>
        !['.env', 'wifi.cfg'].includes(path.posix.basename(name).toLowerCase()) && !/\.iso$/i.test(name)
    )
  )
  const base = path.join(root, 'examples')
  for (const file of await fs.readdir(base, { recursive: true, withFileTypes: true })) {
    if (!file.isFile()) continue
    const name = path.relative(root, path.join(file.parentPath, file.name)).split(path.sep).join('/')
    if (!/\/(dist|node_modules|\.vuefi)\//.test(name) && !file.name.startsWith('.'))
      assert.ok(paths.has(name), 'Missing starter file ' + name)
  }
  await npm(cwd, 'install', './' + tarball.filename, '--ignore-scripts', '--prefer-offline')
  await checkGlobal(tarball)
  await npm(cwd, 'exec', '--offline', '--', 'vuefi', 'new', 'radio-lab', '-t', 'wifi', '-y')
  const radio = path.join(cwd, 'radio-lab')
  await npm(radio, 'exec', '--offline', '--', 'vuefi', 'build')
  assert.match(await fs.readFile(path.join(radio, '.gitignore'), 'utf8'), /WIFI\.CFG/)
  inspectEFI(await fs.readFile(path.join(radio, 'dist/EFI/BOOT/BOOTX64.EFI')))
  assert.ok(!(await fs.readdir(path.join(radio, 'dist/EFI'))).includes('IWM9560.EFI'))
  console.log('✓ Installed CLI built Wi-Fi and the native TCP/IP stack without credentials')
  await npm(radio, 'run', 'wifi')
  const profile = path.join(radio, '.env')
  assert.match(await fs.readFile(profile, 'utf8'), /WIFI_PASSWORD=/)
  await fs.writeFile(profile, "WIFI_SSID='Fixture'\nWIFI_PASSWORD='package-test-only'\n")
  await npm(radio, 'exec', '--offline', '--', 'vuefi', 'build')
  assert.ok(
    (await fs.readFile(path.join(radio, 'dist/private/radio-lab.iso'))).includes(
      'password=package-test-only\n'
    )
  )
  await npm(radio, 'exec', '--offline', '--', 'vuefi', 'build', '--public')
  assert.ok(!(await fs.readFile(path.join(radio, 'dist/radio-lab.iso'))).includes('package-test-only'))
  assert.ok(!(await fs.readdir(path.join(radio, 'dist/EFI'))).includes('WIFI.CFG'))
  console.log('✓ Installed CLI creates private Wi-Fi and shareable images separately')
  await npm(cwd, 'exec', '--offline', '--', 'vuefi', 'new', 'intel-lab', '--network', 'intel9560', '-y')
  const intel = path.join(cwd, 'intel-lab')
  await npm(intel, 'exec', '--offline', '--', 'vuefi', 'build')
  const extra = path.join(intel, 'dist/EFI')
  inspectEFI(await fs.readFile(path.join(extra, 'IWM9560.EFI')), 11)
  assert.equal((await fs.stat(path.join(extra, 'IWM9.UC'))).size, 1519568)
  assert.ok((await fs.stat(path.join(extra, 'IWMSRC.TGZ'))).size > 0)
  assert.ok(!(await fs.readdir(extra)).includes('WIFI.CFG'))
  console.log('✓ Installed CLI built the optional Intel driver from packaged source offline')
  assert.ok(![...paths].some((file) => file.startsWith('tools/acer9560/out/') || file.includes('station-vm')))
  await npm(cwd, 'exec', '--offline', '--', 'vuefi', 'new', 'acer-lab', '--network', 'acer9560', '-y')
  const acer = path.join(cwd, 'acer-lab')
  await npm(acer, 'exec', '--offline', '--', 'vuefi', 'build')
  const station = await fs.readFile(path.join(acer, 'dist/EFI/ACER9560.EFI'))
  inspectEFI(station)
  await npm(acer, 'exec', '--offline', '--', 'vuefi', 'network', '--acer9560')
  const bare = path.join(acer, 'dist/acer9560')
  assert.ok(station.equals(await fs.readFile(path.join(bare, 'EFI/BOOT/BOOTX64.EFI'))))
  assert.ok((await fs.readFile(path.join(bare, 'acer-lab.iso'))).includes(station))
  console.log('✓ Installed CLI built the PH317-52 Vue launcher and autonomous station offline')
  await npm(cwd, 'exec', '--offline', '--', 'vuefi', 'new', 'facet', '-t', 'three', '-y')
  const facet = path.join(cwd, 'facet')
  const deps = await npm(facet, 'exec', '--offline', '--', 'vuefi', 'deps', '--offline')
  assert.match(deps.stdout, /vuefi\/three/)
  await npm(facet, 'exec', '--offline', '--', 'vuefi', 'build', '--offline', '--frozen-lockfile')
  inspectEFI(await fs.readFile(path.join(facet, 'dist/EFI/BOOT/BOOTX64.EFI')))
  await fs.access(path.join(facet, 'dist/facet.iso'))
  console.log('✓ Installed CLI built the Three adapter, glTF scene and ISO offline')
  await npm(cwd, 'exec', '--offline', '--', 'vuefi', 'new', 'weather-lab', '-t', 'weather', '-y')
  const weather = path.join(cwd, 'weather-lab')
  await npm(weather, 'exec', '--offline', '--', 'vuefi', 'build')
  const web = await fs.readFile(path.join(weather, 'dist/EFI/BOOT/BOOTX64.EFI'))
  inspectEFI(web)
  assert.ok(web.includes('Mbed TLS files'))
  console.log('✓ Installed CLI compiled HTTPS and its trust store offline')
  const acpi = path.join(weather, 'dist/acer-app')
  await npm(weather, 'exec', '--offline', '--', 'vuefi', 'check', '--network', 'acer9560')
  await npm(weather, 'exec', '--offline', '--', 'vuefi', 'build', '--network', 'acer9560')
  const client = await fs.readFile(path.join(acpi, 'EFI/BOOT/BOOTX64.EFI'))
  const companion = await fs.readFile(path.join(acpi, 'EFI/VNET9560.EFI'))
  const iso = await fs.readFile(path.join(acpi, 'weather-lab.iso'))
  inspectEFI(client)
  inspectEFI(companion)
  assert.ok(client.includes('Mbed TLS files') && iso.includes(client) && iso.includes(companion))
  assert.ok(web.equals(await fs.readFile(path.join(weather, 'dist/EFI/BOOT/BOOTX64.EFI'))))
  assert.ok(![...paths].some((file) => file.includes('station-wire') || file.startsWith('test/iwm/')))
  console.log('✓ Packaged CLI built the connected PH317-52 target beside the original application')
  await npm(cwd, 'exec', '--offline', '--', 'vuefi', 'new', 'orbit', '-t', 'dashboard', '-y')
  const child = path.join(cwd, 'orbit')
  await checkDev(child)
  await npm(child, 'exec', '--offline', '--', 'vuefi', 'build')
  const efi = await fs.readFile(path.join(child, 'dist/EFI/BOOT/BOOTX64.EFI'))
  const { bytes } = inspectEFI(efi)
  const image = await fs.readFile(path.join(child, 'dist/orbit.iso'))
  assert.ok(image.includes(efi))
  assert.equal(image.toString('ascii', 32769, 32774), 'CD001')
  assert.equal(image[450], 0xef)
  await npm(cwd, 'exec', '--offline', '--', 'vuefi', 'new', 'cinema', '-t', 'cinema', '-y')
  const cinema = path.join(cwd, 'cinema')
  await npm(cinema, 'exec', '--offline', '--', 'vuefi', 'build')
  const film = await fs.readFile(path.join(cinema, 'dist/EFI/BOOT/BOOTX64.EFI'))
  assert.ok(inspectEFI(film).bytes > 800000)
  assert.ok((await fs.readFile(path.join(cinema, 'dist/cinema.iso'))).includes(film))
  console.log('✓ Installed CLI built video, audio and captions into one EFI')
  await npm(cwd, 'exec', '--offline', '--', 'vuefi', 'new', 'studio', '-t', 'studio', '-y')
  const studio = path.join(cwd, 'studio')
  await npm(studio, 'exec', '--offline', '--', 'vuefi', 'build')
  const desk = await fs.readFile(path.join(studio, 'dist/EFI/BOOT/BOOTX64.EFI'))
  assert.ok(inspectEFI(desk).bytes > 3000000)
  assert.deepEqual(await fs.readdir(path.join(studio, 'dist/EFI')), ['BOOT'])
  const studioImage = await fs.readFile(path.join(studio, 'dist/studio.iso'))
  assert.ok(studioImage.includes(desk))
  console.log('✓ Installed CLI built the complete Cue Studio starter into one EFI')
  const component = path.join(cinema, 'App.vue')
  const template = await fs.readFile(component, 'utf8')
  await fs.writeFile(component, template.replace('<video ', '<video compression="jpeg" '))
  await npm(cinema, 'exec', '--offline', '--', 'vuefi', 'build', '--media-storage', 'external')
  const rootEFI = path.join(cinema, 'dist', 'EFI')
  const linked = await fs.readFile(path.join(rootEFI, 'BOOT', 'BOOTX64.EFI'))
  const license = await fs.readFile(path.join(root, 'runtime', 'vendor', 'LICENSE-MIT'))
  assert.ok(linked.includes(license) && !film.includes(license))
  const converted = (await fs.readdir(rootEFI)).find(
    (file) => file.startsWith('FLIGHT_') && file.endsWith('.VFM')
  )
  const packets = await fs.readFile(path.join(rootEFI, converted))
  assert.equal(packets.subarray(0, 4).toString('ascii'), 'VFM3')
  assert.ok((await fs.readFile(path.join(cinema, 'dist/cinema.iso'))).includes(packets))
  console.log('✓ Installed CLI built a JPEG video player with an indexed file and decoder notice')
  const music = path.join(cwd, 'file-player')
  await fs.mkdir(music)
  const cli = path.join(cwd, 'node_modules/vuefi/bin/vuefi.js')
  const absent = path.join(music, 'no-converter')
  await npm(cwd, 'exec', '--offline', '--', 'vuefi', 'new', 'photos', '-t', 'viewer', '-y')
  const viewer = path.join(cwd, 'photos')
  await exec(process.execPath, [cli, 'build'], {
    cwd: viewer,
    env: { ...process.env, VUEFI_FFMPEG: absent, VUEFI_FFPROBE: absent }
  })
  const gif = await fs.readFile(path.join(viewer, 'aurora.gif'))
  assert.deepEqual(await fs.readFile(path.join(viewer, 'dist/EFI/AURORA.GIF')), gif)
  assert.ok((await fs.readFile(path.join(viewer, 'dist/photos.iso'))).includes(gif))
  console.log('✓ Installed CLI built the GIF viewer without a converter')
  for (const format of ['mp3', 'ogg', 'aac', 'm4a']) {
    await makeTrack(music, format)
    await exec(process.execPath, [cli, 'build'], {
      cwd: music,
      env: { ...process.env, VUEFI_FFMPEG: absent, VUEFI_FFPROBE: absent }
    })
    const original = await fs.readFile(path.join(music, 'tone.' + format))
    assert.deepEqual(await fs.readFile(path.join(music, 'dist/EFI/TONE.' + format.toUpperCase())), original)
    assert.ok((await fs.readFile(path.join(music, 'dist/file-player.iso'))).includes(original))
    console.log('✓ Installed CLI packaged a native ' + format.toUpperCase() + ' player without a converter')
  }
  const movie = path.join(cwd, 'avi-player')
  await fs.mkdir(movie)
  const original = await makeAvi(movie)
  await fs.writeFile(path.join(movie, 'App.vue'), aviProject())
  await exec(process.execPath, [cli, 'build'], {
    cwd: movie,
    env: { ...process.env, VUEFI_FFMPEG: absent, VUEFI_FFPROBE: absent }
  })
  assert.deepEqual(await fs.readFile(path.join(movie, 'dist/EFI/DETAIL.AVI')), original)
  assert.ok((await fs.readFile(path.join(movie, 'dist/avi-player.iso'))).includes(original))
  console.log('✓ Installed CLI packaged a direct AVI player without a converter')
  const reel = path.join(cwd, 'mp4-player')
  await fs.mkdir(reel)
  const cove = await fs.readFile(path.join(base, 'library', 'cove.mp4'))
  await fs.writeFile(path.join(reel, 'cove.mp4'), cove)
  const checked = await exec(process.execPath, [cli, 'media', 'cove.mp4', '--inspect'], {
    cwd: reel,
    env: { ...process.env, VUEFI_FFMPEG: absent, VUEFI_FFPROBE: absent }
  })
  assert.match(checked.stdout, /H\.264 · 384 × 216 · 288 frames/)
  assert.match(checked.stdout, /Fits in one FAT32 file/)
  assert.deepEqual(await fs.readdir(reel), ['cove.mp4'])
  await fs.writeFile(path.join(reel, 'App.vue'), aviProject(['cove.mp4']).replace('.avi"', '.mp4"'))
  await exec(process.execPath, [cli, 'build'], {
    cwd: reel,
    env: { ...process.env, VUEFI_FFMPEG: absent, VUEFI_FFPROBE: absent }
  })
  assert.deepEqual(await fs.readFile(path.join(reel, 'dist/EFI/COVE.MP4')), cove)
  const mp4 = await fs.readFile(path.join(reel, 'dist/EFI/BOOT/BOOTX64.EFI'))
  inspectEFI(mp4)
  assert.ok(mp4.includes('Sam Leitch'))
  assert.ok((await fs.readFile(path.join(reel, 'dist/mp4-player.iso'))).includes(cove))
  console.log('✓ Installed CLI built an H.264 and AAC player without a converter')
  await npm(cwd, 'exec', '--offline', '--', 'vuefi', 'new', 'signal', '-t', 'testcard', '-y')
  const signal = path.join(cwd, 'signal')
  const preflight = await exec(process.execPath, [cli, 'check'], {
    cwd: signal,
    env: { ...process.env, VUEFI_FFMPEG: absent, VUEFI_FFPROBE: absent }
  })
  assert.match(preflight.stdout, /2 native media checks/)
  await assert.rejects(fs.stat(path.join(signal, 'dist')), { code: 'ENOENT' })
  await exec(process.execPath, [cli, 'build'], {
    cwd: signal,
    env: { ...process.env, VUEFI_FFMPEG: absent, VUEFI_FFPROBE: absent }
  })
  const check = await fs.readFile(path.join(signal, 'dist/EFI/BOOT/BOOTX64.EFI'))
  inspectEFI(check)
  for (const name of ['card.mp4', 'tone.wav'])
    assert.ok(check.includes(await fs.readFile(path.join(signal, name))))
  assert.deepEqual(await fs.readdir(path.join(signal, 'dist/EFI')), ['BOOT'])
  const signalImage = await fs.readFile(path.join(signal, 'dist/signal.iso'))
  assert.ok(signalImage.includes(check))
  console.log('✓ Installed CLI embedded a test movie and stereo signal without a converter')
  const journal = path.join(cwd, 'flight-log')
  await fs.mkdir(journal)
  await makeRecipe(journal, 'unicode')
  await exec(process.execPath, [cli, 'build'], { cwd: journal })
  const log = await fs.readFile(path.join(journal, 'dist/EFI/BOOT/BOOTX64.EFI'))
  assert.ok(log.includes('Noto Emoji, Copyright 2013 Google LLC'))
  assert.ok((await fs.readFile(path.join(journal, 'dist/flight-log.iso'))).includes(log))
  console.log('✓ Installed CLI rasterized Unicode pictograms into the flight log')
  console.log(`✓ ${tarball.filename} built a ${bytes}-byte dashboard and a ${image.length}-byte ISO`)
  if (values.export) {
    const installed = path.join(cwd, 'node_modules', 'vuefi')
    const tools = {}
    for (const name of ['devices', 'audio-test']) {
      const project = path.join(cwd, 'kit-' + name)
      await npm(cwd, 'exec', '--offline', '--', 'vuefi', 'new', 'kit-' + name, '-t', name, '-y')
      await npm(project, 'exec', '--offline', '--', 'vuefi', 'build')
      tools[name + '.efi'] = await fs.readFile(path.join(project, 'dist/EFI/BOOT/BOOTX64.EFI'))
      tools[name + '.iso'] = await fs.readFile(path.join(project, 'dist/kit-' + name + '.iso'))
      inspectEFI(tools[name + '.efi'])
      assert.ok(tools[name + '.iso'].includes(tools[name + '.efi']))
    }
    await exportKit(path.resolve(values.export), {
      ...tools,
      [tarball.filename]: await fs.readFile(path.join(cwd, tarball.filename)),
      'studio.efi': desk,
      'studio.iso': studioImage,
      'testcard.efi': check,
      'testcard.iso': signalImage,
      'README.md': await fs.readFile(path.join(installed, 'docs', 'kit.md')),
      LICENSE: await fs.readFile(path.join(installed, 'LICENSE')),
      'THIRD_PARTY.md': await fs.readFile(path.join(installed, 'THIRD_PARTY.md'))
    })
    console.log(`✓ Exported the tested kit to ${path.resolve(values.export)}`)
  }
} finally {
  await fs.rm(cwd, { force: true, recursive: true })
}
