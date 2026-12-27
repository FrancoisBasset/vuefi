import http from 'node:http'
import fs from 'node:fs'
import { pipeline } from 'node:stream'
import { once } from 'node:events'

const fixtures = new Map([
  ['/cove.mp4', ['library/cove.mp4', 'video/mp4']],
  ['/signal.mp4', ['testcard/card.mp4', 'video/mp4']],
  ['/aurora.gif', ['viewer/aurora.gif', 'image/gif']],
  ['/ember.png', ['viewer/ember.png', 'image/png']],
  ['/lagoon.png', ['viewer/lagoon.png', 'image/png']],
  ['/lunar.png', ['viewer/lunar.png', 'image/png']],
  ['/coast.ogg', ['audio/coast.ogg', 'audio/ogg']],
  ['/rain.ogg', ['audio/rain.ogg', 'audio/ogg']],
  ['/tone.wav', ['testcard/tone.wav', 'audio/wav']]
])

function sendFile(req, res, [file, type]) {
  const path = new URL('../../examples/' + file, import.meta.url)
  const stat = fs.statSync(path, { throwIfNoEntry: false })
  if (!stat?.size) return res.writeHead(404).end()
  const { size } = stat
  const tag = '"' + size + '-' + Math.trunc(stat.mtimeMs) + '"'
  res.setHeader('ETag', tag)
  let start = 0,
    end = size - 1
  const range = (!req.headers['if-range'] || req.headers['if-range'] === tag) && req.headers.range
  res.setHeader('Accept-Ranges', 'bytes')
  if (range) {
    const match = /^bytes=(\d+)-(\d*)$/.exec(range)
    start = Number(match?.[1])
    if (match?.[2]) end = Math.min(end, Number(match[2]))
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start > end)
      return res.writeHead(416, { 'Content-Range': 'bytes */' + size }).end()
    res.setHeader('Content-Range', `bytes ${start}-${end}/${size}`)
  }
  res.writeHead(range ? 206 : 200, { 'Content-Type': type, 'Content-Length': end - start + 1 })
  if (req.method === 'HEAD') return res.end()
  pipeline(fs.createReadStream(path, { start, end }), res, () => {})
}

// Synthetic rain from tools/make-ambience.js. Pace eight 24 ms MP3
// frames per chunk. A slow reader exerts backpressure on this one timer.
function radio(req, res) {
  const frames = fs.readFileSync(new URL('./rain.mp3', import.meta.url))
  res.writeHead(200, { 'Content-Type': 'audio/mpeg', 'icy-name': 'Rainfall', 'icy-br': '128' })
  if (req.method === 'HEAD') return res.end()
  let offset = 0,
    timer
  res.once('close', () => clearTimeout(timer))
  function next() {
    if (res.destroyed) return
    const block = frames.subarray(offset, offset + 3072)
    offset = (offset + block.length) % frames.length
    if (res.write(block)) timer = setTimeout(next, block.length / 16)
    else res.once('drain', next)
  }
  next()
}

// Fixed public fixtures only. No project paths, proxy or credentials.
export async function demoServer(port = 8181, report = () => {}) {
  const server = http.createServer((req, res) => {
    const port = server.address().port
    const origin = req.headers.origin
    const host = req.headers.host
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Cache-Control', 'no-store')
    if (
      !['GET', 'HEAD', 'OPTIONS'].includes(req.method) ||
      !['127.0.0.1:' + port, '10.0.2.2:' + port].includes(host) ||
      (origin && !/^http:\/\/127\.0\.0\.1:\d+$/.test(origin))
    ) {
      res.writeHead(403).end()
      return
    }
    if (origin) res.setHeader('Access-Control-Allow-Origin', origin)
    res.setHeader(
      'Access-Control-Expose-Headers',
      'Content-Range, Accept-Ranges, ETag, X-VueFI, icy-name, icy-br'
    )
    if (req.method === 'OPTIONS') {
      if (!origin || !fixtures.has(req.url)) return res.writeHead(403).end()
      return res
        .writeHead(204, {
          'Access-Control-Allow-Methods': 'GET, HEAD',
          'Access-Control-Allow-Headers': 'Range, If-Range'
        })
        .end()
    }
    res.setHeader('X-VueFI', 'demo')
    function send(data) {
      const body = JSON.stringify(data)
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Length': Buffer.byteLength(body)
      })
      res.end(body)
    }
    if (req.url === '/status') {
      report(req.method + ' /status')
      return send({ message: 'Hello from the other side!', status: 'online', version: 1 })
    }
    if (req.url === '/radio') {
      report(req.method + ' /radio')
      return radio(req, res)
    }
    if (req.url === '/weather') {
      report(req.method + ' /weather')
      return send({
        current: { time: 'Sample', temperature_2m: 18.5, wind_speed_10m: 7.3, relative_humidity_2m: 64 }
      })
    }
    if (req.url === '/photos') {
      const base = 'http://' + host
      report(req.method + ' /photos')
      return send({
        photos: [
          { title: 'Lagoon', url: base + '/lagoon.png' },
          { title: 'Ember', url: base + '/ember.png' },
          { title: 'Lunar', url: base + '/lunar.png' }
        ]
      })
    }
    if (req.url === '/videos') {
      const base = 'http://' + host
      report(req.method + ' /videos')
      return send({
        videos: [
          { title: 'Cove', url: base + '/cove.mp4', thumbnail: base + '/lagoon.png' },
          { title: 'Signal', url: base + '/signal.mp4', thumbnail: base + '/lunar.png' }
        ]
      })
    }
    if (fixtures.has(req.url)) {
      report(req.method + ' ' + req.url)
      return sendFile(req, res, fixtures.get(req.url))
    }
    res.writeHead(404).end()
  })
  server.listen(port, '127.0.0.1')
  await once(server, 'listening')
  return {
    port: server.address().port,
    async close() {
      server.closeAllConnections()
      await new Promise((resolve) => server.close(resolve))
    }
  }
}
