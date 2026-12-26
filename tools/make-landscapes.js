// Small originals for the viewer. Draw in normalized coordinates so the
// sample on the read-only library disk needs less than 100 kB as a BMP.
import { writeFileSync } from 'node:fs'
import { PNG } from 'pngjs'

const scenes = [
  ['ember', 0x34375b, 0xff956b, 0xffdf82, 0xab5757, 0x7f414f, 0x562e48, 0x331e3b, 0x211834],
  ['lagoon', 0x477790, 0xb9edda, 0xf6f1bc, 0x78bdb5, 0x519b9f, 0x376478, 0x26415d, 0x182444],
  ['lunar', 0x111436, 0x937dd0, 0xf1edff, 0x7461ae, 0x59417d, 0x3e305f, 0x231741, 0x14102b]
]
function draw(width, height, index) {
  const img = new PNG({ width, height })
  const [, sky, haze, sun, ...ink] = scenes[index]
  const { sin, cos, hypot } = Math
  const mix = (a, b, t) => {
    let v = 0
    for (const i of [0, 8, 16]) v |= Math.round(((a >> i) & 255) * (1 - t) + ((b >> i) & 255) * t) << i
    return v
  }
  let seed = 9301
  const roll = () => (seed = Math.imul(seed, 48271) >>> 0) / 4294967296
  function put(x, y, v) {
    if (x >= 0 && x < width && y >= 0 && y < height)
      img.data.writeUInt32BE(v * 256 + 255, (Math.floor(y) * width + Math.floor(x)) * 4)
  }
  const u = [0.68, 0.31, 0.54][index],
    v = [0.32, 0.27, 0.25][index]
  for (let y = 0; y < height; y++) {
    const t = y / height
    const base = mix(sky, haze, Math.min(1, t * 1.72))
    for (let x = 0; x < width; x++) {
      const s = x / width
      const d = hypot(((s - u) * width) / height, t - v)
      let c =
        d < 0.144
          ? mix(sun, haze, Math.max(0, t - v) * 3)
          : d < 0.173
            ? mix(base, sun, 0.18)
            : d < 0.2
              ? mix(base, sun, 0.09)
              : base
      if (index === 2 && d > 0.2 && roll() < 0.0012) c = mix(base, sun, 0.5 + roll() * 0.5)
      put(x, y, c)
    }
  }
  const radius = width / height
  for (let j = 0; j < ink.length; j++) {
    const phi = (index + 1) * 1.61 + j * 4.53
    for (let x = 0; x < width; x++) {
      const s = x / width,
        k = s * radius
      const ridge =
        0.405 +
        j * 0.111 +
        0.073 * sin(k * 4 + phi) +
        0.039 * sin(k * 9 - phi) +
        0.017 * cos(k * 17 + 2 * phi)
      const jagged =
        index === 0
          ? 0
          : Math.pow(1 - j / 5, 2) *
            (0.032 * cos(k * 34 - 2 * phi) +
              0.012 * sin(k * 57 + phi) +
              0.009 * cos(k * 141 + phi) +
              0.014 * roll())
      const edge = Math.floor((ridge + jagged) * height)
      for (let y = edge; y < height; y++) put(x, y, ink[j])
      if (index === 1 && j === 1) {
        const line = Math.floor(0.625 * height)
        for (let y = line; y < height; y++) {
          const q = y / height
          put(x, y, mix(ink[1], haze, 0.48 - 0.4 * (q - 0.625)))
        }
      }
      if (index !== 0 && j >= 3 && roll() < 0.09) {
        const size = Math.round((height * (0.017 + roll() ** 2 * 0.125) * (j - 2)) / 2)
        for (let z = 0; z < size; z++) {
          const half = Math.floor(0.15 * z * (0.6 + 0.5 * roll()))
          for (let dx = -half; dx <= half; dx++) put(x + dx, edge - size + z, ink[j])
        }
      }
    }
    if (index === 1 && j === 1)
      for (let i = 0; i < 400; i++) {
        const y = 0.635 + 0.28 * roll()
        const x = u + (roll() - 0.5) * (y - 0.53) * 0.79
        const n = 1 + roll() ** 2 * 0.047 * width
        for (let dx = 0; dx < n; dx++) put(width * x + dx, y * height, mix(sun, haze, roll()))
      }
  }
  for (let i = 0; i < 7; i++) {
    const left = width * ((index === 1 ? 0.7 : 0.18) + 0.21 * roll()),
      top = height * (0.135 + 0.14 * roll()),
      span = height * (0.012 + 0.022 * roll())
    for (let dx = -span; dx < span; dx += 0.3)
      put(left + dx, top + 0.33 * span * (1 - Math.sqrt(Math.abs(dx / span))) + 0.018 * dx, ink.at(-1))
  }
  return img
}
for (const [i, [name]] of scenes.entries())
  writeFileSync(new URL(`../examples/viewer/${name}.png`, import.meta.url), PNG.sync.write(draw(576, 320, i)))
const { width, height, data } = draw(240, 136, 1)
const b = Buffer.alloc(54 + width * height * 3)
b.write('BM')
for (const [off, v] of [
  [2, b.length],
  [10, 54],
  [14, 40],
  [18, width],
  [22, height],
  [26, 1],
  [28, 24]
])
  b.writeUInt32LE(v, off)
for (let i = 0; i < width * height; i++) {
  const src = ((height - 1 - Math.floor(i / width)) * width + (i % width)) * 4
  b.writeUIntLE(data.readUIntBE(src, 3), 54 + i * 3, 3)
}
writeFileSync(new URL('../examples/library/isle.bmp', import.meta.url), b)
