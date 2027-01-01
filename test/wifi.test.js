import fs from 'node:fs/promises'
import path from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { build } from '../src/build.js'
import { compile } from '../src/compiler/index.js'
import { isoProfile, prepareWifi, setupWifi } from '../src/wifi.js'
import { efiFiles } from './iso.js'
import { parseEnv } from 'node:util'
import { example, scratch, preview, root } from './support.js'

test('Wi-Fi · legacy sidecar alone never opts a project into a private ISO', async (t) => {
  const dir = await scratch(t)
  for (const name of ['App.vue', 'vuefi.config.json'])
    await fs.copyFile(path.join(example('wifi'), name), path.join(dir, name))
  const ssid = 'Lab ' + randomUUID().slice(-8)
  const key = randomUUID() + ' $# ='
  const { body } = compile(dir)
  for (const value of [ssid, key, 'WIFI_PASSWORD', 'WIFI_SSID']) assert.ok(!body.includes(value))
  await fs.writeFile(path.join(dir, '.env'), `WIFI_SSID="${ssid}"\nWIFI_PASSWORD='${key}'\n`, { mode: 0o600 })
  const run = promisify(execFile)
  const cli = () =>
    run(process.execPath, [path.join(root, 'bin', 'vuefi.js'), 'network', '--prepare'], { cwd: dir })
  const { stdout, stderr } = await cli()
  for (const secret of [key, ssid]) assert.ok(!(stdout + stderr).includes(secret))
  const sidecar = path.join(dir, '.vuefi', 'WIFI.CFG')
  const profile = await fs.readFile(sidecar, 'utf8')
  assert.equal(profile, `VUEFI-WIFI-1\nsecurity=wpa2\nhidden=0\nssid=${ssid}\npassword=${key}\n`)
  if (process.platform !== 'win32') assert.equal((await fs.stat(sidecar)).mode & 0o077, 0)
  const efi = await build(dir)
  const wasm = await build(dir, { preview: true })
  for (const bytes of [efi.data, wasm.data, await fs.readFile(efi.iso)])
    for (const secret of [ssid, key]) {
      for (const encoding of ['utf8', 'utf16le'])
        assert.equal(bytes.includes(Buffer.from(secret, encoding)), false)
    }
  assert.ok(!efi.files.some((f) => f.endsWith('.env') || f.endsWith('.CFG')))
  assert.deepEqual(await fs.readdir(path.join(dir, 'dist', 'EFI')), ['BOOT'])
  await fs.writeFile(sidecar, 'unrelated')
  await assert.rejects(prepareWifi(dir), /unrelated/)
  assert.equal(await fs.readFile(sidecar, 'utf8'), 'unrelated')
})
test('Wi-Fi · profile validation and conversion errors mask values', async (t) => {
  const secret = randomUUID()
  const dir = await scratch(t, '<template><p>Hello</p></template>')
  const config = (wifi) =>
    fs.writeFile(path.join(dir, 'vuefi.config.json'), JSON.stringify({ network: { wifi } }))
  const masked = (e) => !e.message.includes(secret)
  await config({ ssid: 'abc', password: secret })
  assert.throws(() => compile(dir), masked)
  await assert.rejects(prepareWifi(dir), masked)
  await config({ ssid: '${WIFI_SSID}', password: '${WIFI_PASSWORD}', security: 'wpa3', hidden: true })
  await fs.writeFile(path.join(dir, '.env'), `WIFI_SSID='too long ${secret}'\nWIFI_PASSWORD='short'\n`)
  await assert.rejects(prepareWifi(dir), masked)
  await fs.writeFile(path.join(dir, '.env'), `WIFI_SSID='Été'\nWIFI_PASSWORD='${secret}'\n`)
  assert.ok(
    (await fs.readFile(await prepareWifi(dir), 'utf8')).includes('security=wpa3\nhidden=1\nssid=Été\n')
  )
  await config({ ssid: 'Library', security: 'open' })
  assert.ok((await fs.readFile(await prepareWifi(dir), 'utf8')).endsWith('password=\n'))
  await config({ ssid: 'Library', security: 'open', password: secret })
  assert.throws(() => compile(dir), masked)
})
test('Wi-Fi · preview distinguishes its browser transport from firmware Wi-Fi', async () => {
  const ui = await preview(example('wifi'), 800, 600)
  assert.match(ui.id('diagnostic').text, /EFI/)
  assert.ok(ui.id('join').disabled)
  ui.tap('scan')
  assert.match(ui.id('diagnostic').text, /EFI/)
  assert.equal(ui.fault(), '')
})

const cli = (dir, ...args) =>
  promisify(execFile)(process.execPath, [path.join(root, 'bin', 'vuefi.js'), ...args], { cwd: dir })

