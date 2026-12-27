// A looping postcard for the image viewer. Compute the lights and their
// reflections in software. FFmpeg only builds and encodes the GIF palette.
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const width = 320,
  height = 180,
  count = 48
const data = Buffer.alloc(width * height * 3 * count)
const { PI, sin, cos, min, max, round } = Math
let seed = 17003
function random() {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
  return seed / 4294967296
}
function mix(a, b, r) {
  const k = min(1, max(0, r))
  let v = 0
  for (let i = 0; i < 24; i += 8) {
    const from = (a >>> i) & 255,
      to = (b >>> i) & 255
    v |= round(from + (to - from) * k) << i
  }
  return v
}
const stars = Array.from({ length: 138 }, () => [random() * width, random() * 100, random() * 2 * PI])
const trees = Array.from({ length: 74 }, () => {
  const edge = random(),
    size = 6 + (1 - edge) * (22 + random() * 54)
  const x = edge * 77
  return [random() < 0.5 ? x : width - 1 - x, 139 + 0.38 * x + random() * 4, size]
})
const ridges = [0x304c67, 0x293652, 0x192442].map((c, k) =>
  Array.from({ length: width }, (_, x) =>
    round(
      94 +
        12 * k +
        7 * sin(x * 0.042 + 3 * k) +
        8 * cos(x * 0.078 + k) +
        2 * sin(x * 0.27) +
        sin(x * 0.8) * 0.6 +
        random() * 1.5
    )
  )
)
for (let f = 0; f < count; f++) {
  const phase = (f * 2 * PI) / count,
    start = f * width * height * 3
  const get = (x, y) => data.readUIntBE(start + (y * width + x) * 3, 3)
  function put(x, y, color) {
    x = round(x)
    y = round(y)
    if (x >= 0 && y >= 0 && x < width && y < height) data.writeUIntBE(color, start + (y * width + x) * 3, 3)
  }
  for (let x = 0; x < width; x++) {
    const u = (x - 160) * 0.032
    const base = 68 + 17 * sin(phase + u) + 4 * sin(phase * 2 + u * 2.7) + 2 * cos(u * 4 - phase)
    const power = 0.36 + 0.33 * (0.5 + 0.5 * cos(u * 1.6 - phase)) + 0.19 * sin(u * 12 + sin(phase)) ** 2
    for (let y = 0; y < 131; y++) {
      let color = mix(0x0b1431, 0x5391a4, (y / 130) ** 1.4)
      const distance = base - y
      if (distance >= -2 && distance < 50) {
        const alpha = distance < 0 ? 0.12 : power * (1 - distance / 50) ** 2
        color = mix(color, mix(0x7affbb, 0x688cdf, distance / 30), alpha)
      }
      const d = (x - 227) ** 2 + (y - 44) ** 2
      if (d < 255) color = mix(color, 0xf5ebca, 0.12)
      if (d < 122) color = 0xffefc6
      for (let j = 0; j < 3; j++) if (y >= ridges[j][x]) color = [0x304c67, 0x293652, 0x192442][j]
      put(x, y, color)
    }
  }
  for (const [x, y, a] of stars) {
    if (y >= ridges[0][round(x)] - 4 || (x - 227) ** 2 + (y - 44) ** 2 < 270) continue
    const k = sin(phase + a) ** 8
    put(x, y, mix(0x648dbc, 0xffffff, k))
    if (k > 0.87)
      for (const d of [-1, 1]) {
        put(x + d, y, 0x96cadb)
        put(x, y + d, 0x96cadb)
      }
  }
  for (let y = 131; y < height; y++)
    for (let x = 0; x < width; x++) {
      const offset = round(4 * sin(y * 13 + phase * 2 + x * 0.1))
      const color = get(min(319, max(0, x + offset)), round(124 - (y - 131) * 1.59) + offset)
      put(x, y, mix(color, 0x0f1937, 0.42 + 0.13 * cos(y * 37 + phase * 3)))
    }
  for (const [x, y, h] of trees) {
    for (let j = 0; j <= h; j++) {
      const n = round(j * 0.15 * (0.62 + 0.38 * sin(j * 0.7)))
      for (let k = -n; k <= n; k++) put(x + k, y - h + j, 0x0a1025)
    }
    for (let k = 0; k < 8; k++) put(x, y + k, 0x0a1025)
  }
  for (let x = 0; x < width; x++)
    for (let y = round(143 + min(x, width - x) * 0.36 + 2 * sin(x * 0.2)); y < height; y++)
      put(x, y, 0x0a1025)
}
const gif = fileURLToPath(new URL('../examples/viewer/aurora.gif', import.meta.url))
const folder = mkdtempSync(join(tmpdir(), 'vuefi-aurora-'))
try {
  const src = join(folder, 'sky.raw')
  writeFileSync(src, data)
  const res = spawnSync(
    process.env.VUEFI_FFMPEG || 'ffmpeg',
    [
      '-v',
      'error',
      '-y',
      '-f',
      'rawvideo',
      '-s',
      '320x180',
      '-pix_fmt',
      'rgb24',
      '-r',
      '25/2',
      '-i',
      src,
      '-filter_complex',
      'split[a][b];[a]palettegen=max_colors=112[p];[b][p]paletteuse=dither=none:diff_mode=rectangle',
      '-loop',
      '0',
      gif
    ],
    { timeout: 60000, stdio: ['ignore', 'ignore', 'pipe'] }
  )
  if (res.status !== 0) throw res.error || Error(res.stderr.toString())
} finally {
  rmSync(folder, { recursive: true, force: true })
}
