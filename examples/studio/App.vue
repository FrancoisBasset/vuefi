<script setup>
// A frame number stays exact. Round up only when seeking to its start.
const clip = ref(null)
const shutter = ref(null)
const ruler = ref(null)
const field = ref(null)
const note = ref('')
const drag = ref(false)
const next = ref(4)
const cues = reactive([
  { id: 1, frame: 23, name: 'Sun crossing' },
  { id: 2, frame: 85, name: 'Beacon flash' },
  { id: 3, frame: 224, name: 'Gulls' }
])
const rate = computed(() => Math.max(1, clip.value.frameRate))
const length = computed(() => Math.max(1, clip.value.frameCount))

function pair(n) {
  return (n < 10 ? '0' : '') + String(n)
}
function stamp(frame) {
  return pair(frame / rate.value) + ':' + pair(frame % rate.value)
}
function go(frame) {
  clip.value.pause()
  const at = Math.min(length.value - 1, Math.max(frame, 0))
  clip.value.seekMs((at * 1000 + rate.value - 1) / rate.value)
}
function scrub(x) {
  if (drag.value) go(x * length.value / Math.max(1, ruler.value.clientWidth))
}
function edit() {
  if (cues.length >= 6) return
  clip.value.pause()
  field.value.focus()
}
function mark() {
  if (!note.value.trim() || cues.length >= 6) return
  cues.push({ id: next.value, frame: clip.value.currentFrame, name: note.value.trim() })
  next.value++
  note.value = ''
  shutter.value.stop()
  shutter.value.play()
}

function timeline(c) {
  c.fillStyle = '#1b292e'
  c.fillRect(0, 0, 640, 72)
  const head = clip.value.currentFrame * 640 / length.value
  c.font = '12px Inter'
  c.fillStyle = '#94adb2'
  for (let s = 0; s < clip.value.duration; s++) {
    const x = s * rate.value * 640 / length.value
    c.fillRect(x, 0, 1, 10)
    c.fillText(pair(s), x + 5, 12)
  }
  for (let i = 0; i < 160; i++) {
    const left = clip.value.peakAt(i, 160, 'left')
    const right = clip.value.peakAt(i, 160, 'right')
    c.fillStyle = i * 4 <= head ? '#8df4d0' : '#52888b'
    c.fillRect(i * 4, 45 - left / 4, 3, 1 + left / 4 + right / 4)
  }
  c.fillStyle = '#ffae75'
  for (const cue of cues) {
    const x = cue.frame * 640 / length.value
    c.fillRect(x, 20, 2, 52)
    c.fillRect(x - 3, 20, 8, 6)
  }
  c.fillStyle = '#ffffff'
  c.fillRect(head, 0, 2, 72)
  c.fillRect(head - 3, 0, 8, 5)
}
</script>
<template>
  <main @keydown.f1.prevent="clip.value.toggle()" @keydown.f2.prevent="edit"
    @keydown.f3.prevent="go(clip.currentFrame - 1)" @keydown.f4.prevent="go(clip.currentFrame + 1)"
    @keydown.f5.prevent="clip.value.requestFullscreen()" @keydown.f6.prevent="go(0)">
    <article id="desk">
      <header>
        <svg width="36" height="32" viewBox="0 0 36 32">
          <path d="M1 1 H12 V31 L6 24 L1 31 Z" fill="#82ecc6"/>
          <path d="M17 3 L35 15 L17 27 Z" fill="#82ecc6" />
        </svg>
        <h1>Cue Studio</h1>
        <div class="space"/>
        <p>Windward</p>
        <p class="meta">{{clip.duration}} s   /   {{clip.frameRate}} fps</p>
      </header>
      <section>
        <div class="monitor">
          <video ref="clip" id="film" src="./windward.mp4" compression="jpeg" storage="embedded" fps="24" loop/>
          <div class="row transport">
            <button id="play" class="primary" @click="clip.value.toggle()">{{clip.playing ? 'Pause' : 'Play'}}</button>
            <button id="back" @click="go(clip.currentFrame - 1)" aria-label="Previous frame">−1</button>
            <button id="forward" @click="go(clip.currentFrame + 1)" aria-label="Next frame">+1</button>
            <div class="space"/>
            <span class="dot" :class="{ live: clip.playing }"/>
            <output id="time">{{ stamp(clip.currentFrame) }}</output>
            <div class="space"/>
            <button id="sound" @click="clip.value.muted = !clip.value.muted"
              :disabled="!uefi.audio">{{ !uefi.audio ? 'No audio' : clip.muted ? 'Unmute' : 'Mute' }}</button>
            <button id="full" aria-label="Full screen" @click="clip.value.requestFullscreen()">
              <svg width="18" height="16" viewBox="0 0 18 16">
                <path d="M1 6 V1 H6 M12 1 H17 V6 M17 10 V15 H12 M6 15 H1 V10" fill="none" stroke="#ebf4f3" stroke-width="2"/>
              </svg>
            </button>
          </div>
          <canvas ref="ruler" id="ruler" width="640" height="72" @draw="timeline"
            @pointerdown.left="drag = true; scrub($event.offsetX)" @pointermove="scrub($event.offsetX)"
            @pointerup="drag = false" @pointercancel="drag = false"/>
        </div>
        <aside>
          <div class="row">
            <h2>Cue sheet</h2>
            <div class="space"/>
            <p class="count">{{cues.length}} / 6</p>
          </div>
          <form @submit.prevent="mark">
            <label for="note">{{cues.length >= 6 ? 'Remove a cue to add more' : 'Name this frame'}}</label>
            <div class="row">
              <input ref="field" id="note" v-model="note" maxlength="14" placeholder="New cue" required :disabled="cues.length >= 6"/>
              <button id="add" type="submit" class="primary" :disabled="cues.length >= 6 || !note.trim()">Add</button>
            </div>
          </form>
          <table>
            <colgroup><col width="74" /><col/><col width="35"/></colgroup>
            <thead><tr><th>TIME</th><th>LABEL</th><th></th></tr></thead>
            <tbody>
              <tr v-for="(cue,i) in cues" :key="cue.id" :class="{ here: cue.frame === clip.currentFrame }">
                <td><button class="jump" :id="'cue'+cue.id" @click="go(cue.frame)">{{stamp(cue.frame)}}</button></td>
                <td class="name">{{cue.name}}</td>
                <td><button class="del" :id="'del'+cue.id" aria-label="Remove cue" @click="cues.splice(i,1)">×</button></td>
              </tr>
            </tbody>
          </table>
          <p v-if="!cues.length">Use F2 to mark a frame.</p>
          <div class="space"/>
          <div class="row levels">
            <p>{{uefi.audio ? 'Stereo' : 'No audio device'}}</p>
            <div class="space"/>
            <svg id="meters" width="108" height="16" viewBox="0 0 108 16">
              <rect width="108" height="6" fill="#364b51"/>
              <rect y="10" width="108" height="6" fill="#364b51"/>
              <rect :width="clip.peakLeft" height="6" fill="#82ecc6"/>
              <rect y="10" :width="clip.peakRight" height="6" fill="#82ecc6"/>
            </svg>
          </div>
        </aside>
      </section>
      <footer>
        <p>F1  Play / pause</p>
        <p>F2  New cue</p>
        <p>F3 / F4  Step</p>
        <p>F5  Full screen</p>
        <p>F6  Start</p>
      </footer>
    </article>
    <audio ref="shutter" src="./marker.wav" volume="60" :muted="clip.muted"/>
  </main>