test('Wi-Fi · one command creates an editable profile and keeps existing data on repeated setup', async (t) => {
  const dir = await scratch(t)
  const read = (name) => fs.readFile(path.join(dir, name), 'utf8')
  await cli(root, 'wifi', dir)
  const config = JSON.parse(await read('vuefi.config.json'))
  assert.equal(config.network.wifi.embedInIso, true)
  assert.ok(['firmware', 'intel9560', 'acer9560'].includes(config.network.driver))
  assert.equal(config.network.wifi.security, 'wpa2')
  assert.deepEqual(parseEnv(await read('.env')), { WIFI_SSID: '', WIFI_PASSWORD: '' })
  const ignore = await read('.gitignore')
  for (const rule of ['.env', '.vuefi/', 'dist/', 'WIFI.CFG', '*.iso'])
    assert.ok(ignore.split('\n').includes(rule))
  await assert.rejects(isoProfile(dir, { network: true }), /Fill in.*\.env.*--public/)

  const secret = randomUUID()
  const original = '# Local values\r\nAPI_KEY=' + secret + "\r\nHOME_SSID='Université #3'"
  const network = {
    preferredInterface: 'wifi',
    timeout: 4567,
    autoConnect: false,
    ca: 'cert.pem',
    wifi: { ssid: '${HOME_SSID}', password: '${WIFI_KEY}', hidden: true, security: 'wpa3' }
  }
  const configured = { networkSpinner: 'blocking', network }
  await fs.writeFile(path.join(dir, 'vuefi.config.json'), JSON.stringify(configured))
  await fs.writeFile(path.join(dir, '.env'), original)
  await fs.writeFile(path.join(dir, '.gitignore'), '# My files\r\ncache/\r\n.env')
  const { stdout, stderr } = await cli(dir, 'wifi')
  assert.doesNotMatch(stdout + stderr, new RegExp(secret + '|Université'))
  assert.match(stdout, /plain text/)
  assert.equal(await read('.env'), original + "\r\nWIFI_KEY=''\r\n")
  network.wifi.embedInIso = true
  network.driver = 'firmware'
  assert.deepEqual(JSON.parse(await read('vuefi.config.json')), configured)
  const before = await Promise.all(['.env', 'vuefi.config.json', '.gitignore'].map(read))
  assert.ok(before[2].startsWith('# My files\r\ncache/\r\n.env\r\n'))
  await cli(dir, 'wifi')
  assert.deepEqual(await Promise.all(['.env', 'vuefi.config.json', '.gitignore'].map(read)), before)
  assert.deepEqual((await fs.readdir(dir)).sort(), ['.env', '.gitignore', 'vuefi.config.json'])
  if (process.platform !== 'win32') assert.equal((await fs.stat(path.join(dir, '.env'))).mode & 0o777, 0o600)
})

test('Wi-Fi · reject unsafe setup before writing, avoid process secrets and respect open profiles', async (t) => {
  const dir = await scratch(t)
  const write = (name, data) => fs.writeFile(path.join(dir, name), data)
  const config = (network) => write('vuefi.config.json', JSON.stringify({ network }))
  const ssid = '${WIFI_SSID}'
  const password = '${WIFI_PASSWORD}'
  await assert.rejects(cli(dir, 'wifi', '--network', 'unsupported'), /network.driver/)
  assert.deepEqual(await fs.readdir(dir), [])
  await config({ preferredInterface: 'ethernet' })
  await assert.rejects(setupWifi(dir), /disabled/)
  await config({ wifi: { ssid, password, embedInIso: 'true' } })
  await assert.rejects(setupWifi(dir), /embedInIso/)
  assert.deepEqual(await fs.readdir(dir), ['vuefi.config.json'])
  await config({ wifi: { security: 'wpa2' } })
  await write('.env', 'x'.repeat(65537))
  await assert.rejects(setupWifi(dir), /64 KiB/)
  await fs.unlink(path.join(dir, '.env'))
  if (process.platform !== 'win32') {
    await write('other', 'unrelated')
    for (const file of ['.env', '.gitignore']) {
      await fs.symlink(path.join(dir, 'other'), path.join(dir, file))
      await assert.rejects(setupWifi(dir), /regular/)
      await fs.unlink(path.join(dir, file))
    }
    assert.equal(await fs.readFile(path.join(dir, 'other'), 'utf8'), 'unrelated')
    assert.deepEqual((await fs.readdir(dir)).sort(), ['other', 'vuefi.config.json'])
  }
  await setupWifi(dir)
  await write('.env', 'WIFI_SSID=Lab\n')
  const previous = process.env.WIFI_PASSWORD
  try {
    process.env.WIFI_PASSWORD = randomUUID()
    await assert.rejects(isoProfile(dir, { network: true }), /\.env/)
  } finally {
    if (previous === undefined) delete process.env.WIFI_PASSWORD
    else process.env.WIFI_PASSWORD = previous
  }
  await config({ wifi: { ssid, security: 'open' } })
  await setupWifi(dir)
  assert.equal(await fs.readFile(path.join(dir, '.env'), 'utf8'), 'WIFI_SSID=Lab\n')
  assert.equal(
    (await isoProfile(dir, { network: true })).toString(),
    'VUEFI-WIFI-1\nsecurity=open\nhidden=0\nssid=Lab\npassword=\n'
  )
  await assert.rejects(isoProfile(dir, {}), /network application/)
  await config({ wifi: { ssid, password, security: 'wpa3', embedInIso: true } })
  await assert.rejects(isoProfile(dir, { acer: true }), /visible WPA2/)
  for (const args of [
    ['wifi', '--public'],
    ['build', '--public', '--no-iso'],
    ['run', '--public'],
    ['network', '--public']
  ])
    await assert.rejects(cli(dir, ...args), /Option unavailable/)
})

