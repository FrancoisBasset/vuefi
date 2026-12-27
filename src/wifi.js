import fs from 'node:fs/promises'
import path from 'node:path'
import { parseEnv } from 'node:util'
import { readConfig, validateNetwork } from './compiler/network.js'

// This is the only CLI operation allowed to materialize credentials.
// Never evaluate substitutions or execute a project's configuration.
async function readEnvironment(dir) {
  const name = path.join(dir, '.env')
  let stat
  try {
    stat = await fs.lstat(name)
  } catch (error) {
    if (error.code === 'ENOENT') return {}
    throw error
  }
  if (!stat.isFile() || stat.size > 65536) throw new Error('Use a regular .env file up to 64 KiB.')
  try {
    return parseEnv(await fs.readFile(name, 'utf8'))
  } catch {
    throw new Error('Check the local .env file.')
  }
}
function resolve(value, env) {
  const name = value?.match(/^\$\{([A-Z_][A-Z_0-9]*)\}$/)?.[1]
  if (!name) return value
  const result = Object.hasOwn(env, name) ? env[name] : process.env[name]
  if (result === undefined)
    throw new Error('A Wi-Fi variable is missing. Check .env or your shell environment.')
  return result
}
export async function prepareWifi(root) {
  const n = validateNetwork(readConfig(root).config)
  if (!n.wifi) throw new Error('Add network.wifi to vuefi.config.json. See docs/wifi.md.')
  if (n.enabled === false || ['usb', 'ethernet'].includes(n.preferredInterface))
    throw new Error('Wi-Fi is disabled by this project.')
  const env = await readEnvironment(root)
  const ssid = resolve(n.wifi.ssid, env)
  const mode = n.wifi.security ?? 'wpa2'
  const password = mode === 'open' ? '' : resolve(n.wifi.password, env)
  if (!ssid || Buffer.byteLength(ssid) > 32 || /[\x00-\x1f\x7f]/.test(ssid) || !ssid.isWellFormed())
    throw new Error('Choose a Wi-Fi SSID of 1–32 UTF-8 bytes without control characters.')
  if (mode !== 'open' && (!password || !/^[\x20-\x7e]{8,63}$/.test(password)))
    throw new Error('Use an 8–63 character printable ASCII passphrase for the firmware supplicant.')
  const data = Buffer.from(
    [
      'VUEFI-WIFI-1',
      'security=' + mode,
      'hidden=' + Number(!!n.wifi.hidden),
      'ssid=' + ssid,
      'password=' + password,
      ''
    ].join('\n')
  )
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
