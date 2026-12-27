import fs from 'node:fs'
import path from 'node:path'
import { isIP } from 'node:net'
import { bool, num, str } from './expressions.js'

function configError(note) {
  // Never include file content in an error. It may contain a private SSID or key.
  throw new Error('vuefi.config.json · ' + note)
}
function record(value, fields, label) {
  if (!value || Array.isArray(value) || typeof value !== 'object')
    configError('Expected an object for ' + label + '.')
  if (Object.keys(value).some((k) => !fields.includes(k)))
    configError('Unknown option in ' + label + '. Choose from ' + fields.join(', ') + '.')
}
export function readConfig(root) {
  const file = path.join(root, 'vuefi.config.json')
  let stat
  try {
    stat = fs.lstatSync(file)
  } catch (error) {
    if (error.code === 'ENOENT') return {}
    throw error
  }
  if (!stat.isFile() || stat.size > 32768) configError('Use a regular JSON file up to 32 KiB.')
  let config
  try {
    config = JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    configError('Check the JSON syntax.')
  }
  record(config, ['network'], 'the project')
  return { file, config }
}

export function networkConfig(build) {
  const { config, file } = readConfig(build.root)
  if (file) build.dependencies.add(file)
  const n = config?.network === undefined ? {} : config.network
  record(
    n,
    [
      'enabled',
      'autoConnect',
      'autoReconnect',
      'timeout',
      'dhcp',
      'ip',
      'netmask',
      'gateway',
      'dns',
      'preferredInterface'
    ],
    'network'
  )
  for (const name of ['enabled', 'autoConnect', 'autoReconnect', 'dhcp'])
    if (name in n && typeof n[name] !== 'boolean') configError('network.' + name + ' must be true or false.')
  if ('timeout' in n && (!Number.isInteger(n.timeout) || n.timeout < 1000 || n.timeout > 300000))
    configError('Choose a network.timeout from 1000 to 300000 ms.')
  if ('preferredInterface' in n && !['auto', 'ethernet'].includes(n.preferredInterface))
    configError('Choose auto or ethernet for preferredInterface.')
  for (const name of ['ip', 'netmask', 'gateway']) {
    if (n.dhcp === false) {
      if (isIP(n[name]) !== 4) configError('With dhcp disabled, set network.' + name + ' to an IPv4 address.')
    } else if (name in n) configError('Set dhcp to false to supply a static address.')
  }
  if (n.dhcp === false) {
    const mask = n.netmask
      .split('.')
      .map((s) => Number(s).toString(2).padStart(8, '0'))
      .join('')
    if (!/^1+0*$/.test(mask) || n.ip === '0.0.0.0')
      configError('Use a valid static address and contiguous netmask.')
  }
  if ('dns' in n && (!isIP(n.dns) || n.dns.includes('%')))
    configError('Use an IPv4 or IPv6 address for network.dns.')
  if (!build.features.has('NETWORK')) return []
  // Only booleans, integers and validated address literals reach native code.
  const flags = {
    ENABLED: n.enabled !== false,
    AUTO: n.autoConnect !== false,
    RETRY: n.autoReconnect !== false,
    TIMEOUT: n.timeout ?? 30000,
    DHCP: n.dhcp !== false
  }
  const out = Object.entries(flags).map(([key, v]) => '#define NET_' + key + ' ' + Number(v))
  for (const key of ['ip', 'netmask', 'gateway', 'dns'])
    out.push('#define NET_' + key.toUpperCase() + ' ' + JSON.stringify(n[key] ?? ''))
  return out
}

export function networkObject(ctx) {
  ctx.build.features.add('NETWORK')
  return { type: 'network', firmware: true }
}
export function networkField(ctx, n, key) {
  if (['status', 'interface', 'ip', 'ipv6', 'netmask', 'gateway', 'dns', 'error'].includes(key))
    return str('net.' + (key === 'interface' ? 'interface_name' : key))
  if (['connected', 'connecting', 'available', 'enabled'].includes(key)) return bool('net.' + key)
  if (key === 'attempts') return num('net.attempts')
  ctx.source.fail(
    n,
    'Unknown network field. Read status, interface, connected, connecting, available, enabled, ip, ipv6, netmask, gateway, dns, attempts or error.'
  )
}
export function networkAction(ctx, n, key) {
  if (!n.arguments.length && ['connect', 'disconnect', 'reconnect', 'refresh'].includes(key))
    return 'network_' + key + '();'
  ctx.source.fail(n, 'Use network.connect(), reconnect(), disconnect() or refresh().')
}
