import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { once } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'
import { PreviewCache } from './cache.js'
import { build } from '../build.js'

const pages = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/client.js', ['client.js', 'text/javascript; charset=utf-8']],
  ['/network.js', ['network.js', 'text/javascript; charset=utf-8']],
  ['/frames.js', ['frames.js', 'text/javascript; charset=utf-8']],
  ['/state.js', ['state.js', 'text/javascript; charset=utf-8']],
  ['/routes.js', ['routes.js', 'text/javascript; charset=utf-8']],
  ['/style.css', ['style.css', 'text/css; charset=utf-8']]
])

// Poll the small source tree instead of a recursive fs.watch on node_modules.
// Includes newly added components and handles atomic saves and deleted files.
function fingerprint(root) {
  const result = []
  function scan(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name.startsWith('.') || ['node_modules', 'dist'].includes(entry.name)) continue
      const file = path.join(dir, entry.name)
      if (entry.isDirectory()) scan(file)
      else if (
        entry.isFile() &&
        /(vuefi\.config\.json|\.(vue|[cm]?[jt]s|json|gltf|glb|html?|txt|css|pem|crt|svg|jpe?g|bmp|webp|png|mp4|mov|m4v|webm|mkv|avi|gif|wav|mp3|aac|m4a|ogg|ogv|oga|opus|flac|vtt|vfm|ttf|otf|woff))$/i.test(
          file
        )
      ) {
        const { mtimeNs, ctimeNs, size, ino } = fs.statSync(file, { bigint: true })
        result.push([file, String(mtimeNs), String(ctimeNs), String(size), String(ino)])
      }
    }
  }
  try {
    scan(root)
  } catch {
    return ''
  }
  return JSON.stringify(result)
}

// The preview can only read ranges of the specific media compiled into
// its current revision. Never interpret a request path as a local path.
async function readMedia(req, res, range) {
  const request = /^bytes=(\d+)-(\d+)$/.exec(req.headers.range || '')
  const start = Number(request?.[1]),
    end = Number(request?.[2])
  if (!range) return res.writeHead(404).end()
  const { file, original, length } = range
  if (
    !Number.isSafeInteger(start) ||
    !Number.isSafeInteger(end) ||
    start > end ||
    end >= length ||
    end - start >= 8 * 1024 ** 2
  )
    return res.writeHead(416, { 'Content-Range': 'bytes */' + length }).end()
  let input
  try {
    input = await fs.promises.open(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0))
    const now = await input.stat()
    if (
      !now.isFile() ||
      now.size !== length ||
      now.dev !== original.dev ||
      now.ino !== original.ino ||
      now.mtimeMs !== original.mtimeMs
    )
      return res.writeHead(409).end()
    const bytes = Buffer.allocUnsafe(end - start + 1)
    let n = 0
    while (n < bytes.length) {
      const { bytesRead } = await input.read(bytes, n, bytes.length - n, start + n)
      if (!bytesRead) return res.writeHead(409).end()
      n += bytesRead
    }
    res
      .writeHead(206, {
        'Content-Type': 'application/octet-stream',
        'Content-Range': `bytes ${start}-${end}/${length}`,
        'Accept-Ranges': 'bytes',
        'Cross-Origin-Resource-Policy': 'same-origin'
      })
      .end(bytes)
  } catch {
    if (!res.headersSent) res.writeHead(409)
    res.end()
  } finally {
    await input?.close()
  }
}

