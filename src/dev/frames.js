// ImageData starts with zero alpha, so even a black first screen repaints.
// Keep the copy already owned by the canvas client as the comparison buffer.
const littleEndian = new Uint8Array(new Uint32Array([1]).buffer)[0] === 1
export function paintFrame(context, frame, pixels) {
  const { width, height, data } = frame
  const out = new Uint32Array(data.buffer, data.byteOffset, pixels.length)
  let left = width,
    top = height,
    right = 0,
    bottom = 0
  for (let y = 0, i = 0; y < height; y++) {
    let first = width,
      last = 0
    for (let x = 0; x < width; x++, i++) {
      const color = pixels[i]
      const rgba = littleEndian
        ? 0xff000000 | ((color & 255) << 16) | (color & 0xff00) | ((color >>> 16) & 255)
        : (color << 8) | 255
      if (out[i] === rgba >>> 0) continue
      out[i] = rgba
      if (x < first) first = x
      last = x + 1
    }
    if (!last) continue
    left = Math.min(left, first)
    right = Math.max(right, last)
    top = Math.min(top, y)
    bottom = y + 1
  }
  if (right) context.putImageData(frame, 0, 0, left, top, right - left, bottom - top)
}
