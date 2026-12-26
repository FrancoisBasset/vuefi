import fs from 'node:fs/promises'
import path from 'node:path'
import { PNG } from 'pngjs'
import { ffmpeg } from './film.js'

// A marked chart larger than the reader window. Use noise in the lower
// part to cross several refill boundaries in either compressed format.
export function chart(width = 432, height = 252) {
  const img = new PNG({ width, height })
  let value = 87
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      value = (Math.imul(value, 1664525) + 1013904223) >>> 0
      const px =
        y < 48
          ? x < 96
            ? 0xdc3028ff
            : x < 192
              ? 0x159631ff
              : x < 288
                ? 0x1122ddff
                : 0x00000000
          : (value | 255) >>> 0
      img.data.writeUInt32BE(px, 4 * (width * y + x))
    }
  return img
}

export async function makePhotos(dir) {
  const data = chart()
  const png = PNG.sync.write(data)
  await fs.writeFile(path.join(dir, 'chart.png'), png)
  await ffmpeg(dir, ['-i', 'chart.png', '-pix_fmt', 'yuvj444p', '-q:v', '2', '-threads', '1', 'chart.jpeg'])
  const jpeg = await fs.readFile(path.join(dir, 'chart.jpeg'))
  const files = {
    'chart.png': png,
    'chart.jpeg': jpeg,
    'bad.png': png.subarray(0, 66000),
    'bad.jpg': jpeg.subarray(0, 66000),
    'large.png': PNG.sync.write(chart(4097, 1)),
    'wrong.png': jpeg
  }
  for (const [name, bytes] of Object.entries(files)) await fs.writeFile(path.join(dir, name), bytes)
  await fs.writeFile(
    path.join(dir, 'App.vue'),
    `<script setup>
    const file=ref('\\\\EFI\\\\CHART.PNG')
    const pic=ref(null)
    const loaded=ref(0)
    const failed=ref(0)
    const status=ref('Ready')
    const shown=ref(true)
    function failedRead(event) {
      status.value=event.error
      failed.value++
    }
  </script>
  <template><main @keydown.p="file='\\\\EFI\\\\CHART.PNG'"
      @keydown.j="file='\\\\EFI\\\\CHART.JPEG'" @keydown.e="file='\\\\EFI\\\\BAD.JPG'">
    ${Object.keys(files)
      .map((file) => '<link rel="attachment" href="./' + file + '"/>')
      .join('\n')}
    <h1>Photo desk</h1>
    <img id="photo" ref="pic" v-if="shown" :file="file"
      @load="loaded++;status='OK'" @error="failedRead" width="432" height="252" />
    <p>{{status}} / {{loaded}} / {{failed}} / {{pic.naturalWidth}} x {{pic.naturalHeight}}</p>
    <div>${Object.keys(files)
      .map((file) => `<button @click="file='\\\\EFI\\\\${file.toUpperCase()}'">${file}</button>`)
      .join('\n')}</div>
    <button @click="shown=!shown">Show or hide</button>
  </main></template>
  <style>main{padding:18px;gap:12px}div{display:flex;gap:6px}img{background-color:#224466}</style>`
  )
  return { data, png, jpeg }
}
