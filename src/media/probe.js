import fs from 'node:fs/promises'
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
  return { body, stream: true, wuffs: features.has('MJPEG'), mp3: features.has('MP3'), movies }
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

export async function checkDirect(checks, data, input) {
  const { instance } = await WebAssembly.instantiate(data)
  const { memory, check_media } = instance.exports
  const start = memory.buffer.byteLength
  if (input) memory.grow(Math.ceil(checks.reduce((n, entry) => Math.max(n, entry.size), 0) / 65536))
  for (const [index, entry] of checks.entries()) {
    if (input) await readInto(memory, start, entry, input(entry))
    let error
    try {
      const ptr = input ? check_media(index, start, entry.size) : check_media(index)
      if (!ptr) continue
      const msg = new Uint16Array(memory.buffer, ptr)
      let n = 0
      while (n < msg.length && n < 256 && msg[n]) n++
      error = String.fromCharCode(...msg.subarray(0, n))
    } catch (e) {
      if (!(e instanceof WebAssembly.RuntimeError)) throw e
      error = 'The decoder could not read this source'
    }
    entry.fail(error + '. Check the file or remove direct to use automatic conversion.')
  }
}
