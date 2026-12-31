import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { createRequire } from 'node:module'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { build, inspectEFI, toolchain } from '../src/build.js'
import { stationAtlas } from '../src/intel9560.js'
import { compile } from '../src/compiler/index.js'
import { root, scratch, preview } from './support.js'
import { efiFiles } from './iso.js'
import { firmware, native, testDriver, verifySources } from './iwm/native.js'

const exec = promisify(execFile)

test('PH317-52 · ACPI guards and recorded transitions', { skip: !native }, async (t) => {
  const dir = await scratch(t)
  const { cc, env } = toolchain()
  for (const part of ['qualify', 'pci', 'mouse', 'measure', 'handoff', 'app']) {
    await t.test(part, async () => {
      const exe = path.join(dir, part)
      await exec(
        cc[0],
        [
          ...cc.slice(1),
          '-std=gnu11',
          '-O1',
          '-UNDEBUG',
          '-fshort-wchar',
          '-no-pie',
          '-iquote',
          path.join(root, 'runtime'),
          ...(part === 'mouse'
            ? ['port', 'intel/iwl', 'intel/wlan'].flatMap((dir) => [
                '-iquote',
                path.join(root, 'drivers/iwm9560', dir)
              ])
            : []),
          path.join(root, 'tools/acer9560/test-' + part + '.c'),
          ...(process.env.VUEFI_SANITIZE
            ? ['-fsanitize=address,undefined', '-fno-sanitize-recover=all']
            : []),
          '-o',
          exe
        ],
        {
          cwd: dir,
          env: {
            ...env,
            ZIG_GLOBAL_CACHE_DIR: path.join(dir, 'cache'),
            ZIG_LOCAL_CACHE_DIR: path.join(dir, 'local')
          }
        }
      )
      const { stdout } = await exec(exe, [], { timeout: 15000 })
      if (part === 'measure') assert.match(stdout, /3 PH317-52 hardware summaries/)
      assert.match(stdout, /passed/)
    })
  }
})

test(
  'PH317-52 · station, direct DMA, WPA2, DHCP and teardown without EFI services',
  { skip: !native },
  async (t) => {
    const scenarios = [
      'calibration badcal overcal nocal',
      'endcap masked masked_master nomask nomaster latevtd latebar',
      'board dma stopfail revision invalid move msix loop decode master limit access blocked_join',
      'open protected profile stale vtd rfkill reject noalive timeout nokey wrong wrongpass',
      'norng bar sleep msi match rescan blocked idle nodhcp repeat abort iteration shortscan uid'
    ]
      .join(' ')
      .split(' ')
    await testDriver(t, scenarios, true)
  }
)

