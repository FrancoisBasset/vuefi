// Stream larger conversions through FFmpeg's MP4 muxer. Only progress
// records and errors cross the process boundary. Neither movie is buffered
// in the Node process. The player decodes H.264 and AAC inside the EFI.
import fs from 'node:fs/promises'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createInterface } from 'node:readline'
import { extent, writePayload } from './extent.js'
import { videoLimit, partSize, partSuffix, manifest } from './parts.js'
import { movieSeconds } from './profile.js'

// Do not reuse movies encoded before both tracks were anchored at time zero.
const conversionVersion = 2

async function localFolder(dir) {
  try {
    await fs.mkdir(dir, { mode: 0o700 })
  } catch (e) {
    if (e.code !== 'EEXIST' || !(await fs.lstat(dir)).isDirectory())
      throw new Error('Expected a local media cache directory at ' + dir)
  }
  return dir
}
async function identity(file) {
  const { size, mtimeNs, ctimeNs, dev, ino } = await fs.stat(file, { bigint: true })
  return [size, mtimeNs, ctimeNs, dev, ino].join('.')
}

async function encode(input, file, media, stage) {
  const { fps, width, height, duration, audio } = media
  // Match aresample:first_pts=0 below. If audio starts first, hold the
  // first picture until its timestamp. A plain PTS reset would shift every
  // following picture, and an empty MP4 edit is unsupported by the player.
  const filter = `scale=${width}:${height}:flags=lanczos,setsar=1,fps=${fps}:start_time=0,format=yuv420p`
  const args = [
    '-nostdin',
    '-xerror',
    '-nostats',
    '-progress',
    'pipe:1',
    '-filter_threads',
    '1',
    ...input,
    '-map',
    '0:v:0',
    ...(audio ? ['-map', '0:a:0'] : []),
    '-map_chapters',
    '-1',
    '-map_metadata',
    '-1',
    '-vf',
    filter,
    '-c:v',
    'libx264',
    '-preset',
    'veryfast',
    '-threads',
    '2',
    '-profile:v',
    'baseline',
    '-bf',
    '0',
    '-refs',
    '2',
    '-g',
    String(2 * fps),
    '-crf',
    '20',
    '-pix_fmt',
    'yuv420p',
    ...(audio
      ? [
          '-af',
          'aresample=48000:async=1:first_pts=0',
          '-c:a',
          'aac',
          '-profile:a',
          'aac_low',
          '-ac',
          '2',
          '-ar',
          '48000',
          '-b:a',
          '128k'
        ]
      : []),
    '-movflags',
    '+faststart',
    '-t',
    String(movieSeconds + 1),
    '-f',
    'mp4',
    file
  ]
  const child = spawn(process.env.VUEFI_FFMPEG || 'ffmpeg', args, {
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true
  })
  let error = '',
    reported = -1
  const lines = createInterface({ input: child.stdout })
  lines.on('line', (line) => {
    if (!line.startsWith('out_time_us=')) return
    const elapsed = Number(line.slice(12)) / 1e6
    if (!Number.isFinite(elapsed)) return
    const percent = duration ? Math.min(99, Math.floor((elapsed / duration) * 100)) : Math.floor(elapsed)
    if (percent > reported) {
      reported = percent
      stage(`Encoding H.264 · ${width}×${height} · ${percent}${duration ? '%' : ' s'}`)
    }
  })
  child.stderr.on('data', (data) => {
    if (error.length < 500) error += data.toString().slice(0, 500)
  })
  await new Promise((resolve, reject) => {
    child.once('error', (e) => reject(new Error('Install FFmpeg with libx264 and AAC support. ' + e.message)))
    child.once('close', (code, signal) =>
      code === 0 ? resolve() : reject(new Error('Cannot prepare MP4. ' + (error.trim() || signal || code)))
    )
  })
}

export async function encodeMovie(source, media, stage = () => {}) {
  const parent = await localFolder(path.join(path.dirname(source), '.vuefi'))
  const dir = await localFolder(path.join(parent, 'films'))
  const before = await identity(source)
  const key = createHash('sha256')
    .update(
      JSON.stringify([
        conversionVersion,
        source,
        before,
        media.width,
        media.height,
        media.fps,
        process.env.VUEFI_FFMPEG
      ])
    )
    .digest('hex')
  const file = path.join(dir, key + '.mp4')
  const existing = await fs.lstat(file).catch((e) => {
    if (e.code !== 'ENOENT') throw e
  })
  if (existing) {
    if (!existing.isFile() || !existing.size || existing.size > videoLimit)
      throw new Error('Invalid conversion cache entry. Remove ' + file + ' and retry.')
    stage('Reusing H.264 · ' + path.basename(source))
    return { file, size: existing.size }
  }
  const tmp = await fs.mkdtemp(path.join(dir, '.work-'))
  try {
    const movie = path.join(tmp, 'video.mp4')
    stage('Encoding H.264 · ' + path.basename(source))
    await encode(media.input, movie, media, stage)
    if ((await identity(source)) !== before)
      throw new Error('Source changed during conversion. Retry after saving.')
    const { size } = await fs.stat(movie)
    if (!size || size > videoLimit)
      throw new Error('The prepared movie exceeds 128 GiB. Lower quality or fps.')
    await fs.rename(movie, file)
    return { file, size }
  } finally {
    await fs.rm(tmp, { recursive: true, force: true })
  }
}

// A standalone conversion never overwrites an existing movie, manifest
// or part. Publish the descriptor last, after all byte ranges are complete.
export async function exportMovie(file, source, size, split = false) {
  const stat = await fs.stat(file)
  if (stat.size !== size) throw new Error('Movie changed before export.')
  const base = path.join(path.dirname(source), path.parse(source).name + '.vuefi')
  if (!split && size <= 0xffffffff) {
    const target = base + '.mp4'
    await writePayload(target, extent(file, stat))
    return target
  }
  const descriptor = manifest(size)
  const saved = []
  try {
    for (let start = 0, i = 0; start < size; start += partSize, i++) {
      const target = base + '.' + partSuffix(i)
      await writePayload(target, extent(file, stat, start, Math.min(partSize, size - start)))
      saved.push(target)
    }
    const manifestFile = base + '.vfs'
    await writePayload(manifestFile, descriptor)
    return manifestFile
  } catch (e) {
    for (const entry of saved) await fs.unlink(entry).catch(() => {})
    throw e
  }
}
