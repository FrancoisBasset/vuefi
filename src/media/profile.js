// The box follows the orientation of the source. These are storage sizes,
// independent of the on-screen rectangle chosen by the app.
const sizes = new Map([
  ['compact', [320, 180]],
  ['standard', [480, 270]],
  ['high', [800, 450]],
  ['hd', [1280, 720]],
  ['fullhd', [1920, 1080]]
])
export const maxEdge = 1920
export const maxPixels = 1920 * 1080
export const movieSeconds = 6 * 60 * 60
export const maxFps = 50
export const timeLimit = 240

export function profile({ quality = 'standard', fps = 24, compression = 'adaptive', legacy = false } = {}) {
  if (!sizes.has(quality)) throw new Error('Choose a video quality of compact, standard, high, hd or fullhd.')
  if (!/^[1-9]\d?$/.test(String(fps)) || Number(fps) > maxFps)
    throw new Error(`Use an integer video fps between 1 and ${maxFps}.`)
  if (!['adaptive', 'jpeg', 'h264'].includes(compression))
    throw new Error('Choose compression="adaptive", "jpeg" or "h264".')
  if (legacy && compression === 'h264') throw new Error('H.264 output requires MP4. Remove --vfm1.')
  if (legacy && compression === 'jpeg') throw new Error('JPEG video requires VFM3. Remove --vfm1.')
  return { quality, fps: Number(fps), compression }
}

export function videoSize(stream, quality) {
  const { width, height } = stream
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 1 ||
    height < 1 ||
    width * height > 4096 * 2304 ||
    Math.max(width, height) > 4096
  )
    throw new Error('Use video up to 4096 × 2304.')
  const [num, den] = (stream.sample_aspect_ratio || '').split(':').map(Number)
  const aspect = num > 0 && den > 0 ? num / den : 1
  const side = stream.side_data_list?.find((entry) => entry.rotation !== undefined)
  const angle = Number(side?.rotation ?? stream.tags?.rotate ?? 0)
  if (!Number.isInteger(angle) || angle % 90)
    throw new Error('Use a video orientation in whole quarter turns.')
  let w = width * aspect,
    h = height
  if (angle % 180) [w, h] = [h, w]
  const [long, short] = sizes.get(quality)
  const scale = Math.min(1, long / Math.max(w, h), short / Math.min(w, h))
  return { width: Math.max(1, Math.round(w * scale)), height: Math.max(1, Math.round(h * scale)) }
}

// Separately decoding the selected streams drops their relative start
// timestamps. Restore the gap once, in the units of the delayed stream.
export function streamLead(film, sound, fps) {
  const gap = Number(sound?.start_time) - Number(film?.start_time)
  if (!Number.isFinite(gap)) return { audioLead: 0, videoLead: 0 }
  if (Math.abs(gap) > timeLimit) throw new Error('The audio and video tracks start too far apart.')
  return { audioLead: Math.max(0, Math.round(gap * 48000)), videoLead: Math.max(0, Math.round(-gap * fps)) }
}
