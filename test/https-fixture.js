// Temporary test authorities are scoped to one test project. The only
// server binding is a random port on the host loopback interface.
import fs from 'node:fs/promises'
import path from 'node:path'
import https from 'node:https'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { makeLargeFilm } from './large-film.js'
import { scratch } from './support.js'
import { listen } from './net-fixture.js'

export async function issue(t, { host = false, ipv6 = false } = {}) {
  const dir = await scratch(t)
  const run = (...args) => promisify(execFile)('openssl', args, { cwd: dir })
  const read = (name) => fs.readFile(path.join(dir, name))
  for (const name of ['test', 'other']) {
    await run(
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-sha256',
      '-nodes',
      '-days',
      '4',
      '-subj',
      '/CN=VueFI ' + name,
      '-addext',
      'basicConstraints=critical,CA:TRUE',
      '-addext',
      'keyUsage=critical,keyCertSign,cRLSign',
      '-keyout',
      name + '.key',
      '-out',
      name + '.pem'
    )
  }
  async function leaf(name, ip, authority, days, ec) {
    const type = ec ? ['ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1'] : ['rsa:2048']
    await run(
      'req',
      '-new',
      '-newkey',
      ...type,
      '-nodes',
      '-subj',
      '/CN=VueFI test endpoint',
      '-keyout',
      name + '.key',
      '-out',
      name + '.csr'
    )
    await fs.writeFile(
      path.join(dir, name + '.cnf'),
      'basicConstraints=critical,CA:FALSE\nkeyUsage=digitalSignature\nextendedKeyUsage=serverAuth\nsubjectAltName=IP:' +
        ip +
        '\n'
    )
    await run(
      'x509',
      '-req',
      '-in',
      name + '.csr',
      '-CA',
      authority + '.pem',
      '-CAkey',
      authority + '.key',
      '-CAcreateserial',
      '-days',
      String(days),
      '-sha256',
      '-out',
      name + '.pem',
      '-extfile',
      name + '.cnf'
    )
    return { key: await read(name + '.key'), cert: await read(name + '.pem') }
  }
  if (host) return { ca: path.join(dir, 'test.pem'), host: await leaf('host', '127.0.0.1', 'test', 2, true) }
  if (ipv6) {
    return { ca: await read('test.pem'), main: await leaf('ipv6', 'fec0::2', 'test', 2, true) }
  }
  const main = await leaf('actual', '10.0.2.2', 'test', 2, true)
  const rsa = await leaf('rsa', '10.0.2.2', 'test', 2, false)
  const wrong = await leaf('wrong', '10.0.2.9', 'test', 2, true)
  const unknown = await leaf('unknown', '10.0.2.2', 'other', 2, true)
  const expired = await leaf('expired', '10.0.2.2', 'test', 1, true)
  return { ca: await read('test.pem'), main, rsa, wrong, unknown, expired }
}

// Valid AAC and AVC packets are after a sparse free box. The two
// hypervisors must present identical byte ranges to the HTTPS server.
export async function wideMovie(t, certs) {
  const size = 2 ** 32 + 425000
  const source = await fs.open(await makeLargeFilm(await scratch(t), size), 'r')
  t.after(() => source.close())
  const log = []
  const base = await listen(
    t,
    https.createServer(certs.main, async (req, res) => {
      const range = /^bytes=(\d+)-(\d+)$/.exec(req.headers.range)
      if (!range || req.method !== 'GET' || req.url !== '/wide.mp4') return res.writeHead(400).end()
      const start = Number(range[1]),
        end = Math.min(size - 1, Number(range[2]))
      if (start > end || end - start >= 4 * 1024 ** 2) return res.writeHead(416).end()
      log.push([start, end, req.headers['if-range'], req.socket.getProtocol()])
      const data = Buffer.alloc(end - start + 1)
      const { bytesRead } = await source.read(data, 0, data.length, start)
      if (bytesRead !== data.length) return res.writeHead(500).end()
      res.writeHead(206, {
        'Content-Type': 'video/mp4',
        'Content-Range': `bytes ${start}-${end}/${size}`,
        'Content-Length': data.length,
        ETag: '"original"'
      })
      res.end(data)
    })
  )

  return { url: base.replace('http:', 'https:') + '/wide.mp4', log }
}