test('PH317-52 · CLI builds an isolated, reproducible hybrid ISO with complete sources', async (t) => {
  const dir = await scratch(t, 'invalid Vue source must never enter the station image')
  const cli = (...args) => exec(process.execPath, [path.join(root, 'bin/vuefi.js'), ...args], { cwd: dir })
  const secret = 'station-test-do-not-package'
  await fs.writeFile(path.join(dir, '.env'), 'WIFI_PASSWORD=' + secret + '\n')
  const dist = path.join(dir, 'dist')
  await fs.mkdir(path.join(dist, 'EFI'), { recursive: true })
  await fs.writeFile(path.join(dist, 'EFI/WIFI.CFG'), secret)
  await fs.writeFile(path.join(dist, 'vuefi.iso'), 'previous build')
  assert.match((await cli('help')).stdout, /network --acer9560/)
  for (const args of [
    ['build', '--acer9560'],
    ['network', '--acer9560', '--prepare'],
    ['network', '--demo', '--acer9560']
  ])
    await assert.rejects(cli(...args), (e) => e.code === 1)
  const result = await cli('network', '--acer9560')
  assert.match(result.stdout, /PH317-52/)
  assert.match(result.stdout, /F2.*Enter.*scan/)
  assert.equal(await fs.readFile(path.join(dist, 'vuefi.iso'), 'utf8'), 'previous build')
  assert.equal(await fs.readFile(path.join(dist, 'EFI/WIFI.CFG'), 'utf8'), secret)
  const read = (name) => fs.readFile(path.join(dist, 'acer9560/EFI', name))
  const iso = await fs.readFile(path.join(dist, 'acer9560', path.basename(dir) + '.iso'))
  assert.ok(!iso.includes(secret))
  assert.equal(iso.readUInt16LE(510), 0xaa55)
  assert.equal(iso[450], 0xef)
  assert.equal(iso.readUInt32LE(454), 2048)
  assert.equal((iso.readUInt32LE(454) + iso.readUInt32LE(458)) * 512, iso.length)
  const elTorito = iso.readUInt32LE(17 * 2048 + 71) * 2048
  assert.equal(iso[elTorito + 1], 0xef)
  assert.equal(iso[elTorito + 32], 0x88)
  assert.equal(iso.readUInt32LE(elTorito + 40) * 4, 2048)
  const names = ['BOOT/BOOTX64.EFI', 'INTEL.TXT', 'IWM9.UC', 'IWMINFO.TXT', 'IWMSRC.TGZ']
  assert.deepEqual(
    (await fs.readdir(path.join(dist, 'acer9560/EFI'), { recursive: true }))
      .map((x) => x.replaceAll('\\', '/'))
      .sort(),
    ['BOOT', ...names].sort()
  )
  for (const name of names) assert.ok(iso.includes(await read(name)), name)
  assert.deepEqual(await read('IWM9.UC'), await fs.readFile(firmware))
  const efi = await read(names[0])
  assert.ok(inspectEFI(efi).entry)
  assert.ok(efi.includes(Buffer.from('Intel 9560   /   PCI 2', 'utf16le')))
  for (const marker of ['TCG', 'test-token!', 'Aurora', '192.0.2.42', 'station-vm'])
    for (const encoding of ['utf8', 'utf16le'])
      assert.equal(efi.includes(Buffer.from(marker, encoding)), false, marker)
  const info = (await read('IWMINFO.TXT')).toString()
  for (const license of [
    /GNU GENERAL PUBLIC LICENSE/,
    /Swedish Institute of Computer Science/,
    /SIL OPEN FONT LICENSE/i
  ])
    assert.match(info, license)
  const generated = new Map([
    ['drivers/iwm9560/acer/generated/atlas.h', await stationAtlas()],
    ['INTER.TXT', await fs.readFile(createRequire(import.meta.url).resolve('@fontsource/inter/LICENSE'))]
  ])
  const extra = (await fs.readFile(path.join(root, 'drivers/iwm9560/acer/sources.list'), 'utf8'))
    .trim()
    .split(/\r?\n/)
  const extract = path.join(dir, 'rebuild')
  await verifySources(await read('IWMSRC.TGZ'), extra, generated, extract)
  const rebuild = await import(pathToFileURL(path.join(extract, 'drivers/iwm9560/build.mjs')))
  const compiled = await rebuild.buildStation(
    toolchain(),
    await fs.readFile(path.join(extract, 'drivers/iwm9560/acer/generated/atlas.h'))
  )
  assert.ok(efi.equals(compiled), 'The complete source archive must reproduce the distributed application')

  // Setup is explicit even for the standalone station, which has no Vue entry point.
  await cli('wifi')
  await fs.writeFile(path.join(dir, '.env'), 'WIFI_SSID=Lab\nWIFI_PASSWORD=' + secret + '\n')
  const privateBuild = await cli('network', '--acer9560')
  assert.match(privateBuild.stdout, /private[\\/].+\.iso/)
  assert.match(privateBuild.stdout, /F5.*Enter/)
  assert.ok(!(privateBuild.stdout + privateBuild.stderr).includes(secret))
  const volume = efiFiles(await fs.readFile(path.join(dist, 'acer9560/private', path.basename(dir) + '.iso')))
  assert.ok(volume.get('WIFI.CFG').includes('password=' + secret + '\n'))
  assert.ok(volume.get('BOOT').get('BOOTX64.EFI').equals(efi))
  assert.ok(!(await fs.readdir(path.join(dist, 'acer9560/EFI'))).includes('WIFI.CFG'))
  await cli('network', '--acer9560', '--public')
  assert.ok((await fs.readFile(path.join(dist, 'acer9560', path.basename(dir) + '.iso'))).equals(iso))
})

