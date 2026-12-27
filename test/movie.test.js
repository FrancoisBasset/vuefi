import fs from 'node:fs/promises'
import path from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import { build, inspectEFI } from '../src/build.js'
import { preview, scratch, simulate } from './support.js'
import { createHash } from 'node:crypto'
import { PreviewCache } from '../src/dev/cache.js'
import { aviProject } from './avi.js'
import { ffmpeg, makeHD } from './film.js'
import { samples } from './compressed.js'

const project = (names) => aviProject(names).replace('formats=".avi"', 'formats=".MP4,mov,m4v"')
const encode = async (
  dir,
  name,
  {
    size = '192x108',
    rate = '30000/1001',
    length = '2',
    sound = true,
    codec = 'libx264',
    profile = 'baseline',
    quality = 18,
    filters = [],
    args = []
  } = {}
) => {
  const audio = typeof sound === 'string' ? sound : 'aac'
  const h264 = codec === 'libx264'
  await ffmpeg(dir, [
    '-f',
    'lavfi',
    '-i',
    'testsrc2=s=' + size + ':r=' + rate + ':d=' + length,
    ...(sound
      ? [
          '-f',
          'lavfi',
          '-i',
          'aevalsrc=0.2*sin(2*PI*(400+t*105)*t)|0.28*cos(2*PI*(670-t*40)*t):s=48000:d=' + length
        ]
      : []),
    '-threads',
    '1',
    '-c:v',
    codec,
    ...(h264
      ? ['-profile:v', profile, '-refs', '3', '-g', '13', '-pix_fmt', 'yuv420p', '-crf', String(quality)]
      : ['-q:v', '3']),
    ...filters,
    ...(sound ? ['-c:a', audio, ...(audio === 'aac' ? ['-aac_pns', '0', '-b:a', '192k'] : [])] : []),
    ...args,
    name
  ])
}
// Compare with FFmpeg's YUV planes, without using VueFI's color conversion
// in the reference. RGB565 and the fixed-point transform round differently.
function compare420(ui, yuv, id, { hd = false, full = false, stride = 800, rows = 0 } = {}) {
  const { x, y, w, h } = ui.id('film')
  const base = (id * w * h * 3) / 2
  assert.ok(base + (w * h * 3) / 2 <= yuv.length)
  let max = 0,
    sum = 0
  const kr = hd ? 0.2126 : 0.299,
    kb = hd ? 0.0722 : 0.114,
    kg = 1 - kr - kb
  const clamp = (n) => Math.min(255, Math.max(0, Math.round(n)))
  rows = rows || h
  assert.ok(rows + y <= ui.rgb.length / stride && y >= 0 && x >= 0 && x + w <= stride)
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < w; i++) {
      const uv = base + w * h + (j >> 1) * (w / 2) + (i >> 1)
      const l = (yuv[base + j * w + i] - (full ? 0 : 16)) * (full ? 1 : 255 / 219)
      const u = (yuv[uv] - 128) * (full ? 1 : 255 / 224)
      const v = (yuv[uv + (w * h) / 4] - 128) * (full ? 1 : 255 / 224)
      const r = l + 2 * (1 - kr) * v,
        b = l + 2 * (1 - kb) * u,
        g = (l - kr * r - kb * b) / kg
      const px = ui.rgb[(y + j) * stride + x + i]
      const diff = Math.max(
        Math.abs(clamp(r) - ((px >>> 16) & 255)),
        Math.abs(clamp(g) - ((px >>> 8) & 255)),
        Math.abs(clamp(b) - (px & 255))
      )
      max = Math.max(max, diff)
      sum += diff
    }
  assert.ok(max <= 6 && sum / (w * rows) < 3.8, `frame ${id} max ${max}, mean ${sum / (w * rows)}`)
}
test('interleaved MP4 and MOV play H.264 and AAC on one clock, including a short silent tail', async (t) => {
  const dir = await scratch(t)
  const names = ['flight.mp4', 'dock.mov', 'return.m4v']
  for (const name of names) {
    await encode(dir, name, { args: name === 'dock.mov' ? ['-movflags', '+faststart'] : [] })
  }
  await ffmpeg(dir, ['-i', names[0], '-map', '0:v:0', '-pix_fmt', 'yuv420p', '-f', 'rawvideo', 'decoded.yuv'])
  await ffmpeg(dir, ['-i', names[0], '-map', '0:a:0', '-f', 's16le', 'tone.pcm'])
  const raw = await fs.readFile(path.join(dir, 'decoded.yuv'))
  const pcm = await fs.readFile(path.join(dir, 'tone.pcm'))
  await fs.writeFile(path.join(dir, 'App.vue'), project(names))
  const ui = await preview(dir, 800, 600)
  for (const name of names) {
    ui.click(name)
    assert.ok(ui.find('192 × 108 / 60 frames / 2002 ms'), ui.texts().join(' '))
    for (const [button, ms, id] of [
      [null, 0, 0],
      ['One', 1000, 29],
      ['Next', 1001, 30],
      ['Tail', 1988, 59],
      ['Start', 23, 0],
      ['One', 1000, 29]
    ]) {
      if (button) ui.click(button)
      assert.ok(ui.find(`30000/1001 · 30 fps · frame ${id}`), name + ' ' + ui.texts())
      compare420(ui, raw, id)
      const block = samples(ui.app, 4096)
      for (let i = 0; i < block.length; i++) {
        const pos = (ms * 96 + i) % (2002 * 96)
        const expected = pos >= 2 * 48000 * 2 ? 0 : pcm.readInt16LE(pos * 2)
        if (Math.abs(block[i] - expected) > 4)
          assert.fail(`${name} @ ${ms} sample ${i}, ${block[i]} vs ${expected}`)
      }
    }
  }
})