export async function serve(
  root,
  { port = 5173, autoPort = false, network = 'auto', offline = false, frozen = false, report = () => {} } = {}
) {
  if (!['auto', 'slow', 'offline'].includes(network))
    throw new Error('For vuefi dev --network choose auto, slow or offline.')
  const clients = new Set()
  const previewCache = new PreviewCache()
  let stateLayout,
    styleCode,
    styleTable,
    edition = 0,
    epoch = 0
  let state = { phase: 'building' },
    wasm,
    web = false,
    ranges = [],
    busy = false,
    pending = false,
    stopped = false,
    revision = 0
  function publish(next) {
    state = next
    report(state)
    for (const res of clients) res.write('data: ' + JSON.stringify(state) + '\n\n')
  }
  async function rebuild() {
    if (busy) {
      pending = true
      return
    }
    busy = true
    do {
      pending = false
      const inputs = last
      publish({ phase: 'building' })
      const start = performance.now()
      try {
        const hits = previewCache.media.hits
        const result = await build(root, { preview: true, previewCache, offline, frozen })
        if (stopped) return
        if (changes() || inputs !== last) continue
        wasm = result.data
        ranges = result.ranges
        web = !!result.web
        // Compare with the last *published* code. A newer compile may
        // already be cached even when an intermediate save was discarded.
        if (styleCode !== result.styleCode) ++edition
        styleCode = result.styleCode
        styleTable = Buffer.alloc(4 * result.styleValues.length)
        result.styleValues.forEach((v, i) => styleTable.writeInt32LE(v, 4 * i))
        if (!result.stateLayout || result.stateLayout !== stateLayout) ++epoch
        stateLayout = result.stateLayout
        publish({
          phase: 'ready',
          web,
          revision: ++revision,
          epoch,
          edition,
          styleBytes: styleTable.length,
          relinked: result.relinked,
          reused: previewCache.media.hits - hits,
          ms: Math.round(performance.now() - start)
        })
      } catch (error) {
        // An editor can truncate the file just as the compiler reads it.
        // Suppress a transient diagnostic if this save is still in progress.
        await delay(60)
        if (!stopped && !changes() && inputs === last) publish({ phase: 'error', message: error.message })
      }
    } while (pending && !stopped)
    busy = false
  }
  const server = http.createServer((req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; img-src 'self' data:; script-src 'self' 'wasm-unsafe-eval'; frame-ancestors 'none'; base-uri 'none'" +
        (web ? "; connect-src 'self' https: http:" : '')
    )
    const host = '127.0.0.1:' + server.address().port
    if (
      req.method !== 'GET' ||
      req.headers.host !== host ||
      (req.headers.origin && req.headers.origin !== 'http://' + host)
    ) {
      res.writeHead(403).end()
      return
    }
    const media = /^\/media\/(\d+)\?v=(\d+)$/.exec(req.url)
    if (media && Number(media[2]) === revision) return void readMedia(req, res, ranges[Number(media[1]) - 1])
    if (req.url === '/events') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', Connection: 'keep-alive' })
      res.write('retry: 1000\ndata: ' + JSON.stringify(state) + '\n\n')
      clients.add(res)
      res.on('close', () => clients.delete(res))
    } else if (req.url === `/styles.bin?v=${revision}` && styleTable?.length) {
      res.writeHead(200, { 'Content-Type': 'application/octet-stream' }).end(styleTable)
    } else if ((req.url === '/app.wasm' || req.url === `/app.wasm?v=${revision}`) && wasm) {
      res.writeHead(200, { 'Content-Type': 'application/wasm' }).end(wasm)
    } else if (pages.has(req.url)) {
      const [file, type] = pages.get(req.url)
      const data = fs.readFileSync(new URL(file, import.meta.url))
      res
        .writeHead(200, { 'Content-Type': type })
        .end(
          file === 'index.html'
            ? data.toString().replace('<html ', `<html ${web ? 'data-web ' : ''}data-network="${network}" `)
            : data
        )
    } else res.writeHead(404).end()
  })
  // Only retry implicit ports. An explicit --port is a contract with callers.
  for (let candidate = port; ; candidate++) {
    try {
      server.listen(candidate, '127.0.0.1')
      await once(server, 'listening')
      break
    } catch (error) {
      if (!autoPort || error.code !== 'EADDRINUSE' || candidate >= Math.min(port + 10, 65535)) throw error
    }
  }
  let last = fingerprint(root),
    settle
  function changes() {
    const now = fingerprint(root)
    if (last === now) return false
    last = now
    clearTimeout(settle)
    settle = setTimeout(() => {
      if (!stopped && !changes()) void rebuild()
    }, 60)
    return true
  }
  const timer = setInterval(changes, 150)
  void rebuild()
  return {
    url: 'http://127.0.0.1:' + server.address().port,
    async close() {
      stopped = true
      previewCache.close()
      clearInterval(timer)
      clearTimeout(settle)
      for (const res of clients) res.end()
      server.closeAllConnections()
      await new Promise((resolve) => server.close(resolve))
    }
  }
}