test('PH317-52 · explicit Vue station launcher, preview, name collision and ordinary components', async (t) => {
  const dir = await scratch(t)
  const cli = (...args) =>
    exec(process.execPath, [path.join(root, 'bin/vuefi.js'), 'new', ...args, '--network', 'acer9560', '-y'], {
      cwd: dir
    })
  await assert.rejects(
    cli('wrong', '-t', 'http-client'),
    (e) => e.code === 1 && /wifi starter/.test(e.stdout + e.stderr)
  )
  const created = (await cli('wifi-station')).stdout
  assert.match(created, /PH317-52/)
  assert.match(created, /F2 again.*Enter.*scan/)
  const app = path.join(dir, 'wifi-station')
  assert.match(await fs.readFile(path.join(app, 'README.md'), 'utf8'), /network --acer9560/)
  const program = compile(app)
  assert.ok(program.acer9560 && !program.intel9560 && !program.network)
  const ui = await preview(app, 1024, 768)
  try {
    assert.ok(ui.texts().includes('Station Wi-Fi'))
    ui.tap('station')
    assert.ok(ui.texts().includes('Test image launch in QEMU'))
  } finally {
    ui.close?.()
  }
  const output = await build(app)
  const entry = output.assets.find((name) => path.basename(name) === 'ACER9560.EFI')
  assert.ok(entry && inspectEFI(await fs.readFile(entry)).entry)
  assert.equal(output.assets.length, 5)
  const before = await fs.readFile(output.iso)
  const folder = path.join(app, 'apps', 'acer9560')
  await fs.mkdir(folder, { recursive: true })
  await fs.writeFile(path.join(folder, 'App.vue'), '<template><p>Reserved</p></template>')
  await assert.rejects(build(app), /reserves the companion name ACER9560/)
  assert.ok(before.equals(await fs.readFile(output.iso)))
  const write = (call) =>
    fs.writeFile(
      path.join(app, 'App.vue'),
      '<template><button @click="' + call + '">Wi-Fi</button></template>'
    )
  await write("uefi.launchWifiStation('other')")
  assert.throws(() => compile(app), /launchWifiStation.*acer9560/)
  await write("uefi.launch('/EFI/ACER9560.EFI')")
  assert.equal(compile(app).acer9560, false)
})

test('PH317-52 · add the station to an existing Intel Wi-Fi project without duplicating firmware', async (t) => {
  const dir = await scratch(t)
  await exec(
    process.execPath,
    [path.join(root, 'bin/vuefi.js'), 'new', 'radio', '--network', 'intel9560', '-y'],
    {
      cwd: dir
    }
  )
  const app = path.join(dir, 'radio')
  const file = path.join(app, 'App.vue')
  const source = await fs.readFile(file, 'utf8')
  const original = compile(app)
  assert.ok(original.intel9560 && !original.acer9560)
  const button = `<button v-if="wifi.needsAction" @click="uefi.launchWifiStation('acer9560')">Station ACPI</button>`
  await fs.writeFile(file, source.replace('</article>', button + '</article>'))
  const result = await build(app)
  assert.ok(result.intel9560 && result.acer9560 && result.network)
  const files = result.assets.map((name) => path.basename(name)).sort()
  assert.deepEqual(files, [
    'ACER9560.EFI',
    'INTEL.TXT',
    'IWM9.UC',
    'IWM9560.EFI',
    'IWMINFO.TXT',
    'IWMSRC.TGZ'
  ])
  const image = await fs.readFile(result.iso)
  const microcode = await fs.readFile(firmware)
  for (const [file, type] of [
    ['ACER9560.EFI', 10],
    ['IWM9560.EFI', 11]
  ]) {
    const data = await fs.readFile(path.join(app, 'dist/EFI', file))
    assert.ok(inspectEFI(data, type).entry && image.includes(data))
  }
  assert.ok(image.includes(microcode))
  assert.equal(image.indexOf(microcode), image.lastIndexOf(microcode))
})

