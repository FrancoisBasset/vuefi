<script setup>
// Local only. Raw media makes this check usable without installing FFmpeg.
const film = ref(null)
const signal = ref(null)
const speaker = ref(0)
const input = reactive({ x: 0, y: 0, moves: 0, left: 0, right: 0, wheel: 0, key: 0 })
const speed = ref(100)
const clock = reactive({ elapsed: 0, seen: 0, last: 0, fps: 0 })

function channel(side) {
  if (!uefi.audio) return
  film.value.pause()
  signal.value.stop()
  speaker.value = side
  signal.value.balance = side
  signal.value.play()
}

function movie() {
  signal.value.stop()
  film.value.toggle()
}

function move(x, y) {
  input.x = x
  input.y = y
  input.moves++
}

function reset() {
  film.value.stop()
  signal.value.stop()
  input.moves = 0
  input.left = 0
  input.right = 0
  input.wheel = 0
  input.key = 0
  input.x = 0
  input.y = 0
  speed.value = 100
}

watchEffect(() => uefi.setPointerSpeed(speed.value, 100))

onFrame(ms => {
  if (!film.value.playing) {
    clock.elapsed = 0
    clock.seen = 0
    clock.last = film.value.currentFrame
    clock.fps = 0
    return
  }
  clock.elapsed += ms
  if (film.value.currentFrame !== clock.last) clock.seen++
  clock.last = film.value.currentFrame
  if (clock.elapsed >= 1000) {
    clock.fps = (clock.seen * 1000 + clock.elapsed / 2) / clock.elapsed
    clock.elapsed = 0
    clock.seen = 0
  }
})
</script>
<template>
  <main @keydown="input.key = $event.keyCode"
    @keydown.v.prevent="movie" @keydown.l.prevent="channel(-100)"
    @keydown.r.prevent="channel(100)" @keydown.b.prevent="channel(0)"
    @pointermove="move($event.clientX, $event.clientY)"
    @mousedown.left="input.left++" @contextmenu.prevent="input.right++"
    @wheel.prevent="input.wheel += $event.deltaY">
    <article>
      <header>
        <svg width="40" height="40" viewBox="0 0 40 40">
          <circle cx="20" cy="20" r="20" fill="#db472b"/>
          <path d="M7 20h6l4 -11l6 22l4 -11h6" stroke="white" fill="none" stroke-width="2.5"/>
        </svg>
        <h1>Signal check</h1>
        <div class="space"/>
        <p>{{ uefi.width }} × {{ uefi.height }}</p>
        <button id="reset" @click="reset">Reset</button>
      </header>
      <div class="row">
        <section>
          <div class="bar">
            <h2>Picture</h2>
            <div class="space"/>
            <p>{{ clock.fps }} / {{ film.frameRate }} fps</p>
          </div>
          <video ref="film" id="card" direct src="./card.mp4" width="384" height="216" loop />
          <div class="bar">
            <button id="motion" class="primary" @click="movie">{{ film.playing ? 'V   Pause' : 'V   Play' }}</button>
            <button @click="film.value.requestFullscreen()">Full screen</button>
            <div class="space"/>
            <p>Frame {{ film.currentFrame + 1 }} / {{ film.frameCount }}</p>
          </div>
        </section>
        <aside>
          <section>
            <h2>Stereo</h2>
            <audio ref="signal" direct src="./tone.wav"/>
            <p id="device" :class="{silent: !uefi.audio}">{{ uefi.audio ? uefi.audioDevice : 'No compatible output' }}</p>
            <div class="bar outputs">
              <button id="left" :class="{active:signal.playing && speaker === -100}" :disabled="!uefi.audio" @click="channel(-100)">L</button>
              <button id="both" :class="{active:signal.playing && speaker === 0}" :disabled="!uefi.audio" @click="channel(0)">Both</button>
              <button id="right" :class="{active:signal.playing && speaker === 100}" :disabled="!uefi.audio" @click="channel(100)">R</button>
            </div>
          </section>
          <section class="input">
            <h2>Input</h2>
            <p id="coordinates" v-if="input.moves">X {{ input.x }}    Y {{ input.y }}</p>
            <p v-else>{{ uefi.pointer ? 'Move the pointer' : 'Waiting for pointer' }}</p>
            <p id="buttons">Left {{ input.left }}    Right {{ input.right }}    Wheel {{ input.wheel }}</p>
            <p id="keys">Key {{ input.key }}    Moves {{ input.moves }}</p>
          </section>
        </aside>
      </div>
      <footer>
        <label for="speed">Mouse speed</label>
        <input id="speed" type="range" min="10" max="500" step="10" v-model="speed"/>
        <p>{{ uefi.pointerSensitivity }}%</p>
        <div class="space"/>
        <p>Esc   Exit</p>
      </footer>
    </article>
  </main>
</template>
<style>
main {
  background: #e6e5dc;
  color: #172027;
  justify-content: center;
  align-items: center;
  padding: 18px;
}
article { width: 716px; gap: 16px; }
header, footer, .row, .bar { flex-direction: row; align-items: center; gap: 12px; }
.row { align-items: stretch; gap: 16px; }
aside { gap: 12px; flex: 1; }
section {
  gap: 14px;
  padding: 18px;
  border-radius: 12px;
  background: #fffef9;
}
.input, .space, .outputs button { flex: 1; }
.input { gap: 10px; }
h1 { font-size: 32px; }
h2 { font-size: 21px; }
p, label { font-size: 16px; color: #3e4c54; }
button {
  background: #eaece6;
  color: #172027;
  padding: 10px 14px;
  border: 0;
  border-radius: 6px;
  outline-color: #db472b;
}
button:hover { background: #d7dad0; }
header button, .primary { color: white; background: #172027; }
header button:hover, .primary:hover, button.active, button.active:hover { background: #b93923; color: white; }
.outputs { gap: 6px; }
.silent { color: #a33324; }
.outputs button:disabled { background: #f3f2ef; color: #616567; opacity: 1; }
input { width: 240px; accent-color: #b93923; }
</style>
