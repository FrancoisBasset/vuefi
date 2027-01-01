import { readAuthorities } from './trust.js'
import fs from 'node:fs'
import path from 'node:path'
import { isIP } from 'node:net'
import { bool, num, str, expr, expect } from './expressions.js'

// Indices are the numeric NET_SPINNER modes used by the native runtime.
const spinnerModes = ['off', 'visible', 'blocking']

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
  record(config, ['network', 'networkSpinner', 'tailwind'], 'the project')
  if ('tailwind' in config && typeof config.tailwind !== 'boolean')
    configError('Set tailwind to true or false. It is enabled by default.')
  if ('networkSpinner' in config && !spinnerModes.includes(config.networkSpinner))
    configError('Choose "off", "visible" or "blocking" for networkSpinner.')
  return { file, config }
}

export function validateNetwork(config) {
  const n = config?.network === undefined ? {} : config.network
  if (n && Object.hasOwn(n, 'networkSpinner'))
    configError('Place networkSpinner at the root of the project, alongside network.')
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
      'wifi',
      'ca',
      'driver',
      'preferredInterface'
    ],
    'network'
  )
  for (const name of ['enabled', 'autoConnect', 'autoReconnect', 'dhcp'])
    if (name in n && typeof n[name] !== 'boolean') configError('network.' + name + ' must be true or false.')
  if ('timeout' in n && (!Number.isInteger(n.timeout) || n.timeout < 1000 || n.timeout > 300000))
    configError('Choose a network.timeout from 1000 to 300000 ms.')
  if ('preferredInterface' in n && !['auto', 'ethernet', 'wifi', 'usb'].includes(n.preferredInterface))
    configError('Choose auto, wifi, usb or ethernet for preferredInterface.')
  if ('driver' in n && !['firmware', 'intel9560', 'acer9560'].includes(n.driver))
    configError('Choose firmware, intel9560 or acer9560 for network.driver.')
  if (n.driver === 'intel9560' && (n.enabled === false || n.preferredInterface !== 'wifi'))
    configError('The intel9560 driver needs networking enabled and preferredInterface set to "wifi".')
  if (
    n.driver === 'acer9560' &&
    (n.enabled === false ||
      n.autoConnect === false ||
      ['usb', 'ethernet'].includes(n.preferredInterface) ||
      n.dhcp === false ||
      n.dns)
  )
    configError(
      'acer9560 needs automatic Wi-Fi, DHCP and DNS. Use vuefi wifi --network firmware for a firmware application.'
    )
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
  if ('wifi' in n) {
    const w = n.wifi
    record(w, ['ssid', 'password', 'security', 'hidden', 'embedInIso'], 'network.wifi')
    if ('embedInIso' in w && typeof w.embedInIso !== 'boolean')
      configError('wifi.embedInIso must be true or false.')
    if ('hidden' in w && typeof w.hidden !== 'boolean') configError('wifi.hidden must be true or false.')
    if ('security' in w && !['open', 'wpa2', 'wpa3'].includes(w.security))
      configError('Choose open, wpa2 or wpa3 for wifi.security.')
    if (['intel9560', 'acer9560'].includes(n.driver) && (w.hidden || w.security === 'wpa3'))
      configError('The ' + n.driver + ' driver needs a visible open or WPA2-Personal network with AES-CCMP.')
    const variable = /^\$\{[A-Z_][A-Z_0-9]*\}$/
    if (
      typeof w.ssid !== 'string' ||
      !w.ssid ||
      (!variable.test(w.ssid) && (Buffer.byteLength(w.ssid) > 32 || /[\x00-\x1f\x7f]/.test(w.ssid)))
    )
      configError('Use a Wi-Fi SSID of up to 32 UTF-8 bytes or a variable reference.')
    if (w.security === 'open') {
      if ('password' in w) configError('Remove wifi.password for an open network.')
    } else if (typeof w.password !== 'string' || !variable.test(w.password))
      configError(
        'Reference a password variable with "${WIFI_PASSWORD}" and place the value in .env. Never put a passphrase in shared configuration.'
      )
  }
  return n
}
// Only an explicit driver in the project or a build flag chooses this target.
// A filesystem, firmware device or second supplicant cannot outlive the
// handoff. Fail at check time rather than producing a partially working app.
function checkSession(build, n) {
  if (!build.features.has('NETWORK'))
    configError('The Acer application target needs fetch(), a remote image or useNetwork().')
  if (
    n.driver === 'intel9560' ||
    n.enabled === false ||
    n.autoConnect === false ||
    ['usb', 'ethernet'].includes(n.preferredInterface)
  )
    configError('For --network acer9560 use auto or wifi, automatic connection and no other driver.')
  if (n.dhcp === false || n.dns || n.wifi?.hidden || n.wifi?.security === 'wpa3')
    configError('The Acer station needs automatic IP and DNS and a visible WPA2 or open network.')
  const features = {
    WIFI: 'Use vuefi wifi to configure production Wi-Fi, or F2, F3 or F5 in the standalone station.',
    DEVICES: 'Firmware device inventory requires boot services.',
    AUDIO: 'Audio devices require boot services.',
    MEDIA: 'Media players require boot services.',
    DOWNLOAD: 'File downloads require a writable firmware volume.',
    STORAGE: 'File access and launching another EFI require boot services.',
    MEMORY: 'The firmware memory map is unavailable after handoff.',
    REPORT: 'Hardware reports require boot services.',
    STREAM: 'External streams require boot services.'
  }
  for (const [feature, reason] of Object.entries(features))
    if (build.features.has(feature)) configError('Unsupported in the Acer ACPI application. ' + reason)
}
export function networkConfig(build, { config, file }) {
  if (file) build.dependencies.add(file)
  let n = validateNetwork(config)
  if (build.acerApp) checkSession(build, n)
  else if (n.driver === 'acer9560') {
    // Browser preview and QEMU use their own transport, without trying
    // to drive a physical radio or open the private boot profile.
    n = { ...n, preferredInterface: 'auto', wifi: undefined }
  }
  if ('ca' in n) {
    const bundle = readAuthorities(build.root, n.ca)
    build.dependencies.add(bundle.path)
    build.anchors = bundle.certs
  }
  if (!build.features.has('NETWORK')) return []
  build.intel9560 = n.driver === 'intel9560'
  build.usbNetwork = n.preferredInterface === 'usb'
  // Only booleans, integers and validated address literals reach native code.
  const flags = {
    ENABLED: n.enabled !== false,
    SPINNER: spinnerModes.indexOf(config?.networkSpinner ?? 'off'),
    AUTO: n.autoConnect !== false,
    RETRY: n.autoReconnect !== false,
    TIMEOUT: n.timeout ?? 30000,
    DHCP: n.dhcp !== false,
    ACER_APP: build.acerApp,
    WIFI: !build.acerApp && (build.features.has('WIFI') || !!n.wifi || n.preferredInterface === 'wifi'),
    PREFER_WIFI: n.preferredInterface === 'wifi',
    ETHERNET_ONLY: n.preferredInterface === 'ethernet' || build.usbNetwork,
    USB: build.usbNetwork,
    INTEL9560: build.intel9560,
    PROFILE: !!n.wifi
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
  if (key === 'needsAction') return bool('net.needs_action')
  if (['connected', 'connecting', 'available', 'enabled'].includes(key)) return bool('net.' + key)
  if (
    [
      'ssid',
      'wifiError',
      'wifiDriver',
      'security',
      'wifiAvailable',
      'scanning',
      'networks',
      'signal'
    ].includes(key)
  ) {
    ctx.build.features.add('WIFI')
    if (key === 'networks')
      return { type: 'array', item: 'accessPoint', code: 'wifi_list', length: 'wifi_count', firmware: true }
    if (key === 'signal') return num('wifi_signal')
    if (key === 'wifiAvailable') return bool('wifi_available')
    if (key === 'scanning') return bool('wifi_scanning')
    if (key === 'wifiDriver') return str('wifi_driver')
    return str('wifi_' + (key === 'wifiError' ? 'error' : key))
  }
  if (
    [
      'requests',
      'pendingRequests',
      'failedRequests',
      'lastStatus',
      'lastDurationMs',
      'receivedKiB',
      'receivedBytes',
      'uptime'
    ].includes(key)
  ) {
    ctx.build.features.add('NET_STATS')
    return num('net_stats.' + key)
  }
  if (key === 'attempts') return num('net.attempts')
  ctx.source.fail(
    n,
    'Unknown network field. Read status, interface, connected, connecting, available, enabled, needsAction, ip, ipv6, netmask, gateway, dns, attempts, error or a network counter documented in docs/network.md.'
  )
}
export function networkAction(ctx, n, key) {
  if (ctx.build.acerApp && (key === 'disconnect' || key === 'reconnect'))
    ctx.source.fail(
      n,
      'The Acer ACPI application uses a boot profile. Use vuefi build --dev for the F4 network picker.'
    )
  if (key === 'scan' && !n.arguments.length) {
    ctx.build.features.add('WIFI')
    return 'network_scan();'
  }
  if (key === 'connect' && n.arguments.length === 2) {
    ctx.build.features.add('WIFI')
    const [index, secret] = n.arguments
    const ref = expr(ctx, secret)
    if (ref.type !== 'string' || !ref.mutable || !ref.storage || ref.storage !== ref.code)
      throw new Error('Pass a password field backed by a string ref to network.connect(index, password).')
    return `network_join(${expect(ctx, index, expr(ctx, index), 'number')},${ref.code});`
  }
  if (!n.arguments.length && ['connect', 'disconnect', 'reconnect', 'refresh'].includes(key))
    return 'network_' + key + '();'
  ctx.source.fail(n, 'Use network.connect(), reconnect(), disconnect() or refresh().')
}
