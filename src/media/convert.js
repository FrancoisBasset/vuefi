// The only codec dependency runs on the build host. The EFI contains indexed
// RGB565 frames and stereo PCM. Never invoke a shell or open a remote playlist.
import { spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { profile, videoSize, streamLead, timeLimit } from './profile.js'

export const formats = new Map(
  Object.entries({
    '.mp4': 'mov',
    '.mov': 'mov',
    '.m4v': 'mov',
    '.webm': 'matroska',
    '.mkv': 'matroska',
    '.avi': 'avi',
    '.gif': 'gif',
    '.wav': 'wav',
    '.mp3': 'mp3',
    '.aac': 'aac',
    '.m4a': 'mov',
    '.ogg': 'ogg',
    '.oga': 'ogg',
    '.ogv': 'ogg',
    '.opus': 'ogg',
    '.flac': 'flac'
  })
)
const limit = 48 * 1024 * 1024
const totalLimit = 256 * 1024 * 1024
const autoLimit = 16 * 1024 * 1024
const env = { ...process.env, AV_LOG_FORCE_NOCOLOR: '1' }
const common = ['-v', 'error', '-protocol_whitelist', 'file', '-threads', '1']
function toolError(tool, error) {
  return error?.code === 'ENOENT'
    ? `${tool} is required for this asset. Install FFmpeg with ffprobe or set VUEFI_FFMPEG and VUEFI_FFPROBE.`
    : `${tool} failed. ${error?.message || 'Check the media file.'}`
}
export function identify(filename, video, options = {}) {
  const { quality, fps } = profile(options)
  const format = formats.get(path.extname(filename).toLowerCase())
  if (!format)
    throw new Error('Use a local MP4, MOV, WebM, AVI, MKV, GIF, Ogg, WAV, FLAC, AAC or MP3 source.')
  if (fs.statSync(filename).size > 256 * 1024 * 1024) throw new Error('Use local media up to 256 MiB.')
  const input = [...common, '-f', format, '-i', filename]
  const probe = spawnSync(
    process.env.VUEFI_FFPROBE || 'ffprobe',
    [
      ...input,
      '-show_entries',
      'stream=codec_type,width,height,duration,start_time,sample_aspect_ratio:stream_side_data=rotation:stream_tags=rotate:format=duration',
      '-of',
      'json'
    ],
    {
      stdio: ['ignore', 'pipe', 'pipe'],
      encoding: 'utf8',
      timeout: 15000,
      maxBuffer: 16384,
      env,
      windowsHide: true
    }
  )
  if (probe.error) throw new Error(toolError('ffprobe', probe.error))
  if (probe.status !== 0) throw new Error('Cannot read this media. ' + probe.stderr.trim().slice(0, 320))
  const info = JSON.parse(probe.stdout)
  const sound = info.streams.find((s) => s.codec_type === 'audio')
  const audio = !!sound
  const seconds = Number(sound?.duration)
  // MP4 carries a presentation duration in addition to the size of the
  // last AAC block. FFmpeg versions differ on trimming its trailing padding.
  const audioSamples = format === 'mov' && seconds > 0 ? Math.round(seconds * 48000) : 0
  const film = video && info.streams.find((s) => s.codec_type === 'video')
  if (video === 'auto') video = !!film
  if (video ? !film : !audio)
    throw new Error(video ? 'No video stream in this file.' : 'No audio stream in this file.')
  if (Number(info.format?.duration) > timeLimit)
    throw new Error(`Media duration exceeds ${timeLimit} seconds. Use a shorter clip.`)
  if (!film && (options.quality !== undefined || options.fps !== undefined))
    throw new Error('Use quality and fps only with a video source.')
  const { width, height } = film ? videoSize(film, quality) : { width: 0, height: 0 }
  const { audioLead, videoLead } = streamLead(film, sound, fps)
  // Some codecs (notably Theora) omit identical trailing frames. The
  // stream's presentation duration still includes that final held image.
  const videoFrames =
    film && Number(film.duration) > 0 ? Math.round(Number(film.duration) * fps) + videoLead : 0
  if (videoFrames > fps * timeLimit) throw new Error('Video duration exceeds 240 seconds.')
  return { input, width, height, audio, audioSamples, fps, videoFrames, audioLead, videoLead }
}

// PackBits-style words. The high bit selects a run, the low 15 bits are
// a nonzero pixel count. No inter-frame dependency, including after seek.
export function encodeFrame(rgb) {
  const count = rgb.length / 3,
    colors = new Uint16Array(count)
  for (let i = 0, p = 0; i < count; i++, p += 3)
    colors[i] = ((rgb[p] & 248) << 8) | ((rgb[p + 1] & 252) << 3) | (rgb[p + 2] >> 3)
  const out = Buffer.allocUnsafe(count * 3 + 8)
  let pos = 0,
    start = 0,
    i = 0
  function word(value) {
    out.writeUInt16LE(value, pos)
    pos += 2
  }
  function flush() {
    if (i === start) return
    word(i - start)
    while (start < i) word(colors[start++])
  }
  while (i < count) {
    let n = 1
    while (n < 32767 && i + n < count && colors[i + n] === colors[i]) n++
    if (n >= 3) {
      flush()
      word(0x8000 | n)
      word(colors[i])
      start = i += n
    } else {
      ++i
      if (i - start === 32767) flush()
    }
  }
  flush()
  return Buffer.from(out.subarray(0, pos))
}

async function decode(input, args, accept) {
  const proc = spawn(
    process.env.VUEFI_FFMPEG || 'ffmpeg',
    ['-nostdin', '-xerror', ...input, '-t', String(timeLimit + 1), ...args, 'pipe:1'],
    { env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true }
  )
  let error = '',
    failure
  const stop = (e) => {
    failure = e
    proc.kill('SIGKILL')
  }
  const timeout = setTimeout(
    () => stop(new Error('Media conversion exceeded 90 s. Try a shorter clip.')),
    90000
  )
  try {
    await new Promise((resolve, reject) => {
      proc.stderr.on('data', (b) => {
        if (error.length < 500) error += b.toString().slice(0, 500)
      })
      proc.stdout.on('data', (b) => {
        if (!failure)
          try {
            accept(b)
          } catch (e) {
            stop(e)
          }
      })
      proc.on('error', (e) => reject(new Error(toolError('ffmpeg', e))))
      proc.on('close', (code) =>
        failure
          ? reject(failure)
          : code !== 0
            ? reject(new Error('Cannot decode media. ' + error.trim()))
            : resolve()
      )
    })
  } finally {
    clearTimeout(timeout)
  }
}

export async function convert(media, remaining = limit, max = limit) {
  const { input, width, height, audio, fps } = media
  const chunks = [],
    offsets = []
  let size = 0,
    samples = 0
  function add(data) {
    size += data.length
    if (size > Math.min(max, remaining))
      throw new Error(
        max === limit
          ? 'Embedded media exceeds 48 MiB per application. Use storage="external" or shorten the clip.'
          : 'Converted media exceeds 256 MiB per application. Shorten the clip or reduce its dimensions.'
      )
    chunks.push(data)
  }
  if (audio) {
    if (media.audioLead) add(Buffer.alloc(media.audioLead * 4))
    const trim = media.audioSamples ? ['-af', `aresample=48000,atrim=end_sample=${media.audioSamples}`] : []
    await decode(input, ['-map', '0:a:0', ...trim, '-ac', '2', '-ar', '48000', '-f', 's16le'], add)
    samples = size / 4
    if (samples <= (media.audioLead || 0) || !Number.isInteger(samples) || samples > 48000 * timeLimit)
      throw new Error('Invalid or overlong audio stream.')
  }
  if (width) {
    const frame = Buffer.alloc(width * height * 3)
    let used = 0,
      last
    if (media.videoLead) {
      // A black opening uses one packed frame, however long the gap.
      last = encodeFrame(frame)
      for (let i = 0; i < media.videoLead; i++) offsets.push(size)
      add(last)
    }
    await decode(
      input,
      [
        '-map',
        '0:v:0',
        '-vf',
        `setpts=PTS-STARTPTS,fps=${fps}:round=near:eof_action=pass,scale=${width}:${height}:flags=bilinear,setsar=1`,
        '-threads',
        '1',
        '-pix_fmt',
        'rgb24',
        '-f',
        'rawvideo'
      ],
      (chunk) => {
        let p = 0
        while (p < chunk.length) {
          const n = Math.min(frame.length - used, chunk.length - p)
          chunk.copy(frame, used, p, p + n)
          p += n
          used += n
          if (used === frame.length) {
            if (offsets.length >= fps * timeLimit) throw new Error('Video duration exceeds 240 seconds.')
            const encoded = encodeFrame(frame)
            if (last?.equals(encoded)) offsets.push(offsets.at(-1))
            else {
              offsets.push(size)
              add(encoded)
              last = encoded
            }
            used = 0
          }
        }
      }
    )
    if (used || offsets.length <= (media.videoLead || 0))
      throw new Error('The video contains no complete frames.')
    while (offsets.length < media.videoFrames) offsets.push(offsets.at(-1))
  }
  const duration = Math.max(Math.ceil(samples / 48), Math.ceil((offsets.length * 1000) / fps))
  return { data: Buffer.concat(chunks, size), offsets, samples, duration }
}

// VFM1 is deliberately seekable. Each distinct image is independently
// compressed. The 32-byte header and frame directory precede the payload,
// so even a long video needs only one small initial read in the firmware.
export function packMedia(media, clip) {
  const { width, height, fps } = media
  const { offsets, data, samples, duration } = clip
  const head = Buffer.alloc(32 + 4 * offsets.length)
  head.write('VFM1')
  const values = [data.length, width, height, fps, offsets.length, samples, duration, ...offsets]
  values.forEach((value, i) => head.writeUInt32LE(value, 4 + 4 * i))
  return Buffer.concat([head, data])
}
function assetName(file, data) {
  const base =
    path
      .parse(file)
      .name.replace(/[^A-Za-z0-9_]/g, '_')
      .toUpperCase()
      .slice(0, 8) || 'MEDIA'
  const hash = createHash('sha256').update(data).digest('hex').slice(0, 16).toUpperCase()
  return base + '_' + hash + '.VFM'
}

export async function embedMedia(clips, dir, stage, storage, preview, attachments) {
  let header = '',
    embedded = 0,
    remaining = totalLimit
  const external = new Map()
  for (const [name, { file, id, size }] of attachments) {
    if (size > remaining) throw new Error('Attachments and media exceed 256 MiB per application.')
    const data = await fs.promises.readFile(file)
    if (data.length !== size) throw new Error('An attachment changed during the build. Retry after saving.')
    remaining -= size
    external.set(name, { name, data, id, location: `L"\\\\EFI\\\\${name}"` })
    if (preview) await fs.promises.writeFile(path.join(dir, id + '.bin'), data)
  }
  // Explicitly embedded resources take precedence over automatic placements.
  const mode = (item) => storage || item.storage
  const order = [...clips.values()].sort(
    (a, b) => Number(mode(b) === 'embedded') - Number(mode(a) === 'embedded')
  )
  for (const media of order) {
    const { id, file, width, height, fps } = media
    stage('Preparing ' + path.basename(file))
    let clip
    const placement = mode(media)
    const required = placement === 'embedded'
    try {
      clip = await convert(
        media,
        required ? Math.min(remaining, limit - embedded) : remaining,
        required ? limit : totalLimit
      )
    } catch (e) {
      media.fail(e.message)
    }
    const { data, offsets, samples, duration } = clip
    remaining -= data.length
    if (placement === 'external' || (placement === 'auto' && embedded + data.length > autoLimit)) {
      const packed = packMedia(media, clip)
      const name = assetName(file, packed)
      const location = `L"\\\\EFI\\\\${name}"`
      if (external.has(name) && !external.get(name).data.equals(packed))
        media.fail('Another attachment already uses ' + name)
      if (!external.has(name)) {
        external.set(name, { name, data: packed, id, location })
        if (preview) await fs.promises.writeFile(path.join(dir, id + '.bin'), packed)
      }
      external.get(name).media = true
      header += `static const Clip ${id} = { .path=${location} };\n`
      continue
    }
    embedded += data.length
    await fs.promises.writeFile(path.join(dir, id + '.bin'), data)
    header += `
_Alignas(4) static const u8 ${id}_data[] = {
#embed "${id}.bin"
};
static const u32 ${id}_offsets[] = { ${offsets.join(',') || 0} };
static const Clip ${id} = { ${id}_data, sizeof(${id}_data), ${id}_offsets, ${width}, ${height}, ${fps}, ${offsets.length}, ${samples}, ${duration} };
`
  }
  if (preview) {
    const items = [...external.values()]
    header += '#if USE_PACKAGED\n'
    for (const { id } of items) header += `static const u8 ${id}_vfm[] = {\n#embed "${id}.bin"\n};\n`
    header += 'static const Packaged packaged[] = {\n'
    for (const { id, location } of items) header += `{${location},${id}_vfm,sizeof(${id}_vfm)},\n`
    header += '{0}};\n#endif\n'
  }
  return { header, external }
}

// For media selected from the firmware at run time, with no known source
// at link time. Never overwrite an earlier conversion or follow a target link.
export async function makeMedia(name, options) {
  const file = path.resolve(name)
  if (!(await fs.promises.stat(file)).isFile()) throw new Error('Choose a local video or audio file.')
  const ext = path.extname(file).toLowerCase()
  const media = identify(
    file,
    ['.wav', '.mp3', '.aac', '.m4a', '.ogg', '.oga', '.opus', '.flac'].includes(ext) ? false : 'auto',
    options
  )
  const clip = await convert(media, totalLimit, totalLimit)
  const target = path.join(path.dirname(file), path.parse(file).name + '.vfm')
  const buffer = packMedia(media, clip)
  try {
    await fs.promises.writeFile(target, buffer, { flag: 'wx' })
  } catch (e) {
    if (e.code === 'EEXIST')
      throw new Error('File already exists. Choose a different source name for ' + target)
    throw e
  }
  return target
}