test('Wi-Fi · a private boot ISO is the only output with the selected local credentials', async (t) => {
  const dir = await scratch(
    t,
    '<script setup>const net=useNetwork()</script><template><p>{{ net.status }}</p></template>'
  )
  const read = (name) => fs.readFile(path.join(dir, name))
  const ssid = 'Café #' + randomUUID().slice(-8)
  const key = randomUUID() + ' $ # ='
  const other = randomUUID()
  const env = path.join(dir, '.env')
  await fs.writeFile(env, 'EXTRA=' + other + "\nWIFI_SSID='" + ssid + "'\nWIFI_PASSWORD='" + key + "'\n")
  await fs.mkdir(path.join(dir, '.vuefi'))
  await fs.writeFile(path.join(dir, '.vuefi/WIFI.CFG'), other)
  await cli(dir, 'wifi', '--network', 'firmware')
  const result = await cli(dir, 'build')
  assert.ok(result.stdout.includes(path.join('private', path.basename(dir) + '.iso')))
  assert.match(result.stdout, /plain text/)
  const name = path.join('dist/private', path.basename(dir) + '.iso')
  const iso = await read(name)
  assert.ok(!iso.includes(other))
  const expected = 'VUEFI-WIFI-1\nsecurity=wpa2\nhidden=0\nssid=' + ssid + '\npassword=' + key + '\n'
  assert.equal(efiFiles(iso, false).get('WIFI.CFG;1').toString(), expected)
  assert.equal(efiFiles(iso).get('WIFI.CFG').toString(), expected)
  const fat = iso.subarray(iso.readUInt32LE(454) * 512)
  assert.ok(fat.includes('WIFI    CFG') && fat.includes(expected))
  if (process.platform !== 'win32') {
    for (const file of ['.env', name]) assert.equal((await fs.stat(path.join(dir, file))).mode & 0o777, 0o600)
  }
  assert.deepEqual((await fs.readdir(path.join(dir, 'dist'))).sort(), ['EFI', 'private'])
  assert.deepEqual(await fs.readdir(path.join(dir, 'dist/EFI')), ['BOOT'])
  assert.equal((await read('.vuefi/WIFI.CFG')).toString(), other)
  const efi = await read('dist/EFI/BOOT/BOOTX64.EFI')
  assert.ok(efiFiles(iso).get('BOOT').get('BOOTX64.EFI').equals(efi))

  // Invalid/missing credentials cannot overwrite a working ISO. Other targets skip .env entirely.
  await fs.writeFile(env, 'WIFI_SSID=Lab\nWIFI_PASSWORD=short\n')
  await assert.rejects(cli(dir, 'build'), (e) => /8–63/.test(e.stderr) && !e.stderr.includes('short'))
  await fs.unlink(env)
  await fs.mkdir(env)
  const clean = await cli(dir, 'build', '--public')
  const plain = await read(path.join('dist', path.basename(dir) + '.iso'))
  assert.ok(clean.stdout.includes(path.basename(dir) + '.iso'))
  assert.ok(!efiFiles(plain).has('WIFI.CFG'))
  assert.ok(efiFiles(plain).get('BOOT').get('BOOTX64.EFI').equals(efi))
  await cli(dir, 'build', '--no-iso')
  assert.ok((await read(name)).equals(iso))
  const preview = await build(dir, { preview: true })
  const logs = Buffer.from(result.stdout + result.stderr + clean.stdout + clean.stderr)
  for (const data of [logs, efi, preview.data, plain, await read('vuefi.config.json')])
    for (const secret of [key, ssid, other])
      for (const encoding of ['utf8', 'utf16le']) assert.ok(!data.includes(Buffer.from(secret, encoding)))
  await fs.rmdir(env)
  await fs.writeFile(env, 'WIFI_SSID=Second\nWIFI_PASSWORD=' + other + '\n')
  await cli(dir, 'build')
  const changed = await read(name)
  assert.ok(changed.includes('password=' + other + '\n') && !changed.includes(key))
  assert.ok((await read(path.join('dist', path.basename(dir) + '.iso'))).equals(plain))
})
