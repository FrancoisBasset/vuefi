import fs from 'node:fs/promises'
import path from 'node:path'
import { ffmpeg } from './film.js'

// One period at 600 Hz is 80 stereo frames at 48 kHz. Rounding its
// duration to 2 ms inserts 16 silent frames and changes the tone to 500 Hz.
export function signal(count = 80, rate = 48000) {
  const b = Buffer.alloc(44 + count * 4)
  b.write('RIFF', 0)
  b.writeUInt32LE(b.length - 8, 4)
  b.write('WAVEfmt ', 8)
  b.writeUInt32LE(16, 16)
  b.writeUInt16LE(1, 20)
  b.writeUInt16LE(2, 22)
  b.writeUInt32LE(rate, 24)
  b.writeUInt32LE(rate * 4, 28)
  b.writeUInt16LE(4, 32)
  b.writeUInt16LE(16, 34)
  b.write('data', 36)
  b.writeUInt32LE(count * 4, 40)
  for (let i = 0; i < count; i++) {
    const angle = (Math.PI * 2 * i) / count
    b.writeInt16LE(Math.round(10000 * Math.sin(angle)), 44 + i * 4)
    b.writeInt16LE(Math.round(8000 * Math.cos(angle)), 46 + i * 4)
  }
  return b
}
export async function makeLoop(dir, mode = 'file', count = 80, rate = 48000) {
  const source = mode === 'file' ? ':file="path"' : `src="./loop.wav" storage="${mode}"`
  await fs.writeFile(path.join(dir, 'loop.wav'), signal(count, rate))
  await fs.writeFile(
    path.join(dir, 'App.vue'),
    `<script setup>
    const sound=ref(null)
    const path=ref('\\\\EFI\\\\LOOP.WAV')
    const rate=ref(100)
    const position=ref(0)
  </script>
  <template><main>
    ${mode === 'file' ? '<link rel="attachment" href="./loop.wav"/>' : ''}
    <audio ref="sound" ${source} loop autoplay :playback-rate="rate"
      @volumechange="position=$event.balance"/>
    <h1 :class="{active:sound.playing}">Test signal</h1>
    <p>{{sound.playing ? 'Playing' : 'Paused'}} at {{rate}}</p>
    <button @click="sound.toggle()">Toggle</button>
    <button @click="rate=133">Fast</button>
    <button @click="rate=25">Slow</button>
    <button @click="sound.seekMs(1)">Seek</button>
    <button @click="sound.setLoop(false)">Once</button>
    <button @click="sound.stop()">Stop</button>
    <button @click="sound.balance=-100">Left</button>
    <button @click="sound.setBalance(100)">Right</button>
    <p>Balance {{sound.balance}} / {{position}}</p>
  </main></template>
  <style>h1{background:#baaece}.active{background:#b4edcf}</style>`
  )
}
export async function makeFloatLoop(dir, precision) {
  await makeLoop(dir)
  await fs.rename(path.join(dir, 'loop.wav'), path.join(dir, 'original.wav'))
  await ffmpeg(dir, ['-i', 'original.wav', '-c:a', precision, 'loop.wav'])
}
