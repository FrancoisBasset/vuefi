// HTTPS modules are compiler inputs. A locked build never consults a registry.
// Each request connects to a checked DNS answer and preserves TLS SNI.
import fs from 'node:fs'
import path from 'node:path'
import https from 'node:https'
import { lookup } from 'node:dns/promises'
import { BlockList, isIP } from 'node:net'
import { createHash, randomUUID } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'

export const maxBytes = 4 * 1024 * 1024
export const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex')
const digest = /^[a-f0-9]{64}$/
const filePattern = /^[a-f0-9]{64}\.module$/
const lockName = 'vuefi.lock.json'
const invalid = new BlockList()
for (const range of [
  '0.0.0.0/8',
  '10.0.0.0/8',
  '100.64.0.0/10',
  '127.0.0.0/8',
  '169.254.0.0/16',
  '172.16.0.0/12',
  '192.0.0.0/24',
  '192.0.2.0/24',
  '192.88.99.0/24',
  '192.168.0.0/16',
  '198.18.0.0/15',
  '198.51.100.0/24',
  '203.0.113.0/24',
  '224.0.0.0/3',
  '2001::/23',
  '2001:db8::/32',
  '2002::/16',
  '3fff::/20'
]) {
  const [addr, bits] = range.split('/')
  invalid.addSubnet(addr, Number(bits), isIP(addr) === 4 ? 'ipv4' : 'ipv6')
}
export function publicIP(address) {
  const family = isIP(address)
  if (family === 4) return !invalid.check(address, 'ipv4')
  return (
    family === 6 &&
    /^[23][\da-f]{3}:/i.test(address) &&
    !address.includes('%') &&
    !invalid.check(address, 'ipv6')
  )
}

export function remoteURL(input, base) {
  const error =
    'Use a public HTTPS module URL without credentials, private addresses, custom ports or fragments.'
  let url
  try {
    url = new URL(input, base)
  } catch {
    throw new Error(error)
  }
  const host = url.hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '')
  if (
    url.protocol !== 'https:' ||
    url.port ||
    url.username ||
    url.password ||
    url.hash ||
    url.href.length > 2048 ||
    /[\\\x00-\x20\x7f]/.test(input) ||
    /^(?:https:)?\/\/[^/]*@/i.test(input) ||
    /(?:^|\.)(?:localhost|local|internal|home|lan|arpa)$/.test(host) ||
    (isIP(host) ? !publicIP(host) : !host.includes('.'))
  )
    throw new Error(error)
  return url.href
}

function request(url, signal) {
  return new Promise((resolve, reject) => {
    const req = https.get(
      url,
      {
        agent: false,
        signal,
        rejectUnauthorized: true,
        headers: {
          Accept: 'application/javascript, text/javascript, application/json, */*;q=0.1',
          'Accept-Encoding': 'identity',
          'User-Agent': 'VueFI-Compiler'
        },
        lookup(hostname, options, done) {
          lookup(hostname, { all: true }).then((list) => {
            if (!list.length || list.some((a) => !publicIP(a.address)))
              return done(new Error('Refusing to fetch a private or reserved module address.'))
            list.sort((a, b) => a.family - b.family)
            if (options.all) done(null, list)
            else done(null, list[0].address, list[0].family)
          }, done)
        }
      },
      resolve
    )
    req.on('error', reject)
  })
}
export async function downloadModule(url) {
  if (process.env.NODE_TLS_REJECT_UNAUTHORIZED === '0')
    throw new Error('Enable TLS certificate validation to download modules.')
  const signal = AbortSignal.timeout(20000)
  let resolved = remoteURL(url)
  for (let i = 0; i <= 4; i++) {
    const response = await request(resolved, signal)
    const { statusCode: status, headers } = response
    if ([301, 302, 303, 307, 308].includes(status) && headers.location) {
      response.destroy()
      resolved = remoteURL(headers.location, resolved)
      continue
    }
    const mime = headers['content-type']?.split(';')[0].trim()
    if (
      status !== 200 ||
      Number(headers['content-length']) > maxBytes ||
      !/^(application|text)\/(?:x-)?(?:java|ecma|type)script$|^(application\/(json|octet-stream)|text\/plain)$/i.test(
        mime
      )
    ) {
      response.destroy()
      throw new Error('Expected JavaScript, TypeScript or JSON up to 4 MiB (HTTP ' + status + ').')
    }
    const chunks = []
    let size = 0
    for await (const chunk of response) {
      if ((size += chunk.length) > maxBytes) throw new Error('Module exceeds 4 MiB.')
      chunks.push(chunk)
    }
    if (!size || !response.complete) throw new Error('Incomplete module response.')
    return { resolved, bytes: Buffer.concat(chunks) }
  }
  throw new Error('Too many CDN redirects.')
}