test('PH317-52 · ACPI app is explicit and rejects unavailable firmware APIs at check time', async (t) => {
  const dir = await scratch(t)
  const app = path.join(dir, 'App.vue')
  const config = path.join(dir, 'vuefi.config.json')
  const cli = (...args) => exec(process.execPath, [path.join(root, 'bin/vuefi.js'), ...args], { cwd: dir })
  const base = '<script setup>const link = useNetwork()</script><template><main>{{ link.ip }}'
  const source = (part = '') => base + part + '</main></template>'
  for (const [part, error] of [
    ['{{ link.ssid }}', /F2, F3 or F5/],
    ['{{ uefi.memory }}', /memory map/],
    ['{{ uefi.audioAvailable }}', /Audio devices/],
    ['<button @click="uefi.launchWifiStation(\'acer9560\')">Launch</button>', /File access/],
    ['<button @click="link.disconnect()">Disconnect</button>', /F4/]
  ]) {
    await fs.writeFile(app, source(part))
    assert.throws(() => compile(dir, { acerApp: true, check: true }), error)
    assert.equal(compile(dir, { check: true }).acerApp, false)
  }
  await fs.writeFile(
    app,
    source('<button @click="uefi.setPointerSpeed(100, 100)">{{ uefi.pointer }}</button>')
  )
  assert.ok(compile(dir, { acerApp: true, check: true }).acerApp)
  await fs.writeFile(app, '<template><p>No network</p></template>')
  await assert.rejects(
    cli('check', '--network', 'acer9560'),
    (e) => e.code === 1 && /useNetwork/.test(e.stdout + e.stderr)
  )
  await fs.writeFile(app, source())
  for (const network of [
    { preferredInterface: 'usb' },
    { enabled: false },
    { autoConnect: false },
    { dns: '10.0.2.3' },
    { preferredInterface: 'wifi', driver: 'intel9560' },
    { wifi: { ssid: 'sample', security: 'open', hidden: true } },
    { wifi: { ssid: 'sample', security: 'wpa3', password: '${WIFI_PASSWORD}' } }
  ]) {
    await fs.writeFile(config, JSON.stringify({ network }))
    assert.throws(() => compile(dir, { acerApp: true, check: true }), /acer9560|Acer station/)
  }
  await fs.writeFile(config, '{}')
  const result = await cli('check', '--network', 'acer9560')
  assert.match(result.stdout, /Checked/)
  await assert.rejects(build(dir, { preview: true, acerApp: true }), /regular target/)
  await fs.mkdir(path.join(dir, 'apps', 'extra'), { recursive: true })
  await assert.rejects(build(dir, { acerApp: true }), /without apps/)
  await assert.rejects(cli('check', '--network', 'acer9560'), (e) => /without apps/.test(e.stdout + e.stderr))
})

