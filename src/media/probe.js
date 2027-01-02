import fs from 'node:fs/promises'
import { readSync } from 'node:fs'
import { includeReader } from '../compiler/formats.js'
import { maxEdge, maxFps, maxPixels, timeLimit } from './profile.js'

// A verifier has one reader, one reusable input window and no template,
// application globals, display, event handlers or asset data. All generated
// strings below come from the compiler's extension allowlist.
export function decoderProgram(checks) {
  const features = new Set(['DIRECT', 'MEDIA'])
  const rows = checks.map(({ video, ext }) => {
    const format = includeReader(features, video, ext)
    return `{L"\\\\EFI\\\\check.${ext}",{L"${ext}",STREAM_${format}},${Number(video)}}`
  })
  const movies = features.has('MOVIE')
  const body =
    [
      '#define HOST_PROBE 1',
      ...Array.from(features, (f) => '#define USE_' + f + ' 1'),
      ...(!features.has('MJPEG') ? ['#define USE_MJPEG 0'] : []),
      '#define PLAYER_COUNT 1',
      '#define MOVIE_COUNT ' + Number(movies),
      '#define VIDEO_CAPACITY ' + (features.has('VIDEO') ? maxPixels : 1),
      '#define VIDEO_MAX_EDGE ' + maxEdge,
      '#define VIDEO_MAX_PIXELS ' + maxPixels,
      '#define VIDEO_MAX_FPS ' + maxFps,
      '#define MEDIA_SECONDS ' + timeLimit,
      '#include "base.h"',
      '#include "media.h"',
      'static const struct { Text path; FileType type; int video; } inputs[]={',
      rows.join(',\n'),
      '};',
      '#include "probe.h"'
    ].join('\n') + '\n'
  return {
    body,
    hostFiles: checks.some((c) => c.ranged),
    stream: true,
    wuffs: features.has('MJPEG'),
    mp3: features.has('MP3'),
    movies
  }
}

// Read directly into the verifier's import-free linear memory. This uses
// the size validated by the compiler, even if a project file grows later.
async function readInto(memory, start, entry, file) {
  const view = new Uint8Array(memory.buffer, start, entry.size)
  const handle = await fs.open(file, 'r')
  try {
    let n = 0
    while (n < entry.size) {
      const { bytesRead } = await handle.read(view, n, entry.size - n, n)
      if (!bytesRead) break
      n += bytesRead
    }
    if (n !== entry.size || (await handle.stat()).size !== entry.size)
      entry.fail('Media changed during verification. Retry after saving.')
  } finally {
    await handle.close()
  }
}

export async function openPreview(data, ranges = []) {
  const handles = []
  try {
    for (const range of ranges) {
      if (!range) {
        handles.push(null)
        continue
      }
      const handle = await fs.open(range.file, 'r')
      handles.push(handle)
      const now = await handle.stat()
      if (
        now.size !== range.length ||
        (range.original && (range.original.ino !== now.ino || range.original.mtimeMs !== now.mtimeMs))
      )
        throw new Error('Media changed during the build. Retry after saving.')
    }
    const { instance } = await WebAssembly.instantiate(data, {
      vuefi: {
        random(ptr, size) {
          crypto.getRandomValues(new Uint8Array(instance.exports.memory.buffer, ptr, size))
          return 1
        },
        read(id, at, bytes, ptr) {
          const handle = handles[id - 1],
            range = ranges[id - 1]
          const offset = Number(at)
          if (!handle || offset < 0 || bytes <= 0 || offset > range.length - bytes) return 0
          const destination = new Uint8Array(instance.exports.memory.buffer, ptr, bytes)
          let done = 0
          while (done < bytes) {
            const n = readSync(handle.fd, destination, done, bytes - done, offset + done)
            if (!n) return 0
            done += n
          }
          return 1
        }
      }
    })
    return { instance, close: () => Promise.all(handles.map((h) => h?.close())) }
  } catch (e) {
    await Promise.all(handles.map((h) => h?.close()))
    throw e
  }
}

export async function checkDirect(checks, data, input, ranges) {
  if (input) ranges = checks.map((c) => (c.ranged ? { file: input(c), length: c.size } : null))
  const { instance, close } = await openPreview(data, ranges)
  try {
    const { memory, check_media } = instance.exports
    const start = memory.buffer.byteLength
    if (input)
      memory.grow(
        Math.ceil(checks.reduce((n, entry) => (entry.ranged ? n : Math.max(n, entry.size)), 0) / 65536)
      )
    for (const [index, entry] of checks.entries()) {
      if (input && !entry.ranged) await readInto(memory, start, entry, input(entry))
      let error
      try {
        const ptr = input
          ? check_media(index, entry.ranged ? 0 : start, entry.size, Math.floor(entry.size / 2 ** 32))
          : check_media(index)
        if (!ptr) {
          if (entry.onMovie) {
            const fields = instance.exports.movie_details()
            const [width, height, frames, duration, avc, sampleRate, channels] = new Uint32Array(
              memory.buffer,
              fields,
              7
            )
            entry.onMovie({
              width,
              height,
              frames,
              duration,
              codec: avc ? 'H.264' : 'Motion JPEG',
              sampleRate,
              channels
            })
          }
          continue
        }
        const msg = new Uint16Array(memory.buffer, ptr)
        let n = 0
        while (n < msg.length && n < 256 && msg[n]) n++
        error = String.fromCharCode(...msg.subarray(0, n))
      } catch (e) {
        if (!(e instanceof WebAssembly.RuntimeError)) throw e
        error = 'The decoder could not read this source'
      }
      if (entry.converted) {
        entry.fail(
          `The player could not open the converted MP4 (${error}). Check the source timestamps and retry with a fresh .vuefi/films cache.`
        )
        continue
      }
      entry.fail(
        error +
          (entry.onMovie
            ? '. Check the file or convert with vuefi media <file> --compression h264 --quality hd.'
            : '. Check the file or remove direct to use automatic conversion.')
      )
    }
  } finally {
    await close()
  }
}
