import fs from 'node:fs/promises'
import path from 'node:path'

// GIF89a with literal LZW codes. A clear before each literal keeps a
// constant three-bit code width. The first large image crosses 64 KiB.
const word = (n) => [n & 255, (n >>> 8) & 255]
export const hues = [0x13263e, 0xe34937, 0x44ad58, 0x243cdd]
const map = hues.flatMap((c) => [c >> 16, (c >> 8) & 255, c & 255])
function packet({ x = 0, y = 0, w, h, disposal = 1, delay = 10, paint, interlace = false }) {
  const bytes = [
    0x21,
    0xf9,
    4,
    (disposal << 2) | 1,
    ...word(delay),
    0,
    0,
    0x2c,
    ...word(x),
    ...word(y),
    ...word(w),
    ...word(h),
    interlace ? 64 : 0,
    2
  ]
  let bits = 0,
    used = 0
  const pixels = []
  function append(code) {
    bits |= code << used
    used += 3
    if (used >= 8) {
      pixels.push(bits & 255)
      bits >>>= 8
      used -= 8
    }
  }
  for (const [start, step] of interlace
    ? [
        [0, 8],
        [4, 8],
        [2, 4],
        [1, 2]
      ]
    : [[0, 1]]) {
    for (let j = start; j < h; j += step)
      for (let i = 0; i < w; i++) {
        append(4)
        append(paint(i, j))
      }
  }
  append(5)
  if (used) pixels.push(bits & 255)
  for (let i = 0; i < pixels.length; i += 255) {
    const chunk = pixels.slice(i, i + 255)
    bytes.push(chunk.length, ...chunk)
  }
  bytes.push(0)
  return Buffer.from(bytes)
}

export function sequence(loops, scale = 1, staticFrame = false, hold = 1) {
  const w = 4 * scale,
    h = 2 * scale
  const head = [...Buffer.from('GIF89a'), ...word(w), ...word(h), 0xf1, 0, 0, ...map]
  if (loops !== undefined) head.push(0x21, 0xff, 11, ...Buffer.from('NETSCAPE2.0'), 3, 1, ...word(loops), 0)
  const frames = [
    { w, h, delay: 10 * hold, interlace: true, paint: (x, y) => (x < 2 * scale || y >= scale ? 1 : 0) },
    { w: 2 * scale, h: scale, x: scale, disposal: 3, delay: 7 * hold, paint: () => 2 },
    { w: 2 * scale, h: scale, disposal: 2, delay: 12 * hold, paint: (x) => (x < scale ? 3 : 0) },
    { w: scale, h, x: 3 * scale, delay: 11 * hold, paint: () => 2 }
  ]
  return Buffer.concat([
    Buffer.from(head),
    ...frames.slice(0, staticFrame ? 1 : 4).map(packet),
    Buffer.of(59)
  ])
}

export async function makeGif(dir, hold = 1) {
  const bytes = sequence(1, 108, false, hold)
  const partial = bytes.indexOf(Buffer.from([0x21, 0xf9, 4, 13])) + 64
  const files = {
    'test.gif': bytes,
    'loop.gif': sequence(0),
    'still.gif': sequence(undefined, 1, true),
    'once.gif': sequence(),
    'short.gif': bytes.subarray(0, partial),
    'bad.gif': Buffer.from('GIF truncated')
  }
  for (const [name, data] of Object.entries(files)) await fs.writeFile(path.join(dir, name), data)
  await fs.writeFile(
    path.join(dir, 'App.vue'),
    `<script setup>
    const file=ref('\\\\EFI\\\\TEST.GIF')
    const pic=ref(null)
    const shown=ref(true)
    const loaded=ref(0)
    const failed=ref(0)
  </script>
  <template><main @keydown.r="pic.stop()" @keydown.p="pic.toggle()" @keydown.s="file='\\\\EFI\\\\STILL.GIF'"
      @keydown.e="file='\\\\EFI\\\\SHORT.GIF'" @keydown.l="file='\\\\EFI\\\\LOOP.GIF'">
    ${Object.keys(files)
      .map((name) => '<link rel="attachment" href="./' + name + '"/>')
      .join('\n')}
    <h1>GIF from disk</h1>
    <img id="pic" ref="pic" v-if="shown" :file="file" width="432" height="216"
      @load="loaded++" @error="failed++"/>
    <p>{{loaded}} / {{failed}} / {{pic.naturalWidth}} x {{pic.naturalHeight}}</p>
    <p v-if="pic.error">{{pic.error}}</p>
    <p v-else>{{pic.animated ? (pic.ended ? 'Ended' : pic.playing ? 'Playing' : 'Paused') : 'Still'}} {{pic.currentFrame}}</p>
    <div>${Object.keys(files)
      .map((name) => `<button @click="file='\\\\EFI\\\\${name.toUpperCase()}'">${name}</button>`)
      .join('')}</div>
    <div>
      <button @click="pic.play()">Play</button>
      <button @click="pic.pause()">Pause</button>
      <button @click="pic.stop()">Stop</button>
      <button @click="shown=!shown">Show or hide</button>
    </div>
  </main></template>
  <style>main{padding:18px;gap:12px;background:#d3d5eb}h1{color:#102b2b}div{display:flex;gap:6px}img{background:#13263e;object-fit:fill}</style>`
  )
  return bytes
}
