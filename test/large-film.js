import fs from 'node:fs/promises'
import path from 'node:path'
import { example } from './support.js'

export const largeFilm = `<script setup>
const v=ref(null)
</script>
<template>
  <main @keydown.s="v.value.seekMs(9000)" @keydown.a="v.value.seekMs(1000)" @keydown.b="v.value.play()">
    <h1>Long distance</h1>
    <video id="film" ref="v" direct src="./wide.mp4" controls />
    <p id="info">{{ v.currentFrame }} / {{ v.frameCount }} · {{ v.durationMs }} ms</p>
    <p v-if="v.error" class="error">{{ v.error }}</p>
    <div v-if="v.currentFrame >= 216" class="later"/>
    <div v-if="v.currentFrame === 24" class="early"/>
    <div v-if="v.playing" class="active"/>
  </main>
</template>
<style>
main{background:#102336;color:white;align-items:center;justify-content:center;gap:12px}
video{width:640px;height:360px}
.error{background:#fa3121} .later,.early,.active{width:88px;height:12px}
.later{background:#eecc45} .early{background:#61d9af} .active{background:#4087f9}
</style>`

// Replace 32-bit sample offsets in a real interleaved MP4 and move
// the payload across the chosen boundary. The leading ISO free box
// is sparse. Audio and video packets and timestamps are unmodified.
function relocate(boxes, delta) {
  const out = []
  for (let at = 0; at < boxes.length;) {
    const size = boxes.readUInt32BE(at)
    const type = boxes.toString('ascii', at + 4, at + 8)
    if (size < 8 || size > boxes.length - at) throw new Error('Bad test input')
    let body = boxes.subarray(at + 8, at + size)
    if (['moov', 'trak', 'mdia', 'minf', 'stbl'].includes(type)) body = relocate(body, delta)
    if (type === 'stco') {
      const count = body.readUInt32BE(4)
      const expanded = Buffer.alloc(8 + count * 8)
      expanded.writeUInt32BE(count, 4)
      for (let i = 0; i < count; i++)
        expanded.writeBigUInt64BE(BigInt(body.readUInt32BE(8 + i * 4) + delta), 8 + i * 8)
      body = expanded
    }
    const header = Buffer.alloc(8)
    header.writeUInt32BE(body.length + 8)
    header.write(type === 'stco' ? 'co64' : type, 4, 'ascii')
    out.push(header, body)
    at += size
  }
  return Buffer.concat(out)
}
export async function makeLargeFilm(project, bytes) {
  const film = await fs.readFile(path.join(example('library'), 'cove.mp4'))
  const offset = film.indexOf('mdat') - 4
  const destination = bytes - (film.length - offset)
  const metadata = relocate(film.subarray(0, offset), destination - offset)
  const free = Buffer.alloc(16)
  free.writeUInt32BE(1)
  free.write('free', 4)
  free.writeBigUInt64BE(BigInt(destination - metadata.length), 8)
  const file = path.join(project, 'wide.mp4')
  const handle = await fs.open(file, 'w')
  try {
    await handle.writeFile(Buffer.concat([metadata, free]))
    await handle.write(film, offset, film.length - offset, destination)
  } finally {
    await handle.close()
  }
  await fs.writeFile(path.join(project, 'App.vue'), largeFilm)
  return file
}

export const twoHours = `<script setup>
const v=ref(null)
function seek() { v.value.seek(3900); v.value.play() }
</script>
<template>
  <main @keydown.s="seek" @keydown.e="v.value.seekMs(7199900)">
    <h1>Long playback</h1>
    <video id="film" ref="v" direct src="./two.mp4" controls />
    <p id="info">{{ v.currentFrame }} / {{ v.frameCount }} · {{ v.durationMs }} ms</p>
    <p id="clock">{{ v.currentTimeMs }}</p>
    <button id="mark" @click="seek">Signal</button>
    <button id="last" @click="v.value.seekMs(7199900)">Last</button>
    <p v-if="v.error" class="error">{{ v.error }}</p>
    <div v-if="v.currentFrame >= 39000" class="later"/>
    <div v-if="v.ended" class="ended"/>
  </main>
</template>
<style>
main{background:#102336;color:white;align-items:center;justify-content:center;gap:12px}
video{width:640px;height:340px}
.error{background:#fa3121} .later,.ended{width:88px;height:12px}
.later{background:#eecc45} .ended{background:#61d9af}
</style>`
export async function makeLongMovie(project) {
  const { ffmpeg } = await import('./film.js')
  await ffmpeg(project, [
    '-f',
    'lavfi',
    '-i',
    'color=red:s=64x48:r=10:d=7200',
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=600:sample_rate=8000:duration=1',
    '-af',
    'adelay=3900000,apad=whole_dur=7200',
    '-pix_fmt',
    'yuv420p',
    '-c:v',
    'libx264',
    '-preset',
    'ultrafast',
    '-threads',
    '2',
    '-profile:v',
    'baseline',
    '-g',
    '20',
    '-c:a',
    'aac',
    '-b:a',
    '24k',
    '-ar',
    '8000',
    '-ac',
    '1',
    '-movflags',
    '+faststart',
    'two.mp4'
  ])
  await fs.writeFile(path.join(project, 'App.vue'), twoHours)
}

export async function makeDenseMovie(dir) {
  const { ffmpeg } = await import('./film.js')
  const filename = path.join(dir, 'FILM.MOV')
  await ffmpeg(dir, [
    '-f',
    'lavfi',
    '-i',
    'testsrc2=s=800x450:r=25:d=1',
    '-frames:v',
    '25',
    '-pix_fmt',
    'yuvj420p',
    '-c:v',
    'mjpeg',
    '-q:v',
    '3',
    '-threads',
    '2',
    '-f',
    'mjpeg',
    'packet.mjpg'
  ])
  const bytes = (await fs.stat(path.join(dir, 'packet.mjpg'))).size
  const loops = Math.ceil(1024 ** 3 / bytes)
  await ffmpeg(dir, [
    '-stream_loop',
    String(loops - 1),
    '-f',
    'mjpeg',
    '-r',
    '25',
    '-i',
    'packet.mjpg',
    '-c:v',
    'copy',
    '-f',
    'mov',
    filename
  ])
  const info = await fs.stat(filename)
  return { filename, loops, info }
}