test('PH317-52 · native session build keeps credentials out and ships a reproducible child', async (t) => {
  const dir = await scratch(
    t,
    '<script setup>const link=useNetwork()</script><template><div>{{ link.interface }} {{ link.ip }} {{ uefi.clock }}</div></template>'
  )
  const marker = 'private-marker-never-in-boot-media'
  await fs.writeFile(path.join(dir, '.env'), 'WIFI_PASSWORD=' + marker)
  await fs.mkdir(path.join(dir, '.vuefi'))
  await fs.writeFile(path.join(dir, '.vuefi/WIFI.CFG'), marker)
  await fs.mkdir(path.join(dir, 'dist'))
  await fs.writeFile(path.join(dir, 'dist/vuefi.iso'), 'previous build')
  const { stdout } = await exec(
    process.execPath,
    [path.join(root, 'bin/vuefi.js'), 'build', '--network', 'acer9560'],
    { cwd: dir }
  )
  assert.match(stdout, /PH317-52.*No profile included.*offline/)
  assert.doesNotMatch(stdout, /F[2348]\b/)
  assert.equal(await fs.readFile(path.join(dir, 'dist/vuefi.iso'), 'utf8'), 'previous build')
  const out = path.join(dir, 'dist/acer-app')
  const read = (name) => fs.readFile(path.join(out, 'EFI', name))
  const names = ['BOOT/BOOTX64.EFI', 'VNET9560.EFI', 'IWM9.UC', 'IWMSRC.TGZ', 'IWMINFO.TXT', 'INTEL.TXT']
  const iso = await fs.readFile(path.join(out, path.basename(dir) + '.iso'))
  assert.deepEqual(
    (await fs.readdir(path.join(out, 'EFI'), { recursive: true })).map((x) => x.replaceAll('\\', '/')).sort(),
    ['BOOT', ...names].sort()
  )
  for (const file of names) assert.ok(iso.includes(await read(file)), file)
  const parent = await read(names[0]),
    child = await read(names[1])
  assert.ok(inspectEFI(parent).entry && inspectEFI(child).entry)
  assert.ok(parent.includes(Buffer.from('\\EFI\\VNET9560.EFI', 'utf16le')))
  const mouse = Buffer.from('Diagnostic de la souris USB', 'utf16le')
  const panel = Buffer.from('VueFI  /  ', 'utf16le')
  assert.ok(!iso.includes(mouse) && !iso.includes(panel))
  for (const text of [marker, 'test-token!', 'Test TCG', 'Aurora', '192.0.2.42'])
    for (const encoding of ['utf8', 'utf16le']) assert.ok(!iso.includes(Buffer.from(text, encoding)), text)
  assert.deepEqual(await read('IWM9.UC'), await fs.readFile(firmware))
  const manifest = (await fs.readFile(path.join(root, 'drivers/iwm9560/acer/sources.list'), 'utf8'))
    .trim()
    .split(/\r?\n/)
  const atlas = await stationAtlas()
  const extract = path.join(dir, 'source')
  await verifySources(
    await read('IWMSRC.TGZ'),
    manifest,
    new Map([
      ['drivers/iwm9560/acer/generated/atlas.h', atlas],
      ['INTER.TXT', await fs.readFile(createRequire(import.meta.url).resolve('@fontsource/inter/LICENSE'))]
    ]),
    extract
  )
  const rebuild = await import(pathToFileURL(path.join(extract, 'drivers/iwm9560/build.mjs')))
  assert.ok(child.equals(await rebuild.buildStation(toolchain(), atlas, { application: true })))

  const cli = (...args) => exec(process.execPath, [path.join(root, 'bin/vuefi.js'), ...args], { cwd: dir })
  await fs.writeFile(path.join(dir, 'package.json'), JSON.stringify({ name: 'pokemon' }))
  const setup = await cli('wifi', '--network', 'acer9560')
  assert.match(setup.stdout, /network.driver = acer9560/)
  assert.match(setup.stdout, /dist\/acer-app\/private\/pokemon\.iso/)
  assert.equal(compile(dir).acerApp, true)
  assert.match((await cli('check')).stdout, /Checked/)
  const webPreview = await build(dir, { preview: true })
  assert.equal(webPreview.acerApp, false)
  assert.equal(webPreview.dev, true)
  await fs.writeFile(path.join(dir, '.env'), 'WIFI_SSID=TestLab\nWIFI_PASSWORD=' + marker + '\n')
  const privateBuild = await cli('build')
  assert.match(privateBuild.stdout, /Automatic Wi-Fi.*without confirmation/)
  assert.doesNotMatch(privateBuild.stdout, /F[23458]\b|TestLab/)
  assert.ok(!(privateBuild.stdout + privateBuild.stderr).includes(marker))
  const privatePath = path.join(out, 'private', 'pokemon.iso')
  const privateISO = await fs.readFile(privatePath)
  const privateMedia = efiFiles(privateISO)
  assert.ok(privateMedia.get('WIFI.CFG').includes('password=' + marker + '\n'))
  assert.ok(!privateMedia.get('BOOT').get('BOOTX64.EFI').includes(marker))
  assert.ok(privateMedia.get('VNET9560.EFI').equals(child))
  assert.ok(!(await fs.readdir(path.join(out, 'EFI'))).includes('WIFI.CFG'))
  const shared = await cli('build', '--public')
  assert.match(shared.stdout, /No profile included.*offline/)
  const sharedMedia = await fs.readFile(path.join(out, 'pokemon.iso'))
  assert.ok((await fs.readFile(privatePath)).equals(privateISO))
  assert.ok(!sharedMedia.includes(marker) && !efiFiles(sharedMedia).has('WIFI.CFG'))
  // Compare with the last production build. The initial build preceded
  // 'vuefi wifi', which changed the project's network configuration.
  const production = efiFiles(sharedMedia)
  const dev = await cli('build', '--dev')
  assert.match(dev.stdout, /Automatic Wi-Fi.*F4.*F8/)
  assert.ok(!(dev.stdout + dev.stderr).includes(marker))
  const devDir = path.join(dir, 'dist/dev/acer-app')
  const debug = efiFiles(await fs.readFile(path.join(devDir, 'private/pokemon.iso')))
  assert.ok(debug.get('WIFI.CFG').equals(privateMedia.get('WIFI.CFG')))
  assert.ok(debug.get('BOOT').get('BOOTX64.EFI').includes(panel))
  assert.ok(debug.get('VNET9560.EFI').includes(mouse))
  assert.ok((await read(names[0])).equals(production.get('BOOT').get('BOOTX64.EFI')))
  assert.ok((await read(names[1])).equals(production.get('VNET9560.EFI')))
  assert.ok((await fs.readFile(privatePath)).equals(privateISO))
})
