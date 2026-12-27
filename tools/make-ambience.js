// Three looping, synthetic environmental effects. No recorded material.
// Rebuild with node tools/make-ambience.js and FFmpeg with libvorbis.
import { spawnSync } from 'node:child_process'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const rate = 24000,
  frames = rate * 8,
  tau = 2 * Math.PI
let seed = 56937
function random() {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
  return seed / 4294967296
}

function channel(name, side) {
  const out = new Float64Array(frames)
  let low = 0,
    mid = 0,
    bass = 0
  for (let i = 0; i < frames; i++) {
    const t = i / rate,
      a = (t * tau) / 8 + side * 0.18
    const noise = random() * 2 - 1
    low += 0.032 * (noise - low)
    bass += 0.008 * (noise - bass)
    mid += 0.36 * (noise - mid)
    if (name === 'rain') {
      // Continuous demo station. Eight 24 ms frames form a 3072-byte block.
      const target = fileURLToPath(new URL('../src/dev/rain.mp3', import.meta.url))
      const encode = spawnSync(process.env.VUEFI_FFMPEG || 'ffmpeg', [
        '-nostdin',
        '-v',
        'error',
        '-y',
        '-i',
        output,
        '-ac',
        '2',
        '-ar',
        '48000',
        '-codec:a',
        'libmp3lame',
        '-b:a',
        '128k',
        '-write_xing',
        '0',
        '-id3v2_version',
        '0',
        target
      ])
      if (encode.error || encode.status !== 0) throw encode.error || new Error(encode.stderr.toString())
    }
    if (name === 'coast') {
      const swell = Math.pow(0.5 + 0.5 * Math.sin(2 * a + 0.42 * Math.cos(3 * a)), 2)
      out[i] = (low * 0.6 + bass * 1.25) * (0.6 + swell) + mid * (0.025 + swell * 0.34)
    } else if (name === 'rain') out[i] = 0.11 * (mid - low) + 0.03 * noise + 0.15 * low
    else {
      const flow = 0.5 + 0.3 * Math.sin(a) + 0.2 * Math.cos(4 * a)
      out[i] =
        0.14 * low +
        (0.8 + flow) * bass +
        0.065 * Math.sin(t * tau * 74 + 1.6 * Math.cos(2 * a)) +
        0.018 * mid
    }
  }
  if (name === 'rain')
    for (let k = 0; k < 680; k++) {
      const at = Math.floor(random() * frames)
      const hz = 410 + random() * 3040
      const level = 0.05 + Math.pow(random(), 3) * 0.51
      for (let i = 0; i < 720; i++) {
        const v = i / 720
        out[(at + i) % frames] +=
          level * Math.exp(-10 * v) * Math.sin(((tau * hz * i) / rate) * (1 + 0.8 * v))
      }
    }
  for (let i = 0; i < frames; i++) out[i] *= Math.min(1, i / 420, (frames - i - 1) / 420)
  return out
}
const tmp = mkdtempSync(path.join(tmpdir(), 'vuefi-ambience-'))
const raw = path.join(tmp, 'sound.pcm')
try {
  for (const name of ['rain', 'coast', 'cabin']) {
    const left = channel(name, 0),
      right = channel(name, 1)
    const pcm = Buffer.alloc(frames * 4)
    for (let i = 0; i < frames; i++) {
      pcm.writeInt16LE(Math.round(28600 * Math.tanh(left[i] * 1.3)), 4 * i)
      pcm.writeInt16LE(Math.round(28600 * Math.tanh(right[i] * 1.3)), 4 * i + 2)
    }
    const output = fileURLToPath(new URL(`../examples/audio/${name}.ogg`, import.meta.url))
    writeFileSync(raw, pcm)
    const result = spawnSync(
      process.env.VUEFI_FFMPEG || 'ffmpeg',
      [
        '-nostdin',
        '-v',
        'error',
        '-y',
        '-f',
        's16le',
        '-ar',
        String(rate),
        '-ac',
        '2',
        '-i',
        raw,
        '-fflags',
        '+bitexact',
        '-flags:a',
        '+bitexact',
        '-c:a',
        'libvorbis',
        '-q:a',
        '3',
        output
      ],
      { stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8', timeout: 30000 }
    )
    if (result.error || result.status !== 0) throw result.error || new Error(result.stderr)
    if (name === 'coast') {
      // Include a small, uncompressed sample for the native disk reader.
      const wav = fileURLToPath(new URL('../examples/library/tide.wav', import.meta.url))
      const convert = spawnSync(
        process.env.VUEFI_FFMPEG || 'ffmpeg',
        [
          '-nostdin',
          '-v',
          'error',
          '-y',
          '-f',
          's16le',
          '-ar',
          String(rate),
          '-ac',
          '2',
          '-i',
          raw,
          '-fflags',
          '+bitexact',
          '-ac',
          '1',
          '-ar',
          '12000',
          '-c:a',
          'pcm_u8',
          wav
        ],
        { stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8', timeout: 30000 }
      )
      if (convert.error || convert.status !== 0) throw convert.error || new Error(convert.stderr)
    }
  }
} finally {
  rmSync(tmp, { force: true, recursive: true })
}
