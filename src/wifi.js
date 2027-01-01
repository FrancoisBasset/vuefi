import fs from 'node:fs/promises'
import path from 'node:path'
import { parseEnv } from 'node:util'
import { readConfig, validateNetwork } from './compiler/network.js'
import { detectWifiDriver } from './devices.js'

const envLimit = 65536
const reference = /^\$\{([A-Z_][A-Z_0-9]*)\}$/

async function localText(dir, file) {
  const name = path.join(dir, file)
  let stat
  try {
    stat = await fs.lstat(name)
  } catch (error) {
    if (error.code === 'ENOENT') return {}
    throw error
  }
  if (!stat.isFile() || stat.size > envLimit)
    throw new Error('Use a regular ' + file + ' file up to 64 KiB without symlinks.')
  const bytes = await fs.readFile(name)
  const text = bytes.toString('utf8')
  if (!bytes.equals(Buffer.from(text)) || text.includes('\0'))
    throw new Error('Use UTF-8 text in ' + file + '.')
  return { text, mode: stat.mode & 0o777 }
}

// Parse values as data. Never evaluate shell syntax or expand references inside the file.
function environment(text) {
  try {
    return parseEnv(text)
  } catch {
    throw new Error('Check the local .env file.')
  }
}

function appendLines(text, lines) {
  if (!lines.length) return text
  const eol = text.includes('\r\n') ? '\r\n' : '\n'
  const result = text + (text && !text.endsWith('\n') ? eol : '') + lines.join(eol) + eol
  if (Buffer.byteLength(result) > envLimit)
    throw new Error('Leave room in .env and .gitignore for the Wi-Fi settings (64 KiB maximum).')
  return result
}

async function replaceLocal(root, name, text, mode) {
  const dir = await fs.mkdtemp(path.join(root, '.vuefi-'))
  try {
    const file = path.join(dir, name)
    await fs.writeFile(file, text, { flag: 'wx', mode })
    await fs.rename(file, path.join(root, name))
  } finally {
    await fs.rm(dir, { recursive: true, force: true })
  }
}

function checkWifi(n) {
  if (n.enabled === false || ['usb', 'ethernet'].includes(n.preferredInterface))
    throw new Error('Wi-Fi is disabled by this project. Enable networking and select auto or wifi.')
}

export async function setupWifi(root, { driver, host = '/' } = {}) {
  const { file, config = {} } = readConfig(root)
  const original = JSON.stringify(config)
  const current = config.network?.wifi
  if (current && typeof current === 'object' && !Array.isArray(current)) {
    if (!('ssid' in current)) current.ssid = '${WIFI_SSID}'
    if (current.security !== 'open' && !('password' in current)) current.password = '${WIFI_PASSWORD}'
  }
  // An explicit switch must also work if the profile was edited and is
  // no longer supported by the previously selected driver.
  if (driver !== undefined && config.network && typeof config.network === 'object')
    delete config.network.driver
  const network = validateNetwork(config)
  checkWifi(network)
  if (!network.wifi) {
    network.preferredInterface ??= 'auto'
    network.autoReconnect ??= false
    network.wifi = { ssid: '${WIFI_SSID}', password: '${WIFI_PASSWORD}', security: 'wpa2', hidden: false }
  }
  network.wifi.embedInIso = true
  // Only setup inspects the host. A saved selection survives subsequent
  // builds, including cross-compilation and machines without sysfs.
  driver ??= network.driver ?? 'auto'
  if (driver === 'auto') {
    driver = await detectWifiDriver(host)
    if (
      network.wifi.hidden ||
      network.wifi.security === 'wpa3' ||
      (driver === 'acer9560' && (network.autoConnect === false || network.dhcp === false || network.dns))
    )
      driver = 'firmware'
  }
  network.driver = driver
  if (driver === 'intel9560') network.preferredInterface = 'wifi'
  config.network = network
  validateNetwork(config)
  const changed = JSON.stringify(config) !== original
  const configMode = file ? (await fs.lstat(file)).mode & 0o777 : 0o644
  const json = JSON.stringify(config, null, 2) + '\n'
  if (Buffer.byteLength(json) > 32768) throw new Error('Keep vuefi.config.json under 32 KiB.')

  // Validate all three files before touching any. Keep existing comments, quoting and secrets byte for byte.
  const { text = '', mode } = await localText(root, '.env')
  const { text: ignore = '', mode: ignoreMode } = await localText(root, '.gitignore')
  const variables = [network.wifi.ssid, network.wifi.password]
    .map((v) => v?.match(reference)?.[1])
    .filter(Boolean)
  const values = environment(text)
  const keys = [...new Set(variables)]
  const missing = keys.filter((key) => !Object.hasOwn(values, key))
  const env = appendLines(
    text,
    missing.map((key) => key + "=''")
  )
  const completed = environment(env)
  if (missing.some((key) => !Object.hasOwn(completed, key)))
    throw new Error('Check unfinished quotes in .env before running vuefi wifi again.')
  const rules = ['.env', '.vuefi/', 'WIFI.CFG', 'dist/', '*.iso']
  // A later Git negation could have undone an earlier ignore rule.
  const lines = ignore.split(/\r?\n/)
  const protectedRules = new Set(
    lines.slice(lines.findLastIndex((line) => line.startsWith('!') && line !== '!.env.example') + 1)
  )
  const gitignore = appendLines(
    ignore,
    rules.filter((rule) => !protectedRules.has(rule))
  )
  if (ignore !== gitignore) await replaceLocal(root, '.gitignore', gitignore, ignoreMode ?? 0o644)
  if (env !== text || mode === undefined || (process.platform !== 'win32' && mode !== 0o600))
    await replaceLocal(root, '.env', env, 0o600)
  if (changed) await replaceLocal(root, 'vuefi.config.json', json, configMode)
  return { driver, pending: keys.filter((key) => !completed[key]) }
}

