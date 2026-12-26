// Regenerate the original, looping landscape and its sound effects. Only
// contributors changing these assets need an FFmpeg build with libx264.
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { PNG } from 'pngjs'

const dir = fileURLToPath(new URL('../examples/cinema/', import.meta.url))
const tmp = mkdtempSync(path.join(tmpdir(), 'vuefi-film-'))
const width = 256,
  height = 144,
  fps = 24,
  seconds = 4
const frames = Buffer.alloc(width * height * 3 * seconds * fps)
const tau = 2 * Math.PI
let seed = 53
function random() {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
  return seed / 4294967296
}
const stars = Array.from({ length: 42 }, () => [Math.floor(random() * width), Math.floor(random() * 71)])
function render(i) {
  const t = i / (seconds * fps),
    a = t * tau
  const pixels = frames.subarray(i * width * height * 3, (i + 1) * width * height * 3)
  function span(x, y, n, color) {
    y = Math.round(y)
    x = Math.round(x)
    if (y < 0 || y >= height) return
    for (let j = Math.max(0, x); j < Math.min(width, x + n); j++)
      pixels.writeUIntBE(color, (y * width + j) * 3, 3)
  }
  function disk(x, y, r, c) {
    for (let j = -r; j <= r; j++) {
      const d = Math.round(Math.sqrt(r * r - j * j))
      span(x - d, y + j, 2 * d + 1, c)
    }
  }
  const sky = [0x132344, 0x1d3056, 0x29426b, 0x385783, 0x52769e, 0x7596af, 0xe5a09a, 0xffb798, 0xfad5a1]
  for (let y = 0; y < height; y++)
    span(0, y, width, y >= 94 ? 0x224867 : sky[Math.min(8, Math.floor(y / 11))])
  for (const [x, y] of stars) span(x, y, 1, Math.sin(a + y) > 0 ? 0xf9f3db : 0x9baecd)
  disk(174, 65 + Math.sin(a) * 4, 32, 0xffbf89)
  disk(174, 65 + Math.sin(a) * 4, 28, 0xffebae)
  for (let k = 0; k < 8; k++) {
    const x = ((width + t * width + k * 77) % (width + 70)) - 60
    span(x, 16 + k * 7, 16 + 3 * k, 0x8c9fb4)
    span(x + 11, 15 + k * 7, 6 + 2 * k, 0x8c9fb4)
  }
  for (let layer = 0; layer < 3; layer++)
    for (let x = 0; x < width; x++) {
      const wave = x / (32 - 7 * layer) + a
      const peak = 8 * Math.sin(wave) + 5 * Math.cos(wave * 2) + 4 * Math.abs(Math.sin(wave * 3))
      for (let y = Math.floor(72 + layer * 7 + peak); y < 94; y++)
        span(x, y, 1, [0x675e84, 0x343e68, 0x182940][layer])
    }
  for (let y = 95; y < height; y++) {
    const wobble = Math.cos(y * 7 + a * 2)
    if (y % 3 === 0) span(174 - 18 * wobble, y, 14 + wobble * 7, 0xfab594)
    const x = ((y * 33 + t * (width + 26)) % (width + 26)) - 26
    span(x, y, 20, 0x40758b)
  }
  for (let x = 0; x < width; x++) {
    const peak = 125 + 9 * Math.sin(x / 16 + 2 * a) + 4 * Math.cos(x / 5 + 6 * a)
    for (let y = Math.round(peak); y < height; y++) span(x, y, 1, 0x102338)
  }
  // Tiny survey plane with a vapor trail.
  const x = 88 + 32 * Math.sin(a),
    y = 58 + 7 * Math.sin(2 * a)
  for (let j = 25; j < 100; j++) {
    if ((j + Math.floor(t * 108)) % 9 < 6) span(x - j, y + 2 * Math.sin(j / 9 + 3 * a), 1, 0xbed8db)
  }
  for (let j = 0; j < 13; j++) {
    span(x - 7 - j, y - j, 8, 0x63e5b3)
    span(x - 7 - j, y + j, 8, 0x32b78f)
  }
  span(x - 23, y - 2, 35, 0xd3e7ed)
  span(x - 23, y - 1, 39, 0xffffff)
  span(x - 23, y, 40, 0xffffff)
  span(x - 20, y + 1, 36, 0xbedce9)
  span(x + 7, y - 2, 5, 0x173854)
  for (let j = 0; j < 6; j++) span(x - 21 - j, y - j, 5, 0xff8a59)
  return pixels
}
function ffmpeg(...args) {
  const r = spawnSync(process.env.VUEFI_FFMPEG || 'ffmpeg', ['-v', 'error', '-y', ...args], {
    stdio: ['ignore', 'inherit', 'inherit'],
    cwd: tmp
  })
  if (r.status !== 0) throw r.error ?? new Error('Cannot encode example media.')
}
function noise(samples, decay) {
  const data = Buffer.alloc(samples * 2)
  let prev = 0
  for (let i = 0; i < samples; i++) {
    prev = prev * 0.92 + (random() - 0.5) * 0.08
    const envelope = decay ? Math.exp((-12 * i) / samples) : 0.45 - 0.33 * Math.cos((tau * i) / samples)
    data.writeInt16LE(Math.round(prev * envelope * 24000), 2 * i)
  }
  return data
}
try {
  const poster = new PNG({ width, height })
  for (let i = 0; i < seconds * fps; i++) {
    const rgb = render(i)
    if (i === 0)
      for (let p = 0; p < width * height; p++)
        poster.data.writeUInt32BE(rgb.readUIntBE(3 * p, 3) * 256 + 255, p * 4)
  }
  writeFileSync(path.join(dir, 'dawn.png'), PNG.sync.write(poster))
  writeFileSync(path.join(tmp, 'video.rgb'), frames)
  writeFileSync(path.join(tmp, 'wind.raw'), noise(48000 * seconds, false))
  writeFileSync(path.join(tmp, 'switch.raw'), noise(4800, true))
  const raw = ['-f', 's16le', '-ar', '48000', '-ac', '1', '-i']
  ffmpeg(
    '-f',
    'rawvideo',
    '-s',
    `${width}x${height}`,
    '-pix_fmt',
    'rgb24',
    '-r',
    String(fps),
    '-i',
    'video.rgb',
    ...raw,
    'wind.raw',
    '-c:v',
    'libx264',
    '-threads',
    '1',
    '-crf',
    '20',
    '-pix_fmt',
    'yuv420p',
    '-c:a',
    'aac',
    '-b:a',
    '48k',
    path.join(dir, 'flight.mp4')
  )
  ffmpeg(...raw, 'switch.raw', path.join(dir, 'switch.wav'))
} finally {
  rmSync(tmp, { force: true, recursive: true })
}
