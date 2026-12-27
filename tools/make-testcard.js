// Regenerate the calibration movie and its separate stereo test signal.
// The packaged starter uses the original bytes and has no converter dependency.
import { spawnSync } from 'node:child_process'
import { writeFileSync, mkdtempSync, rmSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { tmpdir } from 'node:os'
import path from 'node:path'

const destination = fileURLToPath(new URL('../examples/testcard/', import.meta.url))
const tmp = mkdtempSync(path.join(tmpdir(), 'vuefi-testcard-'))
const w = 384,
  h = 216,
  rate = 24,
  seconds = 6,
  hz = 48000
const light = 0xf5f2e9,
  dark = 0x14191c,
  red = 0xff4b2b
const bars = [light, 0xffd041, 0x1acbd0, 0x24b876, 0xc96dc8, 0xee5647, 0x3164db, dark]
const pixels = Buffer.alloc(w * h * 3)
const movie = Buffer.alloc(pixels.length * seconds * rate)
const tau = 2 * Math.PI

function point(x, y, c) {
  if (x >= 0 && x < w && y >= 0 && y < h) {
    const i = 3 * (Math.floor(y) * w + Math.floor(x))
    pixels[i] = c >>> 16
    pixels[i + 1] = c >>> 8
    pixels[i + 2] = c
  }
}
function rect(x, y, width, height, c) {
  for (let j = 0; j < height; j++) for (let i = 0; i < width; i++) point(x + i, y + j, c)
}
function circle(x, y, r, c) {
  for (let j = -r; j <= r; j++)
    for (let i = -r; i <= r; i++) if (i * i + j * j <= r * r) point(x + i, y + j, c)
}
function render(n) {
  const tick = n % rate
  const blink = tick < 3
  const side = Math.floor(n / rate) % 2
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const edge = x < 12 || x >= w - 12 || y < 12 || y >= h - 12
      const grid = x % 24 === 0 || y % 24 === 12
      point(
        x,
        y,
        edge ? ((Math.floor(x / 12) + Math.floor(y / 12)) % 2 ? light : dark) : grid ? 0x505b5e : 0x313a3d
      )
    }
  // Eight broad fields and a ramp stay static so the moving sectors
  // expose chroma or tearing defects without making the whole screen flash.
  for (let i = 0; i < 8; i++) {
    rect(24 + 42 * i, 36, 42, 144, bars[i])
    rect(24 + 42 * i, 161, 42, 19, 0x010101 * Math.round((255 * (7 - i)) / 7))
  }
  circle(192, 108, 94, light)
  circle(192, 108, 92, dark)
  for (let i = 0; i < 48; i++) {
    const a = (tau * i) / 48
    const x = 192 + 85 * Math.sin(a),
      y = 108 - 85 * Math.cos(a)
    circle(x, y, i % 4 === 0 ? 2 : 1, light)
  }
  const angle = (tau * n) / (seconds * rate)
  for (let r = 1; r < 80; r++)
    circle(192 + r * Math.sin(angle), 108 - r * Math.cos(angle), r > 66 ? 3 : 2, red)
  circle(192 + 86 * Math.sin(angle), 108 - 86 * Math.cos(angle), 5, red)
  circle(192, 108, 48, light)
  circle(192, 108, 46, blink ? 0xffd041 : dark)
  for (let i = 0; i < 6; i++)
    rect(169 + i * 8, 95, 6, 26, Math.floor(n / rate) === i ? red : blink ? dark : light)
  for (let i = 0; i < 2; i++) {
    const x = 24 + i * 300,
      y = 85
    const on = blink && i === side
    const ink = on ? dark : light
    rect(x, y, 36, 46, on ? light : dark)
    rect(x + 10, y + 11, 4, 24, ink)
    if (!i) rect(x + 10, y + 31, 16, 4, ink)
    else {
      rect(x + 12, y + 11, 11, 4, ink)
      rect(x + 21, y + 13, 4, 10, ink)
      rect(x + 12, y + 21, 11, 4, ink)
      for (let j = 0; j < 12; j++) rect(x + 14 + j, y + 23 + j, 4, 1, ink)
    }
  }
  pixels.copy(movie, n * pixels.length)
}

// Integer PCM plus a short raised-cosine fade on every boundary.
function wave(duration, clicks) {
  const frames = duration * hz,
    data = Buffer.alloc(44 + frames * 4)
  data.write('RIFF', 0)
  data.writeUInt32LE(data.length - 8, 4)
  data.write('WAVEfmt ', 8)
  data.writeUInt32LE(16, 16)
  data.writeUInt16LE(1, 20)
  data.writeUInt16LE(2, 22)
  data.writeUInt32LE(hz, 24)
  data.writeUInt32LE(hz * 4, 28)
  data.writeUInt16LE(4, 32)
  data.writeUInt16LE(16, 34)
  data.write('data', 36)
  data.writeUInt32LE(frames * 4, 40)
  for (let i = 0; i < frames; i++) {
    const j = clicks ? i % hz : i
    const end = clicks ? hz / 8 : frames
    if (j >= end) continue
    const gain = 0.5 - 0.5 * Math.cos(Math.PI * Math.min(1, j / 240, (end - 1 - j) / 240))
    const sample = Math.round(5200 * Math.sin((tau * 600 * i) / hz) * gain)
    const right = Math.floor(i / hz) % 2
    data.writeInt16LE(clicks && right ? 0 : sample, 44 + 4 * i)
    data.writeInt16LE(clicks && !right ? 0 : sample, 46 + 4 * i)
  }
  return data
}

try {
  for (let i = 0; i < seconds * rate; i++) render(i)
  writeFileSync(path.join(tmp, 'frames.rgb'), movie)
  writeFileSync(path.join(tmp, 'clicks.wav'), wave(seconds, true))
  writeFileSync(path.join(destination, 'tone.wav'), wave(1.5, false))
  const rc = spawnSync(
    process.env.VUEFI_FFMPEG || 'ffmpeg',
    [
      '-v',
      'error',
      '-y',
      '-f',
      'rawvideo',
      '-pix_fmt',
      'rgb24',
      '-s',
      w + 'x' + h,
      '-r',
      String(rate),
      '-i',
      path.join(tmp, 'frames.rgb'),
      '-i',
      path.join(tmp, 'clicks.wav'),
      '-c:v',
      'libx264',
      '-threads',
      '1',
      '-pix_fmt',
      'yuv420p',
      '-crf',
      '15',
      '-profile:v',
      'baseline',
      '-refs',
      '2',
      '-g',
      String(rate / 2),
      '-c:a',
      'aac',
      '-b:a',
      '160k',
      '-aac_pns',
      '0',
      '-movflags',
      '+faststart',
      path.join(destination, 'card.mp4')
    ],
    { stdio: ['ignore', 'pipe', 'pipe'], timeout: 60000 }
  )
  if (rc.error || rc.status !== 0) throw rc.error || new Error(rc.stderr.toString())
} finally {
  rmSync(tmp, { force: true, recursive: true })
}