test('native H.264 recovers cropped planes across reads and keyframes in limited BT.709 and full range', async (t) => {
  const dir = await scratch(t)
  const names = ['range.mp4', 'colors.mov']
  for (const [i, name] of names.entries()) {
    await encode(dir, name, {
      size: '486x274',
      rate: '24',
      length: '3',
      sound: false,
      quality: 9,
      args: i
        ? ['-colorspace', 'bt709', '-color_range', 'tv']
        : ['-colorspace', 'smpte170m', '-color_range', 'pc']
    })
    const data = await fs.readFile(path.join(dir, name))
    assert.ok(data.length > 262144)
    await ffmpeg(dir, ['-i', name, '-map', '0:v:0', '-f', 'rawvideo', name + '.yuv'])
  }
  await fs.writeFile(path.join(dir, 'App.vue'), project(names))
  const ui = await preview(dir, 800, 600)
  for (const [i, name] of names.entries()) {
    ui.click(name)
    const raw = await fs.readFile(path.join(dir, name + '.yuv'))
    assert.ok(ui.find('486 × 274 / 72 frames / 3000 ms'), ui.texts().join(' '))
    assert.equal(ui.app.pcm(4096, 0), 0)
    for (const [key, at, id] of [
      [null, 0, 0],
      [null, 500, 12],
      [null, 500, 24],
      ['Tail', 0, 47],
      [null, 1011, 71],
      [null, 2, 0],
      ['One', 0, 24],
      ['Start', 0, 0]
    ]) {
      if (key) ui.click(key)
      if (at) ui.app.advance(at)
      assert.ok(ui.find(`24/1 · 24 fps · frame ${id}`), ui.texts().join(' '))
      compare420(ui, raw, id, { full: !i, hd: !!i })
    }
  }
})

test('a 720p movie with four references and four slices fits the player budget', async (t) => {
  const dir = await scratch(t)
  const names = ['hd.mp4', 'tall.mov']
  for (let i = 0; i < names.length; i++) {
    const name = names[i]
    await encode(dir, name, {
      size: i ? '720x1280' : '1280x720',
      sound: false,
      rate: 24,
      length: '0.5',
      args: ['-refs', '4', '-x264-params', 'slices=4', '-colorspace', 'bt709']
    })
    await ffmpeg(dir, [
      '-i',
      name,
      '-vf',
      'select=eq(n\\,10)',
      '-frames:v',
      '1',
      '-f',
      'rawvideo',
      name + '.yuv'
    ])
  }
  await fs.writeFile(path.join(dir, 'App.vue'), project(names))
  const ui = await preview(dir, 1440, 1200)
  for (const [index, name] of names.entries()) {
    if (index) ui.click(name)
    ui.app.advance(420)
    const expected = index ? '720 × 1280' : '1280 × 720'
    assert.ok(ui.find(expected + ' / 12 frames / 500 ms'), ui.texts().join(' '))
    assert.ok(ui.find('24/1 · 24 fps · frame 10'), ui.texts().join(' '))
    const { w, h } = ui.id('film')
    assert.equal(w * h, 1280 * 720)
    compare420(ui, await fs.readFile(path.join(dir, name + '.yuv')), 0, { hd: true, stride: 1440, rows: 720 })
  }
})

