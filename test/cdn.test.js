import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import https from 'node:https'
import { Readable } from 'node:stream'
import { promisify } from 'node:util'
import { execFile } from 'node:child_process'
import { compile, compileForBuild } from '../src/compiler/index.js'
import {
  cleanModules,
  publicIP,
  remoteURL,
  sha256,
  downloadModule,
  fillCache,
  maxBytes
} from '../src/compiler/modules/remote.js'
import { app } from './module-support.js'
import { root, scratch, preview } from './support.js'

const origin = 'https://modules.example.org/'
const cdn = 'https://cdn.example.org/v1/'
const url = origin + 'increment.js'
const content = 'export default n => n+1'

// Exercise the real cache, redirect policy, integrity check and build without
// a network service or a fixture certificate on CI.
function server(t, routes) {
  const requests = []
  t.mock.method(https, 'get', (address, options, resolve) => {
    requests.push(address)
    assert.equal(options.rejectUnauthorized, true)
    assert.ok(options.lookup)
    assert.ok(options.signal)
    const entry = routes.get(address)
    if (!entry) throw new Error('unexpected download ' + address)
    const body = typeof entry === 'string' ? entry : (entry.body ?? '')
    const stream = Readable.from([Buffer.from(body)])
    stream.statusCode = entry.status ?? 200
    stream.complete = entry.complete ?? true
    stream.headers = { 'content-type': 'application/javascript; charset=utf-8', ...entry.headers }
    resolve(stream)
    return stream
  })
  return requests
}

test('build resolves CDN imports relative to the final URL, locks transitive content, never downloads at runtime', async (t) => {
  const dir = await scratch(t, app("import inc from '" + url + "'", '<p>{{inc(41)}}</p>'))
  const routes = new Map([
    [url, { status: 302, headers: { location: cdn + 'entry.js' } }],
    [cdn + 'entry.js', "export {default} from './inc.js'"],
    [cdn + 'inc.js', content]
  ])
  const calls = server(t, routes)
  await assert.rejects(compileForBuild(dir, { offline: true }), /offline mode/)
  await assert.rejects(compileForBuild(dir, { frozen: true }), /frozen vuefi.lock.json/)
  assert.equal(calls.length, 0)
  const c = await compileForBuild(dir)
  assert.deepEqual(calls, [url, cdn + 'entry.js', cdn + 'inc.js'])
  assert.equal(c.network, false)
  assert.equal(c.web, false)
  assert.doesNotMatch(c.body, /cdn\.example|modules\.example/)
  const lock = path.join(dir, 'vuefi.lock.json')
  const locked = await fs.readFile(lock, 'utf8')
  const pins = JSON.parse(locked)
  assert.equal(pins.modules[url].resolved, cdn + 'entry.js')
  const hash = sha256(content)
  assert.equal(pins.modules[cdn + 'inc.js'].sha256, hash)
  assert.deepEqual(compile(dir).modules, c.modules)
  assert.equal((await compileForBuild(dir, { offline: true, frozen: true })).body, c.body)
  assert.ok((await preview(dir)).find('42'))
  const cli = (...args) =>
    promisify(execFile)(process.execPath, [path.join(root, 'bin', 'vuefi.js'), ...args], { cwd: dir })
  const report = await cli('deps', '--offline', '--frozen-lockfile')
  assert.match(report.stdout, /2 modules resolved/)
  assert.equal(calls.length, 3)
  const cache = path.join(dir, '.vuefi', 'cache', 'modules')
  const target = path.join(cache, hash + '.module')
  await fs.writeFile(target, 'changed')
  await assert.rejects(compileForBuild(dir), /Corrupt CDN module/)
  assert.equal(calls.length, 3)
  await fs.writeFile(path.join(cache, 'other.txt'), 'keep')
  const clear = await cli('cache', 'clean')
  assert.match(clear.stdout, /Cleared 2/)
  assert.equal(await fs.readFile(path.join(cache, 'other.txt'), 'utf8'), 'keep')
  assert.equal(await fs.readFile(lock, 'utf8'), locked)
  await assert.rejects(compileForBuild(dir, { offline: true }), /offline mode/)
  routes.set(cdn + 'inc.js', 'export default n => 0')
  await assert.rejects(compileForBuild(dir, { frozen: true }), /integrity mismatch/)
  assert.equal(await fs.readFile(lock, 'utf8'), locked)
  routes.set(cdn + 'inc.js', content)
  assert.equal((await compileForBuild(dir, { frozen: true })).body, c.body)
  assert.equal(await fs.readFile(lock, 'utf8'), locked)
  assert.equal(cleanModules(dir), 2)
})