</template>

<style>
main {
  background: #10181b; color: #ebf4f3; font-size: 16px;
  align-items: center; justify-content: center; padding: 16px;
}
article { width: 1000px; max-width: 100%; gap: 20px; }
header, footer, .row { flex-direction: row; align-items: center; gap: 12px; }
.space { flex: 1; }
h1 { font-size: 30px; }
h2 { font-size: 23px; }
header p { font-size: 19px; font-weight: bold; }
.meta, .count { background: #203337; color: #9ccecb; border-radius: 6px; padding: 6px 10px; font-size: 14px; }
section { display: grid; grid-template-columns: 640px 1fr; gap: 20px; }
.monitor { gap: 12px; }
video { width: 640px; height: 360px; border-radius: 8px; }
canvas { width: 100%; height: 72px; cursor: crosshair; object-fit: fill; border-radius: 4px; }
button, input {
  outline-color: #eaf9f8; padding: 8px 14px; border: 0; background: #283a40;
  color: #ebf4f3; border-radius: 6px; font-size: 15px; font-weight: bold;
}
button { height: 38px; min-width: 42px; }
button:hover { background: #3a555e; }
button:disabled, input:disabled { background: #2a393e; color: #abbfc4; opacity: 1; }
.primary { background: #82ecc6; color: #082923; }
.primary:hover { background: #abf8df; }
#play, #sound { width: 88px; }
#full { align-items: center; justify-content: center; }
output { color: #ffffff; font-size: 22px; font-weight: bold; }
.dot { width: 9px; height: 9px; border-radius: 5px; background: #5a777c; }
.live { background: #82ecc6; animation: pulse 1s ease-in-out infinite alternate; }
@keyframes pulse { from { opacity: 1; } to { opacity: 0.3; } }
aside { background: #1b292e; border-radius: 10px; padding: 20px; gap: 17px; }
form { gap: 8px; }
label, footer p, .levels p { color: #adc2c6; font-size: 15px; }
input { flex: 1; min-width: 0; background: #0e191d; border: 1px solid #41585d; height: 38px; font-weight: normal; }
table { width: 100%; table-layout: fixed; border-collapse: collapse; }
td, th { text-align: left; vertical-align: middle; padding: 5px 0; border-bottom: 1px solid #33454a; }
th { font-size: 12px; letter-spacing: 1px; color: #98b3b6; }
td { font-size: 15px; }
.name { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.jump, .del { padding: 3px 4px; height: 28px; min-width: 28px; }
.jump { background: #3c3530; color: #ffba89; width: 60px; }
.jump:hover, .here .jump { color: #362114; background: #ffae75; }
.del { width: 28px; font-size: 20px; color: #c2d5d9; background: transparent; }
.del:hover { background: #764444; color: white; }
footer { justify-content: space-between; border-top: 1px solid #304248; padding-top: 16px; }
@media (max-width: 1040px), (max-height: 660px) {
  article { width: 850px; gap: 14px; }
  section { grid-template-columns: 480px 1fr; gap: 12px; }
  video { width: 480px; height: 270px; }
  .row { gap: 8px; }
  button { padding: 6px 9px; }
  aside { padding: 12px; gap: 10px; }
  td, th { padding: 3px 0; }
}
</style>