function directory(root, create) {
  for (const entry of ['.vuefi', 'cache', 'modules']) {
    root = path.join(root, entry)
    let stat = fs.lstatSync(root, { throwIfNoEntry: false })
    if (!stat && create) {
      try {
        fs.mkdirSync(root, { mode: 0o700 })
      } catch (e) {
        if (e.code !== 'EEXIST') throw e
      }
      stat = fs.lstatSync(root)
    }
    if (!stat) return
    if (!stat.isDirectory()) throw new Error('Use regular cache directories without symbolic links.')
  }
  return root
}
export function cleanModules(root) {
  const dir = directory(fs.realpathSync(root), false)
  let removed = 0
  if (dir)
    for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
      if (item.isFile() && filePattern.test(item.name)) {
        fs.unlinkSync(path.join(dir, item.name))
        removed++
      }
    }
  return removed
}
function read(file) {
  const stat = fs.lstatSync(file, { throwIfNoEntry: false })
  if (!stat) return
  if (!stat.isFile() || stat.size > maxBytes)
    throw new Error('Invalid file in module cache or ' + lockName + '.')
  return fs.readFileSync(file)
}
function atomic(file, data) {
  const tmp = file + '.' + randomUUID() + '.tmp'
  fs.writeFileSync(tmp, data, { flag: 'wx', mode: 0o600 })
  try {
    fs.renameSync(tmp, file)
  } finally {
    if (fs.existsSync(tmp)) fs.unlinkSync(tmp)
  }
}
function locks(root) {
  const raw = read(path.join(root, lockName))
  if (!raw) return new Map()
  try {
    const { version, modules } = JSON.parse(raw)
    if (version !== 1 || !modules || typeof modules !== 'object' || Array.isArray(modules)) throw new Error()
    const result = new Map(Object.entries(modules))
    for (const [url, pin] of result)
      if (
        remoteURL(url) !== url ||
        !digest.test(pin.sha256) ||
        typeof pin.sha256 !== 'string' ||
        remoteURL(pin.resolved) !== pin.resolved
      )
        throw new Error()
    return result
  } catch {
    throw new Error('Invalid ' + lockName + '. Restore a valid lock file.')
  }
}
export class FetchModule extends Error {
  constructor(url) {
    super('Missing CDN module. Run vuefi deps while online to populate the cache.')
    this.url = url
  }
}

export function cachedModule(root, url) {
  const pin = locks(root).get(url)
  const dir = directory(root, false)
  const bytes = pin && dir && read(path.join(dir, pin.sha256 + '.module'))
  if (!bytes) throw new FetchModule(url)
  if (sha256(bytes) !== pin.sha256)
    throw new Error('Corrupt CDN module. Run vuefi cache clean and download it again.')
  return { ...pin, bytes }
}

// A dev server and a one-off build can finish downloads at the same time.
// Never remove a lock we didn't create, even if it looks stale.
async function acquire(guard) {
  for (let attempt = 0; ; attempt++) {
    try {
      return fs.openSync(guard, 'wx', 0o600)
    } catch (e) {
      if (e.code !== 'EEXIST') throw e
      if (attempt === 20)
        throw new Error(
          'Module cache busy. Retry when other builds finish. If no compiler is running, check .vuefi/cache/modules/write.lock.'
        )
      await delay(25)
    }
  }
}

// Re-read the lock after I/O. Concurrent compilers must agree on every pin.
export async function fillCache(root, url, { offline, frozen, onStage = () => {} } = {}) {
  if (offline) throw new Error('Module missing in offline mode. Run vuefi deps while online first.')
  const known = locks(root).get(url)
  if (!known && frozen) throw new Error('URL missing from the frozen ' + lockName + '. Run vuefi deps first.')
  onStage('Fetching module from ' + new URL(url).hostname)
  const { resolved, bytes } = await downloadModule(url)
  const hash = sha256(bytes)
  const folder = directory(root, true)
  const target = path.join(root, lockName)
  const guard = path.join(folder, 'write.lock')
  const fd = await acquire(guard)
  try {
    const entries = locks(root)
    const pin = entries.get(url)
    if (pin && (pin.sha256 !== hash || pin.resolved !== resolved))
      throw new Error('CDN integrity mismatch. Restore the locked version or select a new versioned URL.')
    if (!pin && (known || frozen)) throw new Error('Module lock changed. Retry the build.')
    atomic(path.join(folder, hash + '.module'), bytes)
    if (!pin) {
      entries.set(url, { sha256: hash, resolved })
      const data =
        JSON.stringify(
          { version: 1, modules: Object.fromEntries([...entries].sort(([a], [b]) => (a < b ? -1 : 1))) },
          null,
          2
        ) + '\n'
      if (Buffer.byteLength(data) > maxBytes) throw new Error('Module lock exceeds 4 MiB.')
      atomic(target, data)
    }
    return bytes.length
  } finally {
    fs.closeSync(fd)
    fs.unlinkSync(guard)
  }
}
