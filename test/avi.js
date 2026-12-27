import fs from 'node:fs/promises'
import path from 'node:path'
import { ffmpeg } from './film.js'

export async function makeAvi(
  dir,
  name = 'detail.avi',
  {
    rate = '30000/1001',
    codec = 'mjpeg',
    audio = 'pcm_s16le',
    audioRate = 48000,
    audioFirst = false,
    length = 2
  } = {}
) {
  const tone = ['-f', 'lavfi', '-i', 'sine=frequency=600:sample_rate=' + audioRate + ':duration=' + length]
  await ffmpeg(dir, [
    '-f',
    'lavfi',
    '-i',
    'testsrc2=s=192x108:r=' + rate + ':d=' + length,
    ...(audio ? tone : []),
    ...(audio && audioFirst ? ['-map', '1:a', '-map', '0:v'] : []),
    '-c:v',
    codec,
    '-threads',
    '1',
    '-q:v',
    '3',
    ...(audio ? ['-ac', '2', '-c:a', audio] : []),
    name
  ])
  return fs.readFile(path.join(dir, name))
}

export const aviProject = (names = ['detail.avi']) => `<script setup>
const v=ref(null)
const file=ref('\\\\EFI\\\\${names[0].toUpperCase()}')
const errors=ref(0)
</script>
<template><main>
${names.map((n) => `<link rel="attachment" href="./${n}"/>`).join('')}
<video ref="v" :file="file" formats=".avi" id="film" autoplay loop @error="errors++"/>
<p>{{v.videoWidth}} × {{v.videoHeight}} / {{v.frameCount}} frames / {{v.durationMs}} ms</p>
<p>{{v.frameRateNumerator}}/{{v.frameRateDenominator}} · {{v.frameRate}} fps · frame {{v.currentFrame}}</p>
<p>Errors {{errors}} {{v.error}}</p>
${names.map((n) => `<button @click="file='\\\\EFI\\\\${n.toUpperCase()}'">${n}</button>`).join('')}
<button @click="v.seekMs(1000)">One</button>
<button @click="v.seekMs(1001)">Next</button>
<button @click="v.seekMs(23)">Start</button>
<button @click="v.seekMs(1988)">Tail</button>
</main></template>`
