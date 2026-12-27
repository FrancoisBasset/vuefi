// Original loop, ambient surf and shutter click for the studio starter.
// Run with Node and FFmpeg (libx264 + AAC) to rebuild the bundled assets.
// Coordinates are authored at 480 x 270 and downsampled from twice that size.
import { spawn, execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../examples/studio/', import.meta.url))
const w = 960,
  h = 540,
  fps = 24,
  seconds = 12,
  tau = Math.PI * 2
const { round, sin, cos, min, max, sqrt } = Math
const image = new Uint32Array(w * h)
let seed = 412
function random() {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
  return seed / 4294967296
}
function mix(a, b, f) {
  f = min(1, max(0, f))
  let rgb = 0
  for (const shift of [16, 8, 0])
    rgb |= round(((a >>> shift) & 255) * (1 - f) + ((b >>> shift) & 255) * f) << shift
  return rgb
}
function span(x0, x1, y, ink) {
  if (y < 0 || y >= h || x0 >= x1) return
  const p = y * w
  image.fill(ink, p + max(0, x0), p + min(w, max(0, x1)))
}
function box(x, y, width, height, ink) {
  const first = round(x * 2),
    last = round(2 * (x + width))
  for (let j = round(y * 2); j < round(2 * (y + height)); j++) span(first, last, j, ink)
}
function oval(x, y, rx, ry, c) {
  if (ry <= 0) return
  for (let j = round(2 * (y - ry)); j < round(2 * (y + ry)); j++) {
    const v = ((j + 0.5) / 2 - y) / ry
    const radius = rx * sqrt(max(0, 1 - v * v))
    span(round((x - radius) * 2), round((x + radius) * 2), j, c)
  }
}
function poly(ink, ...points) {
  const low = min(...points.map((p) => p[1])),
    high = max(...points.map((p) => p[1]))
  for (let j = max(0, round(low * 2)); j < min(h, round(high * 2)); j++) {
    const y = (j + 0.5) / 2,
      edges = []
    let prev = points.at(-1)
    for (const next of points) {
      if (prev[1] > y !== next[1] > y) {
        const t = (y - prev[1]) / (next[1] - prev[1])
        edges.push(round(2 * (prev[0] + (next[0] - prev[0]) * t)))
      }
      prev = next
    }
    edges.sort((a, b) => a - b)
    for (let k = 0; k + 1 < edges.length; k += 2) span(edges[k], edges[k + 1], j, ink)
  }
}
function stroke(x, y, x1, y1, size, ink) {
  const length = Math.hypot(x1 - x, y1 - y)
  if (!length) return
  const dx = ((y1 - y) * size) / (2 * length),
    dy = ((x - x1) * size) / (2 * length)
  poly(ink, [x - dx, y - dy], [x + dx, y + dy], [x1 + dx, y1 + dy], [x1 - dx, y1 - dy])
}

const clouds = Array.from({ length: 13 }, () => [
  random() * 640,
  10 + random() * 84,
  16 + random() * 68,
  round(random()) + 1
])
const ripples = Array.from({ length: 520 }, () => [random(), random(), random(), random()])
const grass = Array.from({ length: 190 }, () => [random(), random(), random()])
const sky = Array.from({ length: 312 }, (_, y) =>
  y < 164 ? mix(0x397b91, 0xf6a37a, y / 164) : mix(0xf6a37a, 0xffdb94, (y - 164) / 133)
)
const sea = Array.from({ length: 228 }, (_, y) =>
  y < 46 ? mix(0x49888c, 0x297382, y / 46) : mix(0x297382, 0x113d56, (y - 46) / 180)
)
function horizon(t) {
  const a = t * tau
  for (let y = 0; y < 312; y++) span(0, w, y, sky[y])
  oval(153, 101, 39, 39, 0xffd18c)
  oval(153, 101, 35, 35, 0xffefb8)
  for (const [x0, y, width, n] of clouds) {
    const drift = (t + x0 / 640) % 1
    const x = x0 + (drift - 0.5) * 32 * n - 90
    const col = mix(sky[round(y * 2)], 0xffe6bd, (y / 220 + 0.22) * min(1, sin(drift * Math.PI) * 3))
    oval(x, y, width / 2, 1.3, col)
    oval(x + width / 6, y - 1, width / 5, width / 23, col)
    oval(x + width / 15, y - 2, width / 7, width / 18, col)
    box(x + width / 4, y + 4, width / 3, 0.7, col)
  }
  // Low promontories in progressively cooler shade.
  poly(
    0xde8f71,
    [0, 101],
    [57, 112],
    [86, 109],
    [112, 122],
    [141, 126],
    [168, 139],
    [200, 142],
    [254, 120],
    [289, 115],
    [310, 106],
    [358, 120],
    [454, 94],
    [480, 93],
    [480, 157],
    [0, 157]
  )
  poly(
    0xba7070,
    [0, 96],
    [28, 104],
    [57, 124],
    [85, 122],
    [94, 127],
    [117, 131],
    [139, 144],
    [179, 148],
    [191, 156],
    [0, 156]
  )
  poly(
    0x865570,
    [0, 110],
    [27, 119],
    [40, 132],
    [55, 131],
    [94, 144],
    [104, 149],
    [130, 153],
    [133, 157],
    [0, 157]
  )
  poly(
    0x97636d,
    [251, 156],
    [257, 151],
    [285, 144],
    [309, 132],
    [332, 136],
    [356, 121],
    [385, 107],
    [407, 104],
    [436, 112],
    [480, 84],
    [480, 156]
  )
  poly(0x54475e, [0, 124], [22, 136], [44, 139], [57, 147], [85, 153], [88, 157], [0, 157])
  for (let y = 312; y < h; y++) span(0, w, y, sea[y - 312])
  for (let y = 156; y < 264; y += 1.5) {
    const width = 1 + 19 * (1 - (y - 156) / 115) * (1 + 0.32 * cos(y + 3 * a))
    const x = 153 + 3.3 * sin(y * 13 + a * 2) + 7 * sin(y + a * 3)
    box(x - width, y, width * (1.4 + sin(y + a)), 0.9, mix(0xffebad, 0x42838c, (y - 156) / 103))
  }
  for (const [p, q, r, s] of ripples) {
    const x = p * 505 - 14 + 3 * cos(a * 3 + 12 * q),
      y = 156 + 114 * q * q + q * sin(a * 4 + 10 * r)
    const glint = sin(a * (2 + round(s * 4)) + p * 42 + q * 65)
    const light = Math.abs(x - 153) < 42 ? 0xffdda0 : 0xb1e5d6
    const ink = mix(
      sea[min(227, round((y - 156) * 2))],
      glint > 0 ? light : 0x092e48,
      Math.abs(glint) * (0.13 + 0.56 * s)
    )
    box(x, y, 1 + r * (4 + q * 15), 0.45 + q * 0.68, ink)
  }
}

function fir(x, y, height) {
  box(x - 1, y - height, 2, height, 0x243f49)
  for (let i = 0; i < 4; i++) {
    const width = height * (0.1 + 0.026 * i)
    const top = y - height + height * i * 0.15
    poly(
      0x243f49,
      [x - width, top + 0.39 * height],
      [x, top - 3],
      [x + width * 0.8, top + 0.39 * height],
      [x, top + 0.34 * height]
    )
  }
}

function coast(t) {
  const a = t * tau
  poly(
    0x3c4656,
    [300, 155],
    [316, 148],
    [334, 146],
    [343, 132],
    [356, 126],
    [389, 133],
    [421, 128],
    [466, 114],
    [480, 117],
    [480, 191],
    [298, 158]
  )
  poly(
    0x263e4d,
    [292, 156],
    [316, 149],
    [302, 159],
    [366, 138],
    [384, 141],
    [410, 133],
    [458, 125],
    [480, 131],
    [480, 190],
    [360, 174],
    [329, 163]
  )
  for (const [x, y, size] of [
    [342, 139, 23],
    [355, 144, 31],
    [436, 134, 40],
    [452, 136, 51],
    [466, 136, 35],
    [478, 135, 58]
  ])
    fir(x, y, size)
  // Keeper's cottage, retaining wall and beacon.
  box(377, 110, 49, 22, 0xffcb99)
  box(400, 110, 26, 22, 0xb66b56)
  poly(0x913f3a, [372, 112], [383, 100], [420, 100], [431, 112])
  poly(0xffddb0, [382, 100], [394, 112], [370, 112])
  box(413, 94, 5, 11, 0x833e37)
  for (const x of [381, 394, 409, 418]) {
    box(x, 115, 4, 7, 0x293f4d)
    box(x, 116, 2, 4, 0xffc565)
  }
  poly(0xffedc5, [358, 127], [365, 61], [384, 61], [391, 127])
  poly(0xe0a47e, [377, 62], [384, 61], [391, 127], [380, 127])
  for (const j of [0, 1]) {
    const y = 68 + 27 * j,
      x = 364 - j * 3
    poly(0xe35b42, [x, y], [749 - x, y], [750 - x, y + 13], [x - 1.6, y + 13])
    poly(0xb4453e, [377 + j, y], [749 - x, y], [750 - x, y + 13], [377.5 + j, y + 13])
  }
  for (const y of [84, 111]) box(370, y, 3, 7, 0x423e47)
  box(361, 59, 27, 4, 0x273b4a)
  box(365, 57, 20, 2, 0xfab881)
  box(366, 43, 17, 14, 0x2d3946)
  box(369, 45, 11, 10, 0xffcf78)
  box(373, 45, 1.3, 10, 0x825045)
  poly(0xbe4f37, [361, 43], [374, 33], [388, 43])
  poly(0x9b3836, [374, 33], [388, 43], [378, 43])
  stroke(374, 34, 374, 27, 1.3, 0x263c48)
  oval(374, 27, 1.7, 1.7, 0x283c48)
  for (let j = 361; j < 390; j += 4.5) box(j, 54, 0.8, 6, 0x273b4a)
  box(360, 53, 29, 1, 0x273b4a)
  const flash = max(0, cos(a * 3 + 0.75)) ** 30
  if (flash > 0.005) {
    const glow = mix(0xffda73, 0xffffef, flash)
    oval(374, 50, 5 + 5 * flash, 4 + 4 * flash, glow)
    oval(374, 50, 5 + 24 * flash, 1, glow)
    oval(374, 50, 1, 5 + 11 * flash, glow)
  }
  poly(
    0x544552,
    [321, 153],
    [344, 128],
    [368, 122],
    [422, 127],
    [465, 116],
    [480, 118],
    [480, 164],
    [417, 165]
  )
  poly(
    0x21404a,
    [321, 155],
    [336, 153],
    [351, 137],
    [377, 143],
    [401, 129],
    [430, 142],
    [480, 117],
    [480, 180],
    [403, 172]
  )
  for (let j = 0; j < 14; j++) {
    const x = 352 + j * 11
    poly(
      j % 3 === 0 ? 0x4a5254 : 0x193846,
      [x - 15, 158 + j],
      [x, 141 + ((j * 9) % 21)],
      [x + 10, 151 + ((j * 5) % 9)],
      [x + 23, 165 + j]
    )
    box(x - 11, 164 + j + sin(a * 4 + j) * 1.3, 16 + ((j * 9) % 14), 1.3, 0x729f99)
  }
}
function sloop(t) {
  const a = t * tau
  const mx = ((t + 0.295) % 1) * 700 - 108,
    my = 191 + 1.6 * sin(a * 7)
  const angle = 0.034 * sin(a * 7 + 1.1) + 0.029
  function P(x, y) {
    return [mx + x * cos(angle) - y * sin(angle), my + x * sin(angle) + y * cos(angle)]
  }
  const panel = (ink, ...points) => poly(ink, ...points.map(([x, y]) => P(x, y)))
  const line = (p, q, thick, c) => stroke(...P(...p), ...P(...q), thick, c)
  // Moving broken reflections stretch away from the hull.
  for (let i = 0; i < 16; i++) {
    const x = mx + sin(5 * i + 5 * a) * 5
    box(x - 26 + i, my + 4 + i * 2.35, 47 - i * 2.3, 1.2, i > 3 ? (i % 3 ? 0x609791 : 0xe79860) : 0x143c4e)
  }
  for (let j = 0; j < 26; j++) {
    const age = (j / 26 + t * 8) % 1
    box(
      mx - 32 - age * 74,
      my + age * 7 + 1.1 * sin(6 * a + j),
      2 + 7 * (1 - age),
      1,
      mix(0xb6dfd0, 0x317786, age)
    )
  }
  line([-25, -7], [0, -78], 0.7, 0x8c5142)
  line([32, -7], [0, -67], 0.8, 0x7d4942)
  line([0, -3], [0, -79], 1.6, 0x352f3f)
  line([-34, -13], [0, -15], 1.4, 0x803e3b)
  panel(0xfff0cc, [-1, -74], [-1, -16], [-34, -14], [-27, -26], [-16, -47])
  panel(0xffcc89, [-1, -74], [-16, -47], [-27, -26], [-34, -14], [-20, -44])
  panel(0xec6743, [2, -66], [31, -11], [13, -13], [5, -16], [8 + sin(a * 3), -34])
  panel(0xffab5d, [3, -64], [31, -11], [25, -15], [11, -42])
  panel(0xe24b2c, [0, -79], [-16, -77 + sin(6 * a) * 1.5], [0, -74])
  panel(0xf9cf94, [-16, -8], [-11, -14], [4, -14], [11, -8])
  panel(0x163344, [-10, -12], [2, -12], [5, -9], [-12, -9])
  panel(0x152f42, [-37, -9], [40, -10], [29, 0], [-27, 1], [-34, -3])
  panel(0xffaa64, [-37, -10], [40, -11], [38, -9], [-36, -8])
  line([-31, -3], [30, -4], 1.4, 0xc3533d)
  for (const x of [-18, -13, -8, 17, 22]) oval(...P(x, -6), 1, 1, 0xffdb9d)
  for (let j = 0; j < 9; j++) {
    const x = mx + 22 + j * 1.65
    box(x - 6, my - 0.8 + (j % 3) * 1.1 + sin(a * 10 + j), 8, 0.8, 0xdbeace)
  }
}
function finish(t) {
  const a = t * tau
  for (let j = 0; j < 6; j++) {
    const x = 510 - ((t + 0.42 + j * 0.047) % 1) * 556
    const y = 58 + 12 * sin(a * 2 + 0.6 * j) + j * 2.5
    const size = j === 0 ? 1.12 : 0.52 + j * 0.09
    const flap = sin((20 - j) * a + j * 3) * 4 - 2
    for (const dir of [-1, 1]) {
      const p = x + 4 * size * dir,
        q = y + flap * size
      poly(0x2f3542, [x, y], [p, q - 0.8], [x + 10 * size * dir, q + 1.1], [p, q + 0.8], [x, y + 1.5])
    }
  }
  poly(0x0f2a38, [0, 218], [46, 232], [62, 247], [80, 245], [109, 254], [114, 270], [0, 270])
  poly(
    0x0f2a38,
    [333, 270],
    [371, 252],
    [398, 255],
    [417, 235],
    [445, 236],
    [451, 224],
    [480, 211],
    [480, 270]
  )
  for (const [u, v, z] of grass) {
    const x = u < 0.5 ? u * 252 : 480 - (u - 0.5) * 267
    const height = 8 + z * 28
    const y = 228 + min(x, 480 - x) * 0.43 + v * 18
    const lean = height * (0.32 + 0.14 * sin(a * 5 + u * 24 + v))
    poly(
      z > 0.8 ? 0x1e4950 : 0x113542,
      [x - 2, y],
      [x + lean * 0.25, y - height * 0.7],
      [x + lean, y - height],
      [x + 1, y]
    )
    if (z > 0.91) oval(x + lean, y - height, 1.3, 2.4, 0xe68c47)
  }
}

// Two independent filtered noise sources. The undertow is lower and
// slower than the spray. Smoothing both ends avoids a click on replay.
const rate = 48000
function surf() {
  const data = Buffer.alloc(rate * seconds * 4)
  for (let ch = 0; ch < 2; ch++) {
    let foam = 0,
      swell = 0
    for (let i = 0; i < rate * seconds; i++) {
      const t = i / rate,
        phase = (t * tau) / seconds + ch * 0.35
      const water = max(0, 0.5 + 0.42 * sin(phase * 3) + 0.13 * sin(phase * 7))
      const noise = random() * 2 - 1
      foam += 0.19 * (noise - foam)
      swell += 0.012 * (noise - swell)
      const sound = (swell * 1.9 + foam * (0.1 + water * 0.31)) * (0.37 + 0.58 * water)
      const envelope = min(1, t * 12, (seconds - t) * 12)
      data.writeInt16LE(round(30000 * envelope * max(-1, min(1, sound))), i * 4 + ch * 2)
    }
  }
  return data
}
function click() {
  const data = Buffer.alloc(44 + 2 * 5760)
  data.write('RIFF', 0)
  data.writeUInt32LE(data.length - 8, 4)
  data.write('WAVEfmt ', 8)
  data.writeUInt32LE(16, 16)
  data.writeUInt16LE(1, 20)
  data.writeUInt16LE(1, 22)
  data.writeUInt32LE(rate, 24)
  data.writeUInt32LE(rate * 2, 28)
  data.writeUInt16LE(2, 32)
  data.writeUInt16LE(16, 34)
  data.write('data', 36)
  data.writeUInt32LE(data.length - 44, 40)
  let filtered = 0
  for (let i = 0; i < 5760; i++) {
    filtered += 0.42 * (2 * random() - 1 - filtered)
    const t = i / rate
    const attack = (dt, k) => (dt < 0 ? 0 : Math.min(1, dt * 3200) * Math.exp(-k * dt))
    data.writeInt16LE(round(26500 * filtered * (attack(t, 108) + 0.64 * attack(t - 0.037, 84))), 44 + 2 * i)
  }
  return data
}
const tmp = await mkdtemp(path.join(os.tmpdir(), 'windward-'))
try {
  const pcm = path.join(tmp, 'sea.pcm')
  await writeFile(pcm, surf())
  await writeFile(path.join(root, 'marker.wav'), click())
  const enc = spawn(
    process.env.VUEFI_FFMPEG || 'ffmpeg',
    [
      '-hide_banner',
      '-v',
      'error',
      '-y',
      '-f',
      'rawvideo',
      '-pix_fmt',
      os.endianness() === 'LE' ? 'bgr0' : '0rgb',
      '-s',
      w + 'x' + h,
      '-r',
      String(fps),
      '-i',
      'pipe:0',
      '-f',
      's16le',
      '-ar',
      String(rate),
      '-ac',
      '2',
      '-i',
      pcm,
      '-vf',
      'scale=480:270:flags=lanczos',
      '-pix_fmt',
      'yuv420p',
      '-c:v',
      'libx264',
      '-threads',
      '2',
      '-crf',
      '18',
      '-g',
      '48',
      '-c:a',
      'aac',
      '-b:a',
      '112k',
      '-movflags',
      '+faststart',
      path.join(root, 'windward.mp4')
    ],
    { stdio: ['pipe', 'ignore', 'inherit'] }
  )
  const done = once(enc, 'close')
  for (let frame = 0; frame < seconds * fps; frame++) {
    const t = frame / (seconds * fps)
    horizon(t)
    coast(t)
    sloop(t)
    finish(t)
    if (!enc.stdin.write(Buffer.from(new Uint8Array(image.buffer)))) await once(enc.stdin, 'drain')
  }
  enc.stdin.end()
  const [status] = await done
  if (status !== 0) throw Error('FFmpeg could not encode Windward')
  // An original, compact Baseline copy for direct playback in the
  // library. Keep AAC packets and use a key frame every half second.
  execFileSync(process.env.VUEFI_FFMPEG || 'ffmpeg', [
    '-nostdin',
    '-v',
    'error',
    '-y',
    '-i',
    path.join(root, 'windward.mp4'),
    '-vf',
    'scale=384:216:flags=lanczos',
    '-c:v',
    'libx264',
    '-threads',
    '2',
    '-crf',
    '20',
    '-profile:v',
    'baseline',
    '-refs',
    '2',
    '-g',
    '12',
    '-pix_fmt',
    'yuv420p',
    '-c:a',
    'copy',
    '-movflags',
    '+faststart',
    path.join(root, '..', 'library', 'cove.mp4')
  ])
} finally {
  await rm(tmp, { recursive: true, force: true })
}
