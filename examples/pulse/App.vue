<script setup>
// Measure time between delivered callbacks, including the cost of this UI.
// Never synthesize missing samples. Each bar is a window of at least 250 ms.
const running = ref(true)
const bars = reactive([{ mean: 0, peak: 0 }])
const bucket = reactive({ ms: 0, count: 0, peak: 0 })
const hz = ref(0)
const worst = ref(0)
const slow = ref(0)
const total = ref(0)
const scale = ref(100)
const cursor = ref(-1)
const heading = computed(() => Math.min(80, hz.value) * 2 - 80)
const last = computed(() => bars.length ? bars.length - 1 : -1)
const inspect = computed(() => cursor.value < 0 ? last.value : cursor.value - (38 - bars.length))

function reset() {
  bars.splice(0, bars.length)
  bucket.ms = 0
  bucket.count = 0
  bucket.peak = 0
  hz.value = 0
  worst.value = 0
  slow.value = 0
  total.value = 0
  cursor.value = -1
}

onMounted(reset)
onFrame(ms => {
  if (!running.value) return
  bucket.ms += ms
  bucket.count++
  bucket.peak = Math.max(bucket.peak, ms)
  worst.value = Math.max(worst.value, ms)
  total.value++
  if (ms > 40) slow.value++
  if (bucket.ms >= 250) {
    hz.value = (1000 * bucket.count + bucket.ms / 2) / bucket.ms
    if (bars.length === 38) bars.shift()
    bars.push({ mean: bucket.ms / bucket.count, peak: bucket.peak })
    bucket.ms = 0
    bucket.count = 0
    bucket.peak = 0
  }
})

function graph(c) {
  c.fillStyle = '#122339'
  c.fillRect(0, 0, 496, 202)
  c.font = '12px Inter'
  c.textAlign = 'right'
  for (let j = 0; j <= 4; j++) {
    c.fillStyle = '#2c4056'
    c.fillRect(34, 16 + j * 42, 456, 1)
    c.fillStyle = '#abc4d8'
    c.fillText(String(scale.value - scale.value * j / 4), 28, 20 + j * 42)
  }
  for (let i = 0; i < bars.length; i++) {
    const x = 34 + (i + 38 - bars.length) * 12
    const h = Math.min(168, bars[i].mean * 168 / scale.value)
    const peak = Math.min(168, bars[i].peak * 168 / scale.value)
    c.fillStyle = '#2b707c'
    c.fillRect(x + 2, 184 - peak, 9, peak)
    c.fillStyle = inspect.value === i ? '#eaffff' : '#56dac6'
    c.fillRect(x + 2, 184 - h, 9, h)
    c.fillStyle = '#ffb578'
    c.fillRect(x + 2, 182 - peak, 9, 2)
  }
  if (bars.length === 0) {
    c.fillStyle = '#abc4d8'
    c.font = '16px Inter'
    c.textAlign = 'center'
    c.fillText('Waiting for the first sample', 260, 100)
  }
}
</script>

<template>
  <main @keydown.space.prevent="running = !running" @keydown.r="reset">
    <article>
      <header>
        <h1>Frame monitor</h1>
        <p class="badge" :class="{ frozen: !running }">{{ running ? 'LIVE' : 'FROZEN' }}</p>
        <div class="space"/>
        <p>{{ uefi.width }} × {{ uefi.height }}</p>
        <p>{{ uefi.clock }}</p>
      </header>
      <section>
        <div class="metrics">
          <div class="card">
            <svg width="132" height="74" viewBox="0 0 132 74">
              <path d="M8 65 A58 58 0 0 1 124 65" fill="none" stroke="#28425e" stroke-width="8" stroke-linecap="round" />
              <g v-for="i in 9" :key="i" :transform="`rotate(${(i - 5) * 20} 66 65)`">
                <path d="M66 4 V10" stroke="#84a6bd" stroke-width="3"/>
              </g>
              <g :transform="`rotate(${heading} 66 65)`">
                <path d="M62 65 L66 14 L70 65 Z" fill="#56dac6"/>
              </g>
              <circle cx="66" cy="65" r="6" fill="#d2fff9"/>
            </svg>
            <h2>{{ hz }} Hz</h2>
            <p>Update rate</p>
          </div>
          <div class="card">
            <h2>{{ worst }} ms</h2>
            <p>Longest gap</p>
          </div>
        </div>
        <div class="plot">
          <header>
            <h3>Interval · ms</h3>
            <div class="space"/>
            <p class="mint">Average</p>
            <p class="orange">Peak</p>
          </header>
          <canvas width="496" height="202" id="chart" @draw="graph"
            @pointermove="cursor = Math.min(37, Math.max(0, ($event.offsetX - 34) / 12))"
            @pointerleave="cursor = -1"/>
          <p v-if="inspect >= 0 && inspect < bars.length">
            Window {{ inspect + 1 }}  /  {{ bars[inspect].mean }} ms average  /  {{ bars[inspect].peak }} ms peak
          </p>
          <p v-else>Move over the bars to inspect a sample</p>
        </div>
      </section>
      <footer>
        <p>{{ total }} {{ total === 1 ? 'update' : 'updates' }}</p>
        <p>{{ slow }} over 40 ms</p>
        <div class="space"/>
        <p>{{ uefi.memory }} MiB free at start</p>
      </footer>
      <nav>
        <button class="primary" @click="running = !running">{{ running ? 'Pause' : 'Resume' }}</button>
        <button @click="reset">Reset</button>
        <div class="space"/>
        <label for="scale">Scale  /  {{ scale }} ms</label>
        <input id="scale" type="range" min="40" max="200" step="20" v-model="scale" />
      </nav>
    </article>
  </main>
</template>

<style>
main {
  background: #081424; color: #f1f6ff;
  align-items: center; justify-content: center; padding: 18px;
}
article { width: 724px; gap: 18px; }
header, footer, nav, section { flex-direction: row; align-items: center; gap: 14px; }
.space { flex: 1; }
h1 { font-size: 32px; }
h2 { font-size: 30px; }
h3 { font-size: 18px; }
p, label { color: #abc4d8; font-size: 15px; }
.badge { color: #072b2d; background: #56dac6; border-radius: 6px; padding: 5px 9px; font-size: 13px; font-weight: bold; }
.frozen { color: #422412; background: #ffb578; }
.metrics { width: 178px; gap: 12px; }
.plot, .card { background: #122339; padding: 18px; gap: 11px; border-radius: 12px; }
.card { align-items: center; gap: 6px; }
.plot { width: 532px; }
#chart { cursor: crosshair; }
.mint { color: #56dac6; }
.orange { color: #ffb578; }
footer { border-radius: 10px; background: #102135; padding: 14px; }
button {
  background: #1d3852; color: white; font-weight: bold; outline-color: #9dc9ff;
  padding: 12px 20px; border-width: 0; border-radius: 8px;
}
.primary { background: #56dac6; color: #071d28; width: 132px; }
input { color: #56dac6; width: 176px; }
</style>
