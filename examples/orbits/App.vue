<script setup>
const start = ref(null)
const running = ref(false)
const angle = ref(30)
const speed = ref(2)
const elapsed = ref(0)
const radius = ref(114)
const period = computed(() => 24 / speed.value)

function advance(ms) {
  if (!running.value) return
  const scaled = elapsed.value + ms * 15 * speed.value
  angle.value = (angle.value + scaled / 1000) % 360
  elapsed.value = scaled % 1000
}

function step() {
  running.value = false
  angle.value = (angle.value + 30) % 360
}

function reset() {
  running.value = false
  angle.value = 30
  elapsed.value = 0
  speed.value = 2
  radius.value = 114
  start.value.focus()
}

function paint(c) {
  const sky = c.createRadialGradient(195, 164, 0, 195, 164, 236)
  sky.addColorStop(0, '#1d3654')
  sky.addColorStop(1, '#0f1d34')
  c.fillStyle = sky
  c.fillRect(0, 0, 390, 328)
  c.translate(195, 164)
  c.lineWidth = 1
  c.strokeStyle = '#324762'
  c.beginPath()
  c.moveTo(-162, 0)
  c.lineTo(162, 0)
  c.moveTo(0, -138)
  c.lineTo(0, 138)
  c.stroke()
  c.setLineDash([6, 5])
  c.lineDashOffset = -angle.value / 6
  c.strokeStyle = radius.value === 114 ? '#7fa7cd' : '#405775'
  c.beginPath()
  c.arc(0, 0, 114, 0, Math.PI * 2)
  c.stroke()
  c.strokeStyle = radius.value === 72 ? '#7fa7cd' : '#405775'
  c.beginPath()
  c.arc(0, 0, 72, 0, Math.PI * 2)
  c.stroke()
  c.setLineDash([])
  const sun = c.createRadialGradient(-12, -14, 3, 0, 0, 34)
  sun.addColorStop(0, '#fff3b0')
  sun.addColorStop(1, '#f48135')
  c.fillStyle = sun
  c.beginPath()
  c.arc(0, 0, 32, 0, Math.PI * 2)
  c.fill()
  c.rotate(angle.value * Math.PI / 180)
  c.strokeStyle = '#89e2ce'
  c.lineWidth = 2.5
  c.beginPath()
  c.arc(0, 0, radius.value, -0.75, 0)
  c.stroke()
  c.translate(radius.value, 0)
  c.fillStyle = 'rgba(126, 238, 216, 0.18)'
  c.beginPath()
  c.arc(0, 0, 22, 0, Math.PI * 2)
  c.fill()
  c.fillStyle = '#85eed8'
  c.beginPath()
  c.arc(0, 0, 12, 0, Math.PI * 2)
  c.fill()
  c.rotate(angle.value * 3 * Math.PI / 180)
  c.fillStyle = '#ffffff'
  c.beginPath()
  c.arc(27, 0, 4.5, 0, Math.PI * 2)
  c.fill()
}

onFrame(advance)
</script>

<template>
  <main @keydown.space="running = !running" @keydown.right="step" @keydown.r="reset">
    <article>
      <header>
        <svg width="48" height="48" viewBox="0 0 48 48">
          <circle cx="24" cy="24" r="8" fill="#ffcd73"/>
          <ellipse cx="24" cy="24" rx="24" ry="11" transform="rotate(-35 24 24)" stroke="#82e5d0" stroke-width="2" fill="none"/>
          <circle cx="39" cy="10" r="4" fill="white"/>
        </svg>
        <h1>Orbit lab</h1>
        <div class="space"/>
        <p class="label">VUEFI   /   MOTION STUDY</p>
      </header>
      <section>
        <canvas id="sky" width="390" height="328" @draw="paint"/>
        <aside>
          <p class="label">ORBITAL ANGLE</p>
          <h2>{{ angle }}°</h2>
          <hr/>
          <label for="speed">Speed   ×{{ speed }}</label>
          <input id="speed" type="range" min="1" max="4" v-model="speed"/>
          <math>
            <mi>T</mi><mo>=</mo>
            <mfrac><mn>360°</mn><mrow><mn>{{ speed * 15 }}</mn><mo>°/s</mo></mrow></mfrac>
            <mo>=</mo><mn>{{ period }}</mn><mtext> s</mtext>
          </math>
          <p class="label">SELECT A PATH</p>
          <svg width="228" height="38" viewBox="0 0 228 38">
            <g v-for="i in 2" :key="i" @click="radius = i === 1 ? 72 : 114">
              <rect :x="(i - 1) * 118" y="1" width="110" height="36" rx="6"
                :fill="radius === (i === 1 ? 72 : 114) ? '#28544f' : '#20334c'"/>
              <text :x="55 + (i - 1) * 118" y="24" text-anchor="middle" font-size="15" fill="white">
                {{ i === 1 ? 'Inner' : 'Outer' }}
              </text>
            </g>
          </svg>
        </aside>
      </section>
      <footer>
        <button id="run" ref="start" autofocus @click="running = !running">{{ running ? 'Pause' : 'Play' }}</button>
        <button class="quiet" @click="step">Step 30°</button>
        <button class="quiet" @click="reset">Reset</button>
        <div class="space"/>
        <small>Space   Play / pause     →   Step     R   Reset</small>
      </footer>
    </article>
  </main>
</template>

<style>
main { background: #091428; color: white; justify-content: center; align-items: center; padding: 18px; }
article { width: 720px; gap: 20px; }
header, section, footer { flex-direction: row; align-items: center; gap: 15px; }
section { gap: 18px; }
h1 { font-size: 32px; }
.space { flex: 1; }
.label { color: #a7bdd3; letter-spacing: 2px; font-size: 12px; font-weight: bold; }
canvas { border-radius: 16px; }
aside { background: #102139; height: 328px; flex: 1; border-radius: 16px; padding: 20px 24px; gap: 11px; justify-content: center; }
h2 { color: #85eed8; font-size: 36px; }
hr { background: #2f4660; }
input { width: 100%; color: #85eed8; }
small { color: #b7c8db; }
button { background: #85eed8; color: #091428; border-radius: 7px; border-width: 0; padding: 11px 15px; font-size: 15px; font-weight: bold; outline-color: #e2fffa; width: 104px; }
.quiet { color: #e1edfc; background: #20334c; }
</style>