test('CDN requests reject local addresses, unsafe redirects, broken streams and untrusted imports', async (t) => {
  for (const ip of [
    '0.0.0.0',
    '127.2.3.4',
    '192.168.10.10',
    '10.42.0.1',
    '172.16.0.1',
    '100.64.0.1',
    '169.254.169.254',
    '::',
    '::1',
    '::ffff:7f00:1',
    'fe80::1',
    'fc00::1',
    '2001:db8::1',
    'bad'
  ])
    assert.equal(publicIP(ip), false, ip)
  for (const ip of ['8.8.8.8', '2606:4700:4700::1111']) assert.equal(publicIP(ip), true)
  for (const input of [
    'http://example.org',
    'file:///usr',
    'https://user@a.example.org/',
    'https://intranet',
    'https://test.local/',
    'https://localhost./',
    'https://local.lan',
    'https://127.1/',
    'https://[::1]/',
    'https://[::ffff:127.0.0.1]/',
    'https://0x7f000001',
    'https://example.org:8080/a',
    'https://example.org/#hash'
  ])
    assert.throws(() => remoteURL(input), /public HTTPS/, input)
  const routes = new Map()
  const calls = server(t, routes)
  for (const [entry, error] of [
    [{ status: 302, headers: { location: 'https://127.0.0.1/' } }, /public HTTPS/],
    [{ status: 404 }, /HTTP 404/],
    [{ headers: { 'content-type': 'text/html' } }, /Expected JavaScript/],
    [{ complete: false, body: 'half' }, /Incomplete/],
    [{ body: 'a'.repeat(maxBytes + 1) }, /4 MiB/]
  ]) {
    routes.set(url, entry)
    await assert.rejects(downloadModule(url), error)
  }
  assert.equal(calls.length, 5)
  const dir = await scratch(t, app("import inc from '" + url + "'", '<p>{{inc(41)}}</p>'))
  routes.set(url, "export {default} from 'local-secret'")
  await assert.rejects(compileForBuild(dir), /cannot import local packages/)
  routes.set(url, { status: 302, headers: { location: url } })
  await assert.rejects(downloadModule(url), /Too many CDN redirects/)
})

test('symlinked module folders, lock files and malformed digests fail closed', async (t) => {
  const dir = await scratch(t, app("import inc from '" + url + "'", '<p>{{inc(41)}}</p>'))
  const other = await scratch(t)
  const lock = path.join(dir, 'vuefi.lock.json')
  await fs.writeFile(
    lock,
    JSON.stringify({ version: 1, modules: { [url]: { sha256: '../../example', resolved: url } } })
  )
  assert.throws(() => compile(dir), /Invalid vuefi.lock/)
  await fs.unlink(lock)
  await fs.symlink(path.join(other, 'unused'), lock)
  assert.throws(() => compile(dir), /Invalid file/)
  await fs.unlink(lock)
  await fs.symlink(other, path.join(dir, '.vuefi'), 'junction')
  assert.throws(() => cleanModules(dir), /without symbolic links/)
  assert.throws(() => compile(dir), /without symbolic links/)
})

test('a pinned redirect or ESM wrapper can select a versioned adapter, with no runtime JS', async (t) => {
  const address = 'https://unpkg.com/clsx'
  const target = 'https://unpkg.com/clsx@2.1.1/dist/clsx.mjs'
  const entry = 'https://esm.sh/three'
  const core = 'https://esm.sh/three@0.180.0/es2022/build/three.core.mjs'
  const module = 'https://esm.sh/three@0.180.0/es2022/three.mjs'
  const routes = new Map([
    [address, { status: 302, headers: { location: target } }],
    [target, 'export default function clsx() { throw new Error("never execute") }'],
    [
      entry,
      'import "/three@0.180.0/es2022/build/three.core.mjs";export * from "/three@0.180.0/es2022/three.mjs"'
    ],
    [core, 'export const REVISION="180"'],
    [module, 'export class Vector3 {}']
  ])
  const calls = server(t, routes)
  const dir = await scratch(
    t,
    app(
      `
    import cn from '${address}'
    import { Vector3 } from '${entry}'
    const v=new Vector3(3,4,0)
  `,
      '<p>{{cn("A","B")}} {{v.length()}}</p>'
    )
  )
  const c = await compileForBuild(dir)
  assert.ok(c.modules.some((x) => x.adapter === 'clsx' && x.version === '2.1.1'))
  assert.ok(c.modules.some((x) => x.adapter === 'three' && x.version === '0.180.0'))
  assert.doesNotMatch(c.body, /never execute/)
  assert.ok((await preview(dir)).find('A B 5'))
  assert.deepEqual(calls, [address, target, entry, core, module])
})

test('overlapping compilers keep all pins and never steal a stale cache lock', async (t) => {
  const dir = await scratch(t)
  const other = origin + 'other.mjs'
  server(
    t,
    new Map([
      [url, content],
      [other, 'export default true']
    ])
  )
  const folder = path.join(dir, '.vuefi', 'cache', 'modules')
  const guard = path.join(folder, 'write.lock')
  await fs.mkdir(folder, { recursive: true })
  await fs.writeFile(guard, 'in use')
  await assert.rejects(fillCache(dir, url), /Module cache busy/)
  assert.equal(await fs.readFile(guard, 'utf8'), 'in use')
  const waiters = Promise.all([fillCache(dir, url), fillCache(dir, other)])
  await fs.unlink(guard)
  await waiters
  const pins = JSON.parse(await fs.readFile(path.join(dir, 'vuefi.lock.json'), 'utf8')).modules
  assert.deepEqual(Object.keys(pins), [url, other])
  assert.equal(pins[url].sha256, sha256(content))
  assert.equal(pins[other].sha256, sha256('export default true'))
})
