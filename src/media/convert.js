// The src pipeline converts to indexed video frames and stereo PCM on
// the build host. Never invoke a shell or open a remote playlist.
import { spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { profile, videoSize, streamLead, timeLimit, movieSeconds } from './profile.js'
import { frameEncoder, frameTypes } from './frames.js'
import { planMovie, videoLimit } from './parts.js'
import { encodeMovie, exportMovie } from './film.js'
import { sameData } from './extent.js'
import { jpegFrames } from './jpeg.js'
export { encodeFrame } from './frames.js'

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
  const { quality, fps, compression } = profile(options)
  const format = formats.get(path.extname(filename).toLowerCase())
  if (!format)
    throw new Error('Use a local MP4, MOV, WebM, AVI, MKV, GIF, Ogg, WAV, FLAC, AAC or MP3 source.')
  const sourceSize = fs.statSync(filename).size
  if (sourceSize > videoLimit) throw new Error('Use a video up to 128 GiB.')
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
  const duration = Math.max(
    ...[info.format?.duration, film?.duration, sound?.duration].map((d) => Number(d) || 0)
  )
  if (!film && (duration > timeLimit || sourceSize > totalLimit))
    throw new Error('Use audio up to 256 MiB and 240 seconds.')
  if (duration > movieSeconds) throw new Error('Use video up to six hours.')
  if (
    !film &&
    (options.quality !== undefined || options.fps !== undefined || options.compression !== undefined)
  )
    throw new Error('Use quality, fps and compression only with a video source.')
  const { width, height } = film ? videoSize(film, quality) : { width: 0, height: 0 }
  const projected = duration * (width * height * fps * 2 + (audio ? 192000 : 0))
  if (
    film &&
    (compression === 'h264' ||
      duration > timeLimit ||
      sourceSize > totalLimit ||
      quality === 'fullhd' ||
      (projected > totalLimit && compression === 'adaptive' && !options.legacy))
  ) {
    if (options.legacy) throw new Error('This movie is too large for VFM1. Remove --vfm1.')
    if (compression === 'jpeg')
      throw new Error('For large videos use compression="h264" or automatic conversion.')
    return {
      input,
      width: Math.max(2, width & ~1),
      height: Math.max(2, height & ~1),
      audio,
      fps,
      duration,
      compression: 'h264',
      movie: true
    }
  }
  const { audioLead, videoLead } = streamLead(film, sound, fps)
  // Some codecs (notably Theora) omit identical trailing frames. The
  // stream's presentation duration still includes that final held image.
  const videoFrames =
    film && Number(film.duration) > 0 ? Math.round(Number(film.duration) * fps) + videoLead : 0
  if (videoFrames > fps * timeLimit) throw new Error('Video duration exceeds 240 seconds.')
  return { input, width, height, audio, audioSamples, fps, videoFrames, audioLead, videoLead, compression }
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

async function encodeJPEG(media, layout, save) {
  const { width, height, input } = media
  const stream = jpegFrames(width * height * 3 + 4096, save)
  const lead = media.videoLead ? ',tpad=start=' + media.videoLead + ':start_mode=add:color=black' : ''
  await decode(
    input,
    [
      '-map',
      '0:v:0',
      '-vf',
      layout + lead,
      '-threads',
      '1',
      '-c:v',
      'mjpeg',
      '-pix_fmt',
      'yuvj420p',
      '-q:v',
      '3',
      '-f',
      'image2pipe'
    ],
    stream.write
  )
  stream.end()
}

function checkBudget(size, remaining, max, jpeg, width) {
  if (size > Math.min(max, remaining))
    throw new Error(
      max === limit
        ? 'Embedded media exceeds 48 MiB per application. Use storage="external" or shorten the clip.'
        : 'Converted media exceeds 256 MiB per application. Shorten the clip or reduce its dimensions.' +
            (jpeg || !width ? '' : ' Try compression="jpeg" for detailed video.')
    )
}
export async function convert(media, remaining = limit, max = limit) {
  const { input, width, height, audio, fps } = media
  const jpeg = width > 0 && media.compression === 'jpeg'
  if (jpeg && media.legacy) throw new Error('JPEG video requires VFM3. Remove --vfm1.')
  const chunks = [],
    offsets = []
  let extended = false
  let size = 0,
    samples = 0
  function add(data) {
    size += data.length
    checkBudget(size, remaining, max, jpeg, width)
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
  const layout = `setpts=PTS-STARTPTS,fps=${fps}:round=near:eof_action=pass,scale=${width}:${height}:flags=bilinear,setsar=1`
  if (jpeg) {
    let previous
    await encodeJPEG(media, layout, (frame) => {
      if (offsets.length >= fps * timeLimit) throw new Error('Video duration exceeds 240 seconds.')
      if (previous?.equals(frame)) offsets.push(offsets.at(-1))
      else {
        offsets.push(size)
        const aligned = Buffer.alloc(frame.length + (frame.length & 1))
        frame.copy(aligned)
        previous = aligned.subarray(0, frame.length)
        add(aligned)
      }
    })
  } else if (width) {
    const frame = Buffer.alloc(width * height * 3)
    let used = 0
    const encode = frameEncoder(width * height, media.legacy)
    if (media.videoLead) {
      // A black opening uses one packed frame, however long the gap.
      const last = encode(frame)
      extended = last.type !== frameTypes.plain
      for (let i = 0; i < media.videoLead; i++) offsets.push(size)
      add(last.data)
    }
    await decode(
      input,
      ['-map', '0:v:0', '-vf', layout, '-threads', '1', '-pix_fmt', 'rgb24', '-f', 'rawvideo'],
      (chunk) => {
        let p = 0
        while (p < chunk.length) {
          const n = Math.min(frame.length - used, chunk.length - p)
          chunk.copy(frame, used, p, p + n)
          p += n
          used += n
          if (used === frame.length) {
            if (offsets.length >= fps * timeLimit) throw new Error('Video duration exceeds 240 seconds.')
            const encoded = encode(frame)
            if (!encoded) offsets.push(offsets.at(-1))
            else {
              // The index occupies whole words. Use its low bit to mark
              // a patch without expanding the directory.
              if (encoded.type !== frameTypes.plain) extended = true
              offsets.push(size + Number(encoded.type === frameTypes.temporal))
              add(encoded.data)
            }
            used = 0
          }
        }
      }
    )
    if (used) throw new Error('The video contains no complete frames.')
  }
  if (width) {
    if (offsets.length <= (media.videoLead || 0)) throw new Error('The video contains no complete frames.')
    while (offsets.length < media.videoFrames) offsets.push(offsets.at(-1))
  }
  const duration = Math.max(Math.ceil(samples / 48), Math.ceil((offsets.length * 1000) / fps))
  return { data: Buffer.concat(chunks, size), offsets, samples, duration, extended, jpeg }
}

function version(clip) {
  return clip.jpeg ? 3 : clip.extended ? 2 : 1
}

// All versions use a 32-byte header, PCM and a directory of byte positions.
// A VFM1 clip is still emitted when no extended commands were selected.
export function packMedia(media, clip) {
  const { width, height, fps } = media
  const { offsets, data, samples, duration } = clip
  const head = Buffer.alloc(32 + 4 * offsets.length)
  head.write('VFM' + version(clip))
  const values = [data.length, width, height, fps, offsets.length, samples, duration, ...offsets]
  values.forEach((value, i) => head.writeUInt32LE(value, 4 + 4 * i))
  return Buffer.concat([head, data])
}
function assetName(file, data, extension = 'vfm') {
  const base =
    path
      .parse(file)
      .name.replace(/[^A-Za-z0-9_]/g, '_')
      .toUpperCase()
      .slice(0, 8) || 'MEDIA'
  const hash = createHash('sha256').update(data).digest('hex').slice(0, 16).toUpperCase()
  return base + '_' + hash + '.' + extension.toUpperCase()
}

// A pair of percentages per time bin, before player gain. Include silent
// portions of longer pictures so a waveform and playhead share one axis.
export function peakIndex({ data, samples, offsets }, fps) {
  const span = Math.max(samples, offsets.length ? Math.ceil((offsets.length * 48000) / fps) : 0)
  const bins = Math.min(4096, span)
  const pairs = Buffer.alloc(bins * 2)
  for (let bin = 0, pos = 0; bin < bins; bin++) {
    const end = Math.min(samples, Math.ceil(((bin + 1) * span) / bins))
    let l = 0,
      r = 0
    for (; pos < end; pos++) {
      l = Math.max(l, Math.abs(data.readInt16LE(pos * 4)))
      r = Math.max(r, Math.abs(data.readInt16LE(pos * 4 + 2)))
    }
    pairs[bin * 2] = Math.round((l * 100) / 32768)
    pairs[bin * 2 + 1] = Math.round((r * 100) / 32768)
  }
  return pairs
}

export async function embedMedia(clips, dir, stage, storage, preview, attachments, cache) {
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
  const placementFor = (item) => storage || item.storage
  const order = [...clips.values()].sort(
    (a, b) => Number(placementFor(b) === 'embedded') - Number(placementFor(a) === 'embedded')
  )
  for (const media of order) {
    const { id, width, height, fps } = media
    let file = media.file
    if (media.movie) {
      if (placementFor(media) === 'embedded')
        media.fail('Long movies are read from disk. Use storage="external".')
      if (media.peaks) media.fail('peakAt() needs a VFM waveform. Use a short clip or remove the waveform.')
      try {
        const prepared = await encodeMovie(file, media, stage)
        file = prepared.file
        media.prepared = {
          ...prepared,
          fail: media.fail,
          id,
          video: true,
          ext: 'mp4',
          ranged: true,
          converted: true
        }
        media.size = prepared.size
        media.ranged = true
        media.ext = 'mp4'
      } catch (e) {
        media.fail(e.message)
      }
    }
    if (media.direct || media.movie) {
      if (!media.movie) stage('Keeping ' + path.basename(file))
      const mode = placementFor(media)
      if (media.ranged && mode !== 'embedded') {
        const plan = await planMovie(file, media.ext, media.size, preview, media.file)
        const location = `L"\\\\EFI\\\\${plan.name}"`
        for (const { name, data } of plan.entries) {
          const previous = external.get(name)
          if (previous && !sameData(previous.data, data))
            media.fail('Another attachment already uses ' + name)
          if (!previous)
            external.set(name, {
              name,
              data,
              id,
              location,
              media: true,
              range: preview ? plan.whole : undefined
            })
        }
        media.digest = plan.digest
        header += `static const Clip ${id} = { .path=${location} };\n`
        continue
      }
      if (mode === 'embedded' && media.size > limit)
        media.fail('Embedded media exceed 48 MiB. Use storage="external".')
      if (media.size > remaining) media.fail('Attachments and media exceed 256 MiB per application.')
      const data = await fs.promises.readFile(file)
      if (data.length !== media.size) media.fail('Media changed during the build. Retry after saving.')
      remaining -= data.length
      const deliver = mode === 'external' || (mode === 'auto' && embedded + data.length > autoLimit)
      const name = assetName(file, data, media.ext)
      const location = `L"\\\\EFI\\\\${name}"`
      if (cache) media.digest = createHash('sha256').update(data).digest('hex')
      if (deliver) {
        const previous = external.get(name)
        if (previous && !sameData(previous.data, data)) media.fail('Another attachment already uses ' + name)
        if (!previous) external.set(name, { name, data, id, location, media: true })
      } else {
        embedded += data.length
        if (embedded > limit) media.fail('Embedded media exceed 48 MiB. Use storage="external".')
      }
      // Verify these exact bytes from the temporary directory. The
      // preview reads external files through its packaged volume.
      await fs.promises.writeFile(path.join(dir, id + '.bin'), data)
      const onDisk = `static const Clip ${id} = { .path=${location} };\n`
      if (deliver) header += onDisk
      else {
        header += `static const u8 ${id}_data[]={\n#embed "${id}.bin"\n};\n`
        header += `static const Clip ${id}={.data=${id}_data,.bytes=sizeof(${id}_data),.path=${location}};\n`
      }
      continue
    }
    let clip = cache?.lookup(media.previewAsset)
    stage((clip ? 'Reusing ' : 'Preparing ') + path.basename(file))
    const placement = placementFor(media)
    const required = placement === 'embedded'
    try {
      const available = required ? Math.min(remaining, limit - embedded) : remaining
      const max = required ? limit : totalLimit
      if (clip) checkBudget(clip.data.length, available, max, clip.jpeg, width)
      else {
        clip = await convert(media, available, max)
        cache?.remember(file, media.previewAsset, clip)
      }
    } catch (e) {
      media.fail(e.message)
    }
    const { data, offsets, samples, duration } = clip
    let index = ''
    if (media.peaks && samples) {
      const peaks = peakIndex(clip, fps)
      await fs.promises.writeFile(path.join(dir, id + '.peaks'), peaks)
      header += `static const u8 ${id}_peaks[] = {\n#embed "${id}.peaks"\n};\n`
      index = `, .peaks=${id}_peaks, .bins=${peaks.length / 2}`
    }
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
      header += `static const Clip ${id} = { .path=${location}${index} };\n`
      continue
    }
    embedded += data.length
    await fs.promises.writeFile(path.join(dir, id + '.bin'), data)
    header += `
_Alignas(4) static const u8 ${id}_data[] = {
#embed "${id}.bin"
};
static const u32 ${id}_offsets[] = { ${offsets.join(',') || 0} };
static const Clip ${id} = { ${id}_data, sizeof(${id}_data), ${id}_offsets, ${width}, ${height}, ${fps}, ${offsets.length}, ${samples}, ${duration}, 0, ${clip.jpeg ? 'VFM_JPEG' : clip.extended ? 'VFM_ADAPTIVE' : 'VFM_PLAIN'}${index} };
`
  }
  if (preview) {
    const items = [...external.values()]
    header += '#if USE_PACKAGED\n'
    for (const { id, range } of items)
      if (!range) header += `static const u8 ${id}_vfm[] = {\n#embed "${id}.bin"\n};\n`
    header += 'static const Packaged packaged[] = {\n'
    let rangeId = 0
    for (const { id, location, range } of items)
      header += range
        ? `{${location},0,${range.length}ULL,${++rangeId}},\n`
        : `{${location},${id}_vfm,sizeof(${id}_vfm)},\n`
    header += '{0}};\n#endif\n'
  }
  return { header, external }
}

// For media selected from the firmware at run time, with no known source
// at link time. Never overwrite an earlier conversion or follow a target link.
export async function makeMedia(name, options = {}) {
  const file = path.resolve(name)
  if (!(await fs.promises.stat(file)).isFile()) throw new Error('Choose a local video or audio file.')
  const ext = path.extname(file).toLowerCase()
  const media = identify(
    file,
    ['.wav', '.mp3', '.aac', '.m4a', '.ogg', '.oga', '.opus', '.flac'].includes(ext) ? false : 'auto',
    options
  )
  if (media.movie) {
    const encoded = await encodeMovie(file, media, options.stage)
    const result = await exportMovie(encoded.file, file, encoded.size)
    options.report?.({
      version: 'MP4',
      bytes: encoded.size,
      width: media.width,
      height: media.height,
      fps: media.fps,
      duration: Math.round(media.duration * 1000),
      audio: media.audio
    })
    return result
  }
  const clip = await convert({ ...media, legacy: options.legacy }, totalLimit, totalLimit)
  const target = path.join(path.dirname(file), path.parse(file).name + '.vfm')
  const buffer = packMedia(media, clip)
  try {
    await fs.promises.writeFile(target, buffer, { flag: 'wx' })
  } catch (e) {
    if (e.code === 'EEXIST')
      throw new Error('File already exists. Choose a different source name for ' + target)
    throw e
  }
  options.report?.({
    version: version(clip),
    bytes: buffer.length,
    width: media.width,
    height: media.height,
    fps: media.fps,
    duration: clip.duration,
    audio: clip.samples > 0
  })
  return target
}
