import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import fs from 'node:fs/promises'
import path from 'node:path'

export const ffmpeg = async (dir, args) =>
  promisify(execFile)(process.env.VUEFI_FFMPEG || 'ffmpeg', ['-nostdin', '-v', 'error', '-y', ...args], {
    cwd: dir,
    timeout: 30000
  })
export async function makeFilm(dir) {
  // Two color fields and a single test signal. Both the video and the
  // audio captured from the emulator can be checked without host playback.
  await ffmpeg(dir, [
    '-f',
    'lavfi',
    '-i',
    'color=red:s=160x90:r=24:d=1',
    '-f',
    'lavfi',
    '-i',
    'color=blue:s=160x90:r=24:d=1',
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=600:sample_rate=48000:duration=2',
    '-filter_complex',
    '[0:v][1:v]concat=n=2:v=1:a=0[v]',
    '-map',
    '[v]',
    '-map',
    '2:a',
    '-c:v',
    'mpeg4',
    '-c:a',
    'aac',
    'clip.mp4'
  ])
  await fs.writeFile(path.join(dir, 'App.vue'), film)
}
export const film = `<script setup>
const player=ref(null)
const plays=ref(0)
const ended=ref(false)
const volume=ref(80)
const seeks=ref(0)
const fail=ref(false)
</script>
<template>
<main>
<h1>VueFI / Cinema</h1>
<video ref="player" src="./clip.mp4" controls width="480" :volume="volume" @ended="ended=true" @play="plays++" @seeked="seeks++" @error="fail=true"/>
<p :class="{ paused: player.paused && plays > 0 && !ended }">Device {{ uefi.audioDevice }} plays {{ plays }} / {{ player.currentTimeMs }} ms / {{ player.durationMs }} ms</p>
<p>Seeks {{ seeks }} muted {{ player.muted }}</p>
<p v-if="ended">Done</p>
<p v-if="fail" class="fail">Silent</p>
<button @click="player.value.play()">Play</button>
<button @click="player.value.pause()">Pause</button>
<button @click="player.value.stop()">Stop</button>
<button @click="player.value.currentTimeMs=1350">Skip</button>
<button @click="player.value.muted = !player.value.muted">Mute</button>
<button @click="volume=20">Quiet</button>
</main></template>
<style>.fail{background:#ff6611}.paused{background:#bbeedd}</style>`
