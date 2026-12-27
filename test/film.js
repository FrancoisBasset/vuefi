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

// Some emulators leave RIFF lengths open at VM shutdown. Read the
// actual PCM payload, ignoring any leading/trailing silence.
export function measuredTone(wav, channel = 0) {
  const offset = wav.indexOf('data') + 8
  if (
    wav.toString('ascii', 0, 4) !== 'RIFF' ||
    offset < 44 ||
    wav.readUInt16LE(22) !== 2 ||
    wav.readUInt16LE(34) !== 16
  )
    throw new Error('Expected a 16-bit stereo RIFF capture')
  const rate = wav.readUInt32LE(24)
  const crossings = []
  let prev = 0
  for (let i = offset; i + 3 < wav.length; i += 4) {
    const sample = wav.readInt16LE(i + 2 * channel)
    if (prev <= 0 && sample > 0) crossings.push((i - offset) / 4)
    prev = sample
  }
  if (crossings.length < 420) throw new Error('Too few stereo samples to measure the test tone.')
  return (rate * 360) / (crossings[380] - crossings[20])
}

// A moving white square over two color fields. The frame at the top
// remains easy to sample when the source is fit into different GOP modes.
export async function makeHD(dir, compression = 'adaptive') {
  await ffmpeg(dir, [
    '-f',
    'lavfi',
    '-i',
    'color=red:s=1280x720:r=30:d=3',
    '-f',
    'lavfi',
    '-i',
    'color=white:s=128x72:r=30:d=3',
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=600:sample_rate=48000:duration=3',
    '-filter_complex',
    "[0:v]drawbox=x=0:y=0:w=iw:h=ih:color=blue:t=fill:enable='gte(t,1)'[base];[base][1:v]overlay=x=360*t:y=500[v]",
    '-map',
    '[v]',
    '-map',
    '2:a',
    '-threads',
    '1',
    '-c:v',
    'mpeg4',
    '-q:v',
    '2',
    '-c:a',
    'pcm_s16le',
    'hd.mov'
  ])
  await fs.writeFile(path.join(dir, 'en.vtt'), 'WEBVTT\n\n00:00.500 --> 00:02.000\nIn flight')
  await fs.writeFile(path.join(dir, 'fr.vtt'), 'WEBVTT\n\n00:00.500 --> 00:02.000\nEn vol\nvers le nord')
  if (compression === 'avi') {
    await ffmpeg(dir, [
      '-i',
      'hd.mov',
      '-vf',
      'fps=24,scale=480:270',
      '-threads',
      '1',
      '-c:v',
      'mjpeg',
      '-pix_fmt',
      'yuvj420p',
      '-q:v',
      '3',
      '-c:a',
      'pcm_s24le',
      '-ar',
      '44100',
      'take.avi'
    ])
  }
  if (compression === 'avc')
    await ffmpeg(dir, [
      '-i',
      'hd.mov',
      '-vf',
      'fps=24,scale=480:270',
      '-threads',
      '1',
      '-c:v',
      'libx264',
      '-profile:v',
      'baseline',
      '-pix_fmt',
      'yuv420p',
      '-refs',
      '2',
      '-g',
      '12',
      '-c:a',
      'aac',
      '-ar',
      '44100',
      '-ac',
      '2',
      '-movflags',
      '+faststart',
      'take.mp4'
    ])
  const source = film
    .replace(
      '/>',
      '><track src="./en.vtt" srclang="en" default/><track src="./fr.vtt" srclang="fr"/></video>'
    )
    .replace(
      'src="./clip.mp4" controls width="480"',
      compression === 'avc'
        ? `:file="'\\\\EFI\\\\TAKE.MP4'" formats="mp4" controls width="800"`
        : compression === 'avi'
          ? `:file="'\\\\EFI\\\\TAKE.AVI'" formats="avi" controls width="800"`
          : compression === 'jpeg'
            ? 'src="./hd.mov" controls width="800" storage="external" compression="jpeg"'
            : 'src="./hd.mov" controls width="800" storage="external" quality="hd" fps="30"'
    )
    .replace('Device {{ uefi.audioDevice }}', 'Frame {{ player.currentFrame }}/{{ player.frameCount }}')
    .replace(
      '<main>',
      '<main @keydown.k="player.value.seekMs(1350)" @keydown.b="player.value.seekMs(650)" @keydown.l="player.value.loop=!player.value.loop">'
    )
    .replace(
      '<h1>VueFI / Cinema</h1>',
      (compression === 'avi'
        ? '<link rel="attachment" href="./take.avi"/>'
        : compression === 'avc'
          ? '<link rel="attachment" href="./take.mp4"/>'
          : '') +
        '<h1 :class="{looping:player.loop}">Cinema {{ player.videoWidth }} × {{ player.videoHeight }} · {{ player.frameRate }} fps</h1>'
    )
    .replace('</style>', '.looping{background:#a3c7f5}</style>')
  await fs.writeFile(path.join(dir, 'App.vue'), source)
}
