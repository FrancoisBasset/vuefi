import fs from 'node:fs'
import path from 'node:path'
import { X509Certificate } from 'node:crypto'
import { rootCertificates } from 'node:tls'

// Public anchors only. Supplying a private CA replaces the default trust
// store for this application. Never look at the user's OS keys or .env.
export function readAuthorities(root, file) {
  const fail = () => {
    throw new Error(
      'vuefi.config.json · network.ca must name a local PEM file of public CA certificates only. Never include a private key.'
    )
  }
  if (
    typeof file !== 'string' ||
    !/^([.][/])?[A-Za-z0-9_/-]+\.(pem|crt)$/i.test(file) ||
    path.isAbsolute(file)
  )
    fail()
  let dir = root
  for (const segment of file.split('/')) {
    if (segment === '.') continue
    dir = path.join(dir, segment)
    if (fs.lstatSync(dir, { throwIfNoEntry: false })?.isSymbolicLink() !== false) fail()
  }
  const stat = fs.statSync(dir)
  if (!stat.isFile() || stat.size > 256 * 1024) fail()
  const pem = fs.readFileSync(dir, 'utf8')
  const cert = /-----BEGIN CERTIFICATE-----[\r\n]+[0-9A-Za-z+/=\r\n]+-----END CERTIFICATE-----/g
  const list = pem.match(cert)
  if (!list || list.length > 128 || pem.replace(cert, '').trim()) fail()
  try {
    return {
      path: dir,
      certs: list.map((chunk) => {
        const c = new X509Certificate(chunk)
        if (!c.ca || c.raw.length > 16384) fail()
        return c.raw
      })
    }
  } catch {
    fail()
  }
}
let bundled
export function trustedRoots(custom) {
  return custom ?? (bundled ??= rootCertificates.map((cert) => new X509Certificate(cert).raw))
}
