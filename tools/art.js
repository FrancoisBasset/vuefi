// Regenerate the examples' original pixel art with node tools/art.js.
import { PNG } from 'pngjs'
import { copyFileSync, writeFileSync } from 'node:fs'

function bitmap(width, height) {
  const png = new PNG({ width, height })
  function box(x, y, w, h, color) {
    for (let j = y; j < y + h; j++)
      for (let i = x; i < x + w; i++) {
        if (i < 0 || j < 0 || i >= width || j >= height) continue
        png.data.writeUInt32BE(color * 256 + 255, (j * width + i) * 4)
      }
  }
  function save(file) {
    writeFileSync('examples/' + file + '.png', PNG.sync.write(png))
  }
  return { box, save }
}

function logo(scale, file, mint, violet) {
  const { box, save } = bitmap(40 * scale, 40 * scale)
  for (let row = 0; row < 31 * scale; row++) {
    const inset = Math.round(row * 0.596),
      width = 38 * scale - inset * 2
    const stripe = Math.min(9 * scale, width)
    box(scale + inset, 5 * scale + row, stripe, 1, mint)
    box(39 * scale - inset - stripe, 5 * scale + row, stripe, 1, mint)
    if (inset < 6 * scale) box(14 * scale + inset, 5 * scale + row, 12 * scale - inset * 2, 1, violet)
  }
  save(file)
}
logo(2, 'hello/mark', 0x008561, 0x6651d8)
logo(1, 'dashboard/mark', 0x66efbc, 0xa496ff)

const { box, save } = bitmap(128, 84)
const ink = 0x2a2658,
  ice = 0xfff9e8,
  jade = 0x47d5ac,
  fern = 0x288e8b
function star(x, y) {
  box(x - 2, y, 5, 1, ice)
  box(x, y - 2, 1, 5, ice)
}
for (const [x, y] of [
  [15, 19],
  [91, 9],
  [116, 47],
  [36, 74],
  [113, 25],
  [8, 55]
])
  star(x, y)
for (let y = -14; y <= 14; y++) {
  const r = Math.round(Math.sqrt(202 - y * y))
  box(92 - r, 26 + y, r * 2, 1, 0xffdb94)
}
function cloud(x, y) {
  box(x, y, 23, 3, 0xddd8ff)
  box(x + 5, y - 4, 12, 4, 0xddd8ff)
  box(x + 9, y - 7, 5, 3, 0xddd8ff)
}
cloud(6, 34)
cloud(99, 34)
for (let i = 0; i < 10; i++) {
  const step = i * 4
  box(19 + step, 49 + i * 3, 90 - step * 2, 4, ink)
  box(21 + step, 49 + i * 3, 42 - step, 3, 0x7461b3)
  box(64, 49 + i * 3, 43 - step, 3, 0x514585)
}
for (let i = 0; i < 12; i++) {
  const step = Math.abs(i - 6) * 6
  box(17 + step, 36 + i * 2, 94 - step * 2, 3, ink)
  box(20 + step, 36 + i * 2, 88 - step * 2, 2, i < 10 ? jade : fern)
}
for (let i = 0; i < 3; i++) {
  box(76 + i * 2, 55 - i, 2, 16 - i * 2, [0x6eedfc, 0xacebff, 0x48bfec][i])
  box(76 + i * 2, 73 - i * 2, 2, 2, 0xb6f8ff)
}
function tree(x, y, h) {
  box(x - 1, y - 5, 3, 6, ink)
  for (let k = 0; k < h; k++) {
    const span = (k >> 1) + 1
    box(x - span, y - h * 2 + k * 2 - 3, span * 2 + 1, 2, ink)
    box(x - span + 1, y - h * 2 + k * 2 - 3, span, 2, fern)
  }
}
tree(32, 48, 9)
tree(40, 45, 13)
tree(95, 49, 10)
tree(87, 45, 13)
box(47, 21, 33, 27, ink)
box(49, 23, 29, 22, ice)
box(51, 25, 25, 16, ink)
box(55, 43, 9, 1, 0xd79c77)
box(64, 16, 1, 5, ink)
box(62, 13, 5, 4, ink)
box(63, 14, 3, 2, jade)
box(54, 29, 3, 6, 0x7eedc4)
box(69, 29, 3, 6, 0x7eedc4)
box(60, 35, 6, 2, 0x7eedc4)
box(58, 33, 2, 2, 0x7eedc4)
box(66, 33, 2, 2, 0x7eedc4)
box(52, 48, 7, 3, ink)
box(68, 48, 7, 3, ink)
save('dashboard/island')
for (const name of ['mark.png', 'island.png'])
  copyFileSync('examples/dashboard/' + name, 'tools/gallery/' + name)
