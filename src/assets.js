// Pin compiler-only assets without granting network access to a build.
// The import is always an explicit CLI operation on one public URL.
// Keep the URL key and body digest in one name so a project can commit
// its exact dependencies and reproduce a build with no external service.
import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'

const digest = (data) => createHash('sha256').update(data).digest('hex')
const directory = 'vuefi-assets'
const types = new Set(['.svg', '.ttf', '.otf', '.woff'])
function describe(root, address) {
  function invalid() {
    throw new Error(
      'Use a public HTTPS URL ending in .svg, .ttf, .otf or .woff without credentials, query or fragment.'
    )
  }
  if (
    typeof address !== 'string' ||
    address.length > 2048 ||
    !/^https:\/\//i.test(address) ||
    /[^\x21-\x7e]|[?#\\]|%(?![\da-f]{2})|^https:\/\/[^/]*@/i.test(address)
  )
    invalid()
  let url
  try {
    url = new URL(address)
  } catch {
    invalid()
  }
  const ext = path.posix.extname(url.pathname).toLowerCase()
  if (!types.has(ext) || url.username || url.password || !url.hostname || url.port === '0') invalid()
  const limit = (ext === '.svg' ? 1 : 16) * 1024 ** 2
  return { dir: path.join(root, directory), prefix: digest(url.href) + '-', ext, limit, url }
}

function find({ dir, prefix, ext, limit }) {
  const parent = fs.lstatSync(dir, { throwIfNoEntry: false })
  if (!parent) return
  if (!parent.isDirectory()) throw new Error('Use a regular vuefi-assets folder without symlinks.')
  const names = fs.readdirSync(dir).filter((name) => name.startsWith(prefix) && name.endsWith(ext))
  if (!names.length) return
  if (names.length !== 1) throw new Error('Keep a single version of this URL in vuefi-assets.')
  const file = path.join(dir, names[0])
  const stat = fs.lstatSync(file)
  if (!stat.isFile() || !stat.size || stat.size > limit)
    throw new Error('Invalid local asset. Check its type and size.')
  const hash = digest(fs.readFileSync(file))
  if (names[0] !== prefix + hash + ext)
    throw new Error('Asset SHA-256 mismatch. Restore the original snapshot from source control.')
  return { file, hash, size: stat.size }
}

export function pinnedAsset(root, address) {
  const snapshot = find(describe(root, address))
  if (!snapshot)
    throw new Error(
      'Download this SVG or font explicitly with vuefi asset <url> and commit the vuefi-assets folder. Builds stay offline.'
    )
  return snapshot.file
}

function preflight(bytes, ext) {
  if (ext === '.svg') {
    const svg = bytes
      .toString('utf8')
      .trim()
      .replace(/^<\?xml[^?]*\?>/, '')
      .trim()
    if (
      !/^<svg[\s>]/i.test(svg) ||
      /<!DOCTYPE|<!ENTITY|<\s*(script|foreignObject|image)\b|\bon[\w-]+\s*=/i.test(svg)
    )
      throw new Error('Use a static, self-contained SVG without scripts, external images or custom entities.')
    return
  }
  const signature = bytes.toString('latin1', 0, 4)
  if (!(ext === '.woff' ? signature === 'wOFF' : ['OTTO', '\x00\x01\x00\x00', 'true'].includes(signature)))
    throw new Error('Expected a static WOFF, TrueType or OpenType font.')
}

async function download({ url, limit }) {
  if (process.env.NODE_TLS_REJECT_UNAUTHORIZED === '0')
    throw new Error('Enable TLS certificate validation before importing an asset.')
  const abort = new AbortController()
  const timer = setTimeout(() => abort.abort(), 20000)
  try {
    let result
    try {
      result = await fetch(url, {
        signal: abort.signal,
        redirect: 'error',
        credentials: 'omit',
        referrerPolicy: 'no-referrer'
      })
    } catch {
      throw new Error('HTTPS download failed. Check the certificate and use the final URL without redirects.')
    }
    if (!result.ok || result.status !== 200 || !result.body)
      throw new Error('Expected a complete HTTP 200 response.')
    function check(size) {
      if (size > limit) throw new Error('Asset is too large. Use an SVG up to 1 MiB or a font up to 16 MiB.')
    }
    check(Number(result.headers.get('Content-Length')))
    const chunks = []
    let total = 0
    for await (const data of result.body) {
      total += data.length
      check(total)
      chunks.push(data)
    }
    return Buffer.concat(chunks, total)
  } finally {
    clearTimeout(timer)
    abort.abort()
  }
}

export async function importAsset(root, address, expected) {
  const info = describe(root, address)
  if (expected !== undefined && !/^[a-f0-9]{64}$/i.test(expected))
    throw new Error('Use 64 hexadecimal digits for --sha256.')
  function verify(hash) {
    if (expected !== undefined && hash !== expected.toLowerCase())
      throw new Error('Asset SHA-256 differs from --sha256. Check the source and version.')
  }
  const existing = find(info)
  if (existing) {
    verify(existing.hash)
    return { ...existing, reused: true }
  }
  const data = await download(info)
  const hash = digest(data)
  verify(hash)
  preflight(data, info.ext)
  const { dir, prefix, ext } = info
  if (!fs.existsSync(dir)) fs.mkdirSync(dir)
  if (!fs.lstatSync(dir).isDirectory()) throw new Error('Use a regular vuefi-assets folder without symlinks.')
  const file = path.join(dir, prefix + hash + ext)
  fs.writeFileSync(file, data, { flag: 'wx' })
  return { file, hash, size: data.length, reused: false }
}
