<script setup>
const player = ref(null)
const track = ref(0)
const loop = ref(true)
const resume = ref(false)
const balance = ref(0)
const channels = ['L', 'R']
const tracks = [
  { title: 'After rain', place: 'GREENHOUSE', tint: '#b2e8c2' },
  { title: 'High tide', place: 'SHORELINE', tint: '#97d4fa' },
  { title: 'Overnight', place: 'NIGHT TRAIN', tint: '#f5bc80' }
]

function choose(index) {
  if (index === track.value) player.value.play()
  else {
    resume.value = true
    track.value = index
  }
}

function finish() {
  resume.value = true
  track.value = (track.value + 1) % 3
}
</script>

<template>
  <main @keydown.n="finish" @keydown.l="loop = !loop"
    @keydown.space.prevent="player.value.toggle()" @keydown.m.prevent="player.value.muted = !player.value.muted">
    <article :style="{accentColor: tracks[track].tint}">
      <header>
        <svg width="35" height="26" viewBox="0 0 35 26">
          <g v-for="i in 5" :key="i">
            <rect :x="(i - 1) * 7" :y="2 + (i * 3) % 7" width="4"
              :height="22 - 2 * ((i * 3) % 7)" rx="2" fill="#b2e8c2" />
          </g>
        </svg>
        <h1>Field radio</h1>
        <div class="space"/>
        <p>{{ uefi.audio ? uefi.audioDevice : 'No audio device' }}</p>
      </header>

      <section>
        <svg width="200" height="200" viewBox="0 0 200 200">
          <rect width="200" height="200" rx="8" :fill="tracks[track].tint"/>
          <circle cx="130" cy="68" r="36" fill="#fff5cd"/>
          <path d="M0 136 L62 63 L143 136 L180 95 L200 113 V192 Q200 200 192 200 H8 Q0 200 0 192 Z" fill="#36665b"/>
          <path d="M0 156 Q64 175 122 131 Q159 104 200 120 V192 Q200 200 192 200 H8 Q0 200 0 192 Z" fill="#224842"/>
          <g v-for="i in 9" :key="i" stroke="#77a696">
            <line :x1="88 + i * 7" :x2="72 + i * 7" :y1="152 + i * 4" :y2="152 + i * 4"/>
          </g>
        </svg>
        <aside>
          <p class="label">0{{ track + 1 }}    /    {{ tracks[track].place }}</p>
          <h2>{{ tracks[track].title }}</h2>
          <div class="space"/>
          <div v-for="(channel, i) in channels" :key="channel" class="level">
            <p>{{ channel }}</p>
            <div class="rail">
              <div :style="{width: (i === 0 ? player.peakLeft : player.peakRight) * 3, backgroundColor: tracks[track].tint}"/>
            </div>
          </div>
          <p class="label">{{ player.playing ? 'PLAYING' : 'STANDBY' }}    /    STEREO</p>
        </aside>
      </section>

      <audio ref="player" id="sound" controls :loop="loop" :autoplay="resume" :balance="balance"
        :src="track === 0 ? './rain.ogg' : track === 1 ? './coast.ogg' : './cabin.ogg'"
        @ended="finish"/>
      <nav>
        <button v-for="(item, i) in tracks" :key="item.title" :class="{active: i === track}"
          @click="choose(i)">{{ item.title }}</button>
        <button @click="loop = !loop">{{ loop ? 'Repeat one' : 'Play all' }}</button>
      </nav>
      <footer>
        <p>Space   Play / pause</p>
        <p>N   Next</p>
        <p>L   Repeat</p>
        <p>M   Mute</p>
        <div class="stereo">
          <label for="pan">L</label>
          <input id="pan" type="range" min="-100" max="100" step="5" v-model="balance" aria-label="Stereo balance"/>
          <p>R</p>
          <button @click="balance = 0">{{ balance === 0 ? 'Center' : '' + balance }}</button>
        </div>
      </footer>
    </article>
  </main>
</template>

<style>
main {
  background: #101515;
  color: #f5f4ed;
  padding: 18px;
  align-items: center;
  justify-content: center;
}
article { width: 650px; gap: 20px; }
header, footer, section, nav, .level, .stereo { flex-direction: row; align-items: center; gap: 12px; }
header { padding: 0 0 8px; }
h1 { font-size: 24px; color: white; }
h2 { font-size: 44px; }
p { color: #a4b4af; font-size: 15px; }
.space { flex: 1; }
section { padding: 20px; background: #192321; border-radius: 16px; gap: 26px; }
aside { height: 184px; flex: 1; gap: 9px; }
.label { font-size: 13px; letter-spacing: 2px; color: #adcac2; }
.level p { width: 12px; font-size: 13px; }
.rail { width: 300px; height: 7px; background: #35423f; border-radius: 3px; }
.rail div { height: 7px; border-radius: 3px; }
audio { width: 100%; outline-color: #b2e8c2; }
button {
  background: #25322f;
  color: #f5f4ed;
  border: 0;
  padding: 13px 4px;
  border-radius: 8px;
  flex: 1;
  outline-color: #93cbb1;
}
button:hover { background-color: #374640; }
.active, .active:hover { color: #101515; background: #b2e8c2; font-weight: bold; }
footer { justify-content: space-between; }
.stereo { gap: 6px; color: #a4b4af; font-size: 15px; }
.stereo input { width: 108px; height: 24px; }
.stereo button { flex: 0 0 64px; padding: 6px 4px; font-size: 14px; }
</style>
