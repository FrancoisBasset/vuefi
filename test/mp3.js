import fs from 'node:fs/promises'
import path from 'node:path'
import { ffmpeg } from './film.js'

// Leave the original bytes on the FAT volume. No preconverted PCM or VFM
// is accessible to the guest or the preview.
export async function makeMP3(dir) {
  await ffmpeg(dir, [
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=600:sample_rate=44100:duration=5',
    '-ac',
    '2',
    '-c:a',
    'libmp3lame',
    '-b:a',
    '192k',
    '-write_id3v1',
    '1',
    '-metadata',
    'title=Layer III',
    'tone.mp3'
  ])
  await fs.writeFile(
    path.join(dir, 'App.vue'),
    `<script setup>
  const sound=ref(null)
  const path=ref('\\\\EFI\\\\TONE.MP3')
  const skips=ref(0)
</script>
<template><main>
  <link rel="attachment" href="./tone.mp3"/>
  <audio ref="sound" :file="path" loop autoplay @seeked="skips++"/>
  <h1 :class="{active:sound.playing}">Layer III</h1>
  <p>{{sound.playing ? 'Playing' : 'Paused'}} / {{sound.durationMs}} ms / {{skips}} seeks</p>
  <p v-if="sound.error">{{sound.error}}</p>
  <button @click="sound.toggle()">Toggle</button>
  <button @click="sound.seekMs(4900)">End</button>
  <button @click="sound.seekMs(315)">Back</button>
</main></template>
<style>h1{background:#baaece}.active{background:#b4edcf}</style>`
  )
}
