import fs from 'node:fs/promises'
import path from 'node:path'
import assert from 'node:assert/strict'
import { ffmpeg } from './film.js'

// Leave the original bytes on the FAT volume. No preconverted PCM or VFM
// is accessible to the guest or the preview.
export async function makeTrack(dir, format) {
  const ogg = format === 'ogg'
  const aac = format === 'aac' || format === 'm4a'
  assert.ok(ogg || aac || format === 'mp3')
  const name = 'tone.' + format
  const title = ogg ? 'Ogg Vorbis' : aac ? 'AAC-LC' : 'Layer III'
  await ffmpeg(dir, [
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=600:sample_rate=44100:duration=5',
    '-ac',
    '2',
    ...(ogg
      ? ['-c:a', 'libvorbis', '-q:a', '5']
      : aac
        ? [
            '-c:a',
            'aac',
            '-b:a',
            '160k',
            ...(format === 'aac' ? ['-write_id3v2', '1'] : ['-movflags', '+faststart'])
          ]
        : ['-c:a', 'libmp3lame', '-b:a', '192k', '-write_id3v1', '1']),
    '-metadata',
    'title=' + title,
    name
  ])
  await fs.writeFile(
    path.join(dir, 'App.vue'),
    `<script setup>
  const sound=ref(null)
  const path=ref('\\\\EFI\\\\${name.toUpperCase()}')
  const skips=ref(0)
</script>
<template><main>
  <link rel="attachment" href="./${name}"/>
  <audio ref="sound" :file="path" formats="${format}" loop autoplay @seeked="skips++"/>
  <h1 :class="{active:sound.playing}">${title}</h1>
  <p>{{sound.playing ? 'Playing' : 'Paused'}} / {{sound.durationMs}} ms / {{skips}} seeks</p>
  <p v-if="sound.error">{{sound.error}}</p>
  <button @click="sound.toggle()">Toggle</button>
  <button @click="sound.seekMs(4900)">End</button>
  <button @click="sound.seekMs(315)">Back</button>
</main></template>
<style>h1{background:#baaece}.active{background:#b4edcf}</style>`
  )
}

export function samples(app, frames, offset = 0) {
  const at = app.pcm(frames, offset)
  assert.ok(at)
  return new Int16Array(app.memory.buffer, at, 2 * frames)
}

export function reader(names) {
  return `<script setup>
    const file=ref('\\\\EFI\\\\${names[0]}')
    const sound=ref(null)
    const errors=ref(0)
  </script>
  <template><main>
    ${names.map((n) => `<link rel="attachment" href="./${n}"/>`).join('')}
    <audio ref="sound" :file="file" loop autoplay @error="errors++"/>
    <p>{{sound.durationMs}} ms / {{sound.error ? sound.error : 'OK'}} / {{errors}}</p>
    <p>{{sound.peakLeft}} + {{sound.peakRight}}</p>
    ${names.map((n) => `<button @click="file='\\\\EFI\\\\${n}'">${n}</button>`).join('')}
    <button @click="sound.seekMs(2347)">Jump</button>
    <button @click="sound.seekMs(170)">Back</button>
    <button @click="sound.seekMs(sound.durationMs - 11)">End</button>
    <button @click="sound.seekMs(0)">Start</button>
  </main></template>`
}

// Compare both channels at the mixer rate, across cache misses and a loop boundary.
export function checkSeeks(ui, name, ref, rate, channels) {
  const count = ref.length / (channels * 2)
  const duration = Math.ceil((count * 1000) / rate)
  assert.ok(ui.find(duration + ' ms / OK / 0'), name + ' / ' + ui.texts())
  const period = Math.ceil((count * 4800000) / rate)
  const sample = (n, ch) => ref.readInt16LE(2 * ((n % count) * channels + (ch % channels)))
  for (const [action, ms, offset] of [
    ['Start', 0, 0],
    ['Jump', 2347, 0],
    ['Jump', 2347, 15360],
    ['Back', 170, 0],
    ['End', duration - 11, 0],
    ['Start', 0, 0]
  ]) {
    ui.click(action)
    const pcm = samples(ui.app, 4096, offset)
    let max = 0,
      where = 0
    for (let i = 0; i < pcm.length; i++) {
      const phase = (((ms * 48 + offset + (i >> 1)) * 100) % period) * rate
      const n = Math.floor(phase / 4800000)
      const f = (phase % 4800000) / 4800000
      const expect = (1 - f) * sample(n, i % 2) + f * sample(n + 1, i % 2)
      const diff = Math.abs(pcm[i] - expect)
      if (diff > max) {
        max = diff
        where = i
      }
    }
    assert.ok(max <= 4, `${name} ${action} +${offset} @${where}, maximum difference ${max}`)
  }
}
