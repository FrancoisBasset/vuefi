import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { makeTypeface } from './typeface.js'
import { preview, scratch } from './support.js'
import { importAsset } from '../src/assets.js'
import { compile } from '../src/compiler/index.js'
import { build } from '../src/build.js'

const vector = 'https://static.example.test/ring.svg'
const font = 'https://static.example.test/board.otf'
const logo = '<svg viewBox="0 0 64 64"><circle cx="32" cy="32" r="20" fill="#ca344f"/></svg>'
const digest = (value) => createHash('sha256').update(value).digest('hex')

test('a pinned SVG and font build offline in a nested component with no network code', async (t) => {
  const dir = await scratch(
    t,
    '<script setup>import Poster from "./cards/Poster.vue"</script><template><Poster/></template>'
  )
  await fs.mkdir(path.join(dir, 'cards'))
  await fs.writeFile(
    path.join(dir, 'cards/Poster.vue'),
    '<template><main><img src="' +
      vector +
      '" width="64" height="64" alt="Ring"/><div><p id="mark">A&#57364;</p></div></main></template><style>@font-face{font-family:Board;src:url("' +
      font +
      '")} div{display:flex;flex-direction:row;align-items:center} #mark{font-family:Board;color:#95f5bb;font-size:40px}</style>'
  )
  const requests = []
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    requests.push(url.href)
    assert.equal(options.credentials, 'omit')
    assert.equal(options.redirect, 'error')
    return new Response(url.href === vector ? logo : makeTypeface())
  })
  assert.throws(() => compile(dir), /vuefi asset/)
  assert.equal(requests.length, 0)
  const svg = await importAsset(dir, vector, digest(logo).toUpperCase())
  const otf = await importAsset(dir, font)
  assert.equal(svg.reused, false)
  assert.equal(svg.size, Buffer.byteLength(logo))
  assert.equal((await importAsset(dir, vector, digest(logo))).reused, true)
  const program = compile(dir)
  assert.equal(program.network, false)
  assert.equal(program.web, false)
  assert.ok(program.files.includes(svg.file) && program.files.includes(otf.file))
  const ui = await preview(dir, 640, 480)
  assert.equal(ui.id('mark').w, 64)
  assert.ok(ui.rgb.includes(0xca344f))
  assert.ok(ui.rgb.includes(0x95f5bb))
  const { data } = await build(dir)
  assert.ok(!data.includes(Buffer.from(vector, 'utf16le')))
  assert.ok(!data.includes(Buffer.from(font, 'utf16le')))
  assert.deepEqual(requests, [vector, font])
  await fs.appendFile(svg.file, ' ')
  assert.throws(() => compile(dir), /SHA-256 mismatch/)
  await assert.rejects(importAsset(dir, vector), /SHA-256 mismatch/)
  assert.equal(requests.length, 2)
})

test('asset import excludes secrets, symlinks, redirects, oversized content and changed versions', async (t) => {
  const dir = await scratch(t)
  let calls = 0
  let response
  t.mock.method(globalThis, 'fetch', async () => {
    calls++
    return response
  })
  for (const url of [
    'http://host/ring.svg',
    'https://user:SECRET@host/ring.svg',
    vector + '?foo=SECRET',
    vector + '#SECRET',
    'file:///ring.svg',
    'https://host/cert.pem',
    'https://host/source.vue',
    'https://host/%ff%z.svg'
  ])
    await assert.rejects(
      importAsset(dir, url),
      (e) => e.message.includes('HTTPS') && !e.message.includes('SECRET')
    )
  await assert.rejects(importAsset(dir, vector, 'invalid'), /64 hexadecimal/)
  assert.equal(calls, 0)
  for (const [invalid, pattern] of [
    [new Response(null, { status: 301 }), /HTTP 200/],
    [new Response(null, { status: 404 }), /HTTP 200/],
    [new Response(logo, { headers: { 'Content-Length': String(1024 ** 2 + 1) } }), /too large/],
    [new Response(new Uint8Array(1024 ** 2 + 1)), /too large/],
    [new Response('<svg><script>alert()</script></svg>'), /self-contained/],
    [new Response('<html/>'), /self-contained/],
    [new Response('<svg onload="a"></svg>'), /self-contained/],
    [new Response('<!DOCTYPE x><svg></svg>'), /self-contained/]
  ]) {
    response = invalid
    await assert.rejects(importAsset(dir, vector), pattern)
  }
  response = new Response('not a font')
  await assert.rejects(importAsset(dir, font), /TrueType/)
  response = new Response(logo)
  await assert.rejects(importAsset(dir, vector, '0'.repeat(64)), /differs/)
  assert.deepEqual(await fs.readdir(dir), [])
  const dest = path.join(dir, 'vuefi-assets')
  const outside = await scratch(t)
  await fs.symlink(outside, dest, 'dir')
  const before = calls
  await assert.rejects(importAsset(dir, vector), /symlinks/)
  assert.equal(calls, before)
  assert.deepEqual(await fs.readdir(outside), [])
})
