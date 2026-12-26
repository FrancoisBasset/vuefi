// Produce lossless RGB input with recurring color phrases, a partly
// stationary foreground and exact duplicate frames. No reference decoder
// is needed to verify the final pixels in both players.
import fs from 'node:fs/promises'
import path from 'node:path'
import assert from 'node:assert/strict'
import { ffmpeg } from './film.js'

const width = 192,
  height = 108
export function sample(index, x, y) {
  if (index >= 8 && index <= 12) index = 8
  if (x >= 3 * index + 8 && x < 3 * index + 24 && y >= 40 && y < 54) return 0xffffff
  x = x % 41
  return (((x * 21 + y * 9) & 255) << 16) | (((x * 7 + y * 13) & 255) << 8) | ((x * 11 + y * 3) & 255)
}

export async function makePhrases(dir) {
  const rgb = Buffer.alloc(width * height * 3 * 50)
  let pos = 0
  for (let i = 0; i < 50; i++)
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        rgb.writeUIntBE(sample(i, x, y), pos, 3)
        pos += 3
      }
  await fs.writeFile(path.join(dir, 'source.raw'), rgb)
  await ffmpeg(dir, [
    '-f',
    'rawvideo',
    '-pixel_format',
    'rgb24',
    '-video_size',
    width + 'x' + height,
    '-framerate',
    '25',
    '-i',
    'source.raw',
    '-threads',
    '1',
    '-c:v',
    'png',
    'motion.mov'
  ])
  await fs.writeFile(
    path.join(dir, 'App.vue'),
    `<script setup>
  const a=ref(null)
  const b=ref(null)
  function jump(n) {
    a.value.seekMs(n*40)
    b.value.seekMs((49-n)*40)
  }
  </script>
  <template><main @keydown.k="jump(43)" @keydown.b="jump(11)" @keydown.r="jump(1)">
  <h1>Video</h1>
  <video id="left" ref="a" controls loop storage="external" src="./motion.mov" fps="25" width="192"/>
  <video id="right" ref="b" loop storage="embedded" src="./motion.mov" fps="25" width="192"/>
  <p>{{ a.currentFrame }} and {{ b.currentFrame }}</p>
  <button @click="jump(0)">First</button>
  <button @click="jump(19)">Middle</button>
  <button @click="jump(49)">Last</button>
  </main></template>`
  )
}

export function pixels(ui, id, index, stride, source = ui.rgb) {
  const box = ui.id(id)
  assert.equal(box.w, width)
  assert.equal(box.h, height)
  // Controls overlay the bottom of the first frame.
  for (let y = 0; y < (id === 'left' ? height - 36 : height); y++)
    for (let x = 0; x < width; x++) {
      const c = sample(index, x, y),
        r = c >> 19,
        g = (c >> 10) & 63,
        b = (c >> 3) & 31
      const want = (((r << 3) | (r >> 2)) << 16) | (((g << 2) | (g >> 4)) << 8) | ((b << 3) | (b >> 2))
      const got = source[(box.y + y) * stride + box.x + x]
      if (got !== want) assert.equal(got, want, id + ' frame ' + index + ' at ' + x + ',' + y)
    }
}