test('camera JPEG in MOV or MP4 needs no video converter on the boot machine', async (t) => {
  const dir = await scratch(t)
  const names = ['jpeg.mov', 'jpeg.mp4']
  const expected = []
  for (const name of names) await encode(dir, name, { codec: 'mjpeg', sound: false })
  await fs.writeFile(path.join(dir, 'App.vue'), project(names))
  const ui = await preview(dir, 800, 600)
  for (const [i, name] of names.entries()) {
    ui.click(name)
    assert.ok(ui.find('192 × 108 / 60 frames / 2002 ms'), ui.texts().join(' '))
    const { x, y, w, h } = ui.id('film')
    for (const [j, key] of ['One', 'Next', 'Start', 'Tail'].entries()) {
      ui.click(key)
      const frame = Array.from({ length: h }, (_, k) =>
        ui.rgb.slice((y + k) * 800 + x, (y + k) * 800 + x + w)
      )
      assert.ok(ui.find('Errors 0'), ui.texts().join(' '))
      if (!i) expected.push(frame)
      else assert.deepEqual(frame, expected[j])
    }
    assert.notDeepEqual(expected[0], expected[1])
  }
})

test('a video reader rejects incompatible tracks, a damaged group and non-local files and then reopens', async (t) => {
  const dir = await scratch(t)
  await encode(dir, 'good.mp4')
  await encode(dir, 'high.mp4', { profile: 'high' })
  await encode(dir, 'part.mp4', { args: ['-movflags', '+frag_keyframe+empty_moov'] })
  await encode(dir, 'lossless.mov', { sound: 'alac' })
  await encode(dir, 'wide.mp4', { filters: ['-vf', 'setsar=2'] })
  await ffmpeg(dir, ['-i', 'good.mp4', '-vn', '-c:a', 'copy', 'music.mp4'])
  const good = await fs.readFile(path.join(dir, 'good.mp4'))
  const rotate = Buffer.from(good)
  const matrix = rotate.indexOf('tkhd') + 44
  assert.equal(rotate.readUInt32BE(matrix), 65536)
  for (const [i, n] of [0, -65536, 0, 65536, 0, 0, 0, 0, 1073741824].entries())
    rotate.writeInt32BE(n, matrix + i * 4)
  await fs.writeFile(path.join(dir, 'rotate.mov'), rotate)
  for (const [name, type, pos, value] of [
    ['bad.mp4', 'avcC', 5, 0],
    ['key.mp4', 'stss', 11, 2],
    ['map.mp4', 'stsc', 11, 2],
    ['slice.mp4', 'mdat', 0, 255]
  ]) {
    const at = good.indexOf(type)
    const copy = Buffer.from(good)
    assert.ok(at > 0)
    if (name === 'slice.mp4') copy.writeUInt32BE(0xffffffff, good.readUInt32BE(good.indexOf('stco') + 12))
    else copy[at + 4 + pos] = value
    await fs.writeFile(path.join(dir, name), copy)
  }
  const video = 'Use H.264 Baseline or Motion JPEG, up to 1080p'
  const container = 'Use a local MP4 or MOV with a video track'
  const failures = [
    ['high.mp4', video],
    ['part.mp4', container],
    ['lossless.mov', 'Use AAC-LC or a silent movie'],
    ['wide.mp4', video],
    ['rotate.mov', video],
    ['music.mp4', container],
    ['bad.mp4', video],
    ['key.mp4', video],
    ['map.mp4', video],
    ['slice.mp4', 'Unsupported H.264 frame or damaged video']
  ]
  await fs.writeFile(path.join(dir, 'App.vue'), project(['good.mp4', ...failures.map((x) => x[0])]))
  const ui = await preview(dir, 800, 900)
  const original = samples(ui.app, 4096).slice()
  let count = 0
  for (const [name, error] of failures) {
    ui.click(name)
    // A bad packet is reported by the paint pass. The timer delivers its event.
    ui.app.advance(20)
    assert.ok(ui.find(`Errors ${++count} ${error}`), name + ' ' + ui.texts())
    assert.equal(ui.app.pcm(512, 0), 0)
  }
  ui.click('good.mp4')
  assert.ok(ui.find('192 × 108 / 60 frames / 2002 ms'))
  assert.deepEqual(samples(ui.app, 4096), original)
})