function resolve(value, env, allowShell) {
  const name = value?.match(reference)?.[1]
  if (!name) return value
  const result = Object.hasOwn(env, name) ? env[name] : allowShell ? process.env[name] : undefined
  if (!result)
    throw new Error(
      allowShell
        ? 'A Wi-Fi variable is missing. Check .env or your shell environment.'
        : 'Fill in the Wi-Fi variables in .env or use --public for an ISO without a profile.'
    )
  return result
}
async function profile(root, n, allowShell = false) {
  checkWifi(n)
  const { text = '' } = await localText(root, '.env')
  const env = environment(text)
  const ssid = resolve(n.wifi.ssid, env, allowShell)
  const mode = n.wifi.security ?? 'wpa2'
  const password = mode === 'open' ? '' : resolve(n.wifi.password, env, allowShell)
  if (!ssid || Buffer.byteLength(ssid) > 32 || /[\x00-\x1f\x7f]/.test(ssid) || !ssid.isWellFormed())
    throw new Error('Choose a Wi-Fi SSID of 1–32 UTF-8 bytes without control characters.')
  if (mode !== 'open' && (!password || !/^[\x20-\x7e]{8,63}$/.test(password)))
    throw new Error('Use an 8–63 character printable ASCII passphrase for the firmware supplicant.')
  return Buffer.from(
    [
      'VUEFI-WIFI-1',
      'security=' + mode,
      'hidden=' + Number(!!n.wifi.hidden),
      'ssid=' + ssid,
      'password=' + password,
      ''
    ].join('\n')
  )
}

// Only this explicit project setting may add credentials to an image. The
// standalone station checks the same radio limits as an ACPI application.
export async function isoProfile(root, { network, acer }) {
  const n = validateNetwork(readConfig(root).config)
  if (!n.wifi?.embedInIso) return
  if (!network && !acer)
    throw new Error(
      'A private Wi-Fi ISO needs a network application. Add fetch() or useNetwork(), or use --public.'
    )
  if (acer && (n.wifi.hidden || n.wifi.security === 'wpa3'))
    throw new Error('Use a visible WPA2 or open network for the Acer station.')
  return profile(root, n)
}

export async function prepareWifi(root) {
  const n = validateNetwork(readConfig(root).config)
  if (!n.wifi) throw new Error('Run vuefi wifi to set up a Wi-Fi profile first.')
  const data = await profile(root, n, true)
  const dir = path.join(root, '.vuefi')
  const target = path.join(dir, 'WIFI.CFG')
  try {
    await fs.mkdir(dir, { mode: 0o700 }).catch((error) => {
      if (error.code !== 'EEXIST') throw error
    })
    if (!(await fs.lstat(dir)).isDirectory())
      throw new Error('Use a local .vuefi directory without a symlink.')
    const temp = await fs.mkdtemp(path.join(dir, '.wifi-'))
    try {
      const file = path.join(temp, 'WIFI.CFG')
      await fs.writeFile(file, data, { mode: 0o600, flag: 'wx' })
      // Replace only our own local output. Never follow a link at the destination.
      const prev = await fs.lstat(target).catch((e) => {
        if (e.code !== 'ENOENT') throw e
      })
      if (
        prev &&
        (!prev.isFile() ||
          prev.size > 256 ||
          !(await fs.readFile(target, 'utf8')).startsWith('VUEFI-WIFI-1\n'))
      )
        throw new Error('Refusing to overwrite an unrelated file in .vuefi.')
      await fs.rename(file, target)
    } finally {
      await fs.rm(temp, { recursive: true, force: true })
    }
  } finally {
    data.fill(0)
  }
  return target
}