test('two independent MP4 readers hold different decoded frames and release slots on v-if', async (t) => {
  const dir = await scratch(t)
  await encode(dir, 'pair.mp4', { sound: false, rate: 24 })
  await fs.writeFile(
    path.join(dir, 'App.vue'),
    `<script setup>
    const a=ref(null)
    const b=ref(null)
    const show=ref(true)
    const path=ref('\\\\EFI\\\\PAIR.MP4')
  </script>
  <template><main>
    <link rel="attachment" href="./pair.mp4"/>
    <video id="left" ref="a" formats="mp4" :file="path"/>
    <video v-if="show" id="right" ref="b" formats="mp4" :file="path"/>
    <button @click="a.seekMs(1500)">A</button>
    <button @click="b.seekMs(1500)">B</button>
    <button @click="show=!show">Toggle</button>
    <p>{{a.error}} | {{b.error}}</p>
  </main></template>`
  )
  const ui = await preview(dir, 800, 600)
  const frame = (id) => {
    const { x, y, w, h } = ui.id(id)
    const bytes = Buffer.from(ui.rgb.buffer, ui.rgb.byteOffset, ui.rgb.byteLength)
    const hash = createHash('sha256')
    for (let j = 0; j < h; j++) {
      const pos = ((j + y) * 800 + x) * 4
      hash.update(bytes.subarray(pos, pos + w * 4))
    }
    return hash.digest('hex')
  }
  const first = frame('left')
  assert.equal(first, frame('right'))
  ui.click('A')
  const later = frame('left')
  assert.equal(first, frame('right'))
  assert.notEqual(first, later)
  for (let i = 0; i < 5; i++) {
    ui.click('B')
    assert.equal(later, frame('right'))
    ui.click('Toggle')
    assert.equal(later, frame('left'))
    ui.click('Toggle')
    assert.equal(first, frame('right'))
  }
})

test('variable frame durations use the time table across seek, pause and loop', async (t) => {
  const dir = await scratch(t)
  await encode(dir, 'uneven.mp4', {
    sound: false,
    rate: 30,
    filters: ['-vf', 'setpts=if(lt(N\\,30)\\,N\\,30+(N-30)*2)', '-fps_mode', 'vfr']
  })
  await fs.writeFile(path.join(dir, 'App.vue'), project(['uneven.mp4']))
  const ui = await preview(dir, 800, 600)
  const frame = (n) =>
    assert.ok(
      ui.texts().some((s) => s.endsWith('frame ' + n)),
      ui.texts().join(' ')
    )
  frame(0)
  ui.click('One')
  frame(30)
  ui.click('Tail')
  frame(44)
  ui.click('Start')
  frame(0)
  ui.app.advance(1277)
  frame(34)
  ui.app.advance(700)
  frame(45)
})

test('only movie readers link the freestanding decoder and its two notices and reuse the preview object', async (t) => {
  const dir = await scratch(t)
  const vendor = new URL('../runtime/vendor/avc/', import.meta.url)
  const hex = (bytes) => createHash('sha256').update(bytes).digest('hex')
  const files = (await fs.readdir(vendor)).filter((n) => /\.[ch]$/.test(n)).sort()
  assert.equal(files.length, 52)
  const lines = await Promise.all(
    files.map(async (name) => hex(await fs.readFile(new URL(name, vendor))) + '  ' + name + '\n')
  )
  assert.equal(hex(lines.join('')), 'c9f02733d6f9b50d44a31af4a38df2cbf3874f69be733c959f37a1c12d4122ae')
  const notices = await Promise.all(
    ['NOTICE.md', 'LICENSE-APACHE'].map((name) => fs.readFile(new URL(name, vendor)))
  )
  assert.deepEqual(notices.map(hex), [
    '3623d919f767dc8596eafd3aa1f0234ec9c761f216700a848ed3f8601e484632',
    'cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30'
  ])
  const app = path.join(dir, 'App.vue')
  await fs.writeFile(app, `<template><video formats="avi" :file="''"/></template>`)
  const avi = await build(dir, { write: false, iso: false })
  for (const text of notices) assert.ok(!avi.data.includes(text))
  await makeHD(dir, 'avc')
  const media = await fs.readFile(path.join(dir, 'take.mp4'))
  const { data, iso, assets } = await build(dir)
  inspectEFI(data)
  for (const text of notices) assert.ok(data.includes(text))
  assert.equal(assets.length, 1)
  assert.deepEqual(await fs.readFile(assets[0]), media)
  assert.ok((await fs.readFile(iso)).includes(media))
  const cache = new PreviewCache()
  t.after(() => cache.close())
  const compile = async () => build(dir, { preview: true, previewCache: cache })
  const first = await compile()
  assert.equal(first.relinked, false)
  const decoder = cache.decoder
  assert.ok(decoder.data.length > 0)
  const source = await fs.readFile(app, 'utf8')
  await fs.writeFile(app, source.replace('</style>', 'h1{color:#fa8720}</style>'))
  const next = await compile()
  assert.equal(cache.decoder, decoder)
  const ui = await simulate(next.data, 1024, 640)
  assert.ok(ui.find('Cinema 480 × 270 · 24 fps'))
  assert.ok(ui.rgb.includes(0xfa8720))
  ui.app.key(107)
  assert.ok(ui.texts().some((s) => s.startsWith('Frame 32/72 plays')))
  assert.deepEqual(WebAssembly.Module.imports(await WebAssembly.compile(next.data)), [])
  cache.close()
  assert.equal(cache.bytes, 0)
})
