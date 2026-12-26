<script setup>
// Ferry twelve fireflies across the marsh. A fixed 20 ms simulation step
// keeps collision detection independent of the display refresh rate.
const sky = ref(null)
const stage = ref('ready')
const boat = ref(320)
const score = ref(0)
const best = ref(0)
const lives = ref(3)
const time = ref(0)
const carry = ref(0)
const spark = ref(0)
const route = [320, 148, 492, 328, 185, 415]
const drops = reactive([{ x: 320, y: 210, rain: false, gone: false }])
const label = computed(() => stage.value === 'ready' ? 'Start' : stage.value === 'play'
  ? 'Pause' : stage.value === 'pause' ? 'Resume' : 'Again')

function reset() {
  time.value = 0
  carry.value = 0
  boat.value = 320
  score.value = 0
  lives.value = 3
  spark.value = 0
  drops.splice(0, drops.length)
  for (let i = 0; i < 6; i++) {
    drops.push({ x: route[i], y: 210 - i * 90, rain: i % 2 !== 0, gone: false })
  }
  stage.value = 'ready'
}

function toggle() {
  if (stage.value === 'play') stage.value = 'pause'
  else {
    if (stage.value === 'lost' || stage.value === 'won') reset()
    stage.value = 'play'
  }
}

function steer(x) {
  if (stage.value === 'play') boat.value = Math.max(42, Math.min(598, x))
}

function step() {
  time.value++
  if (uefi.isKeyDown('ArrowLeft')) steer(boat.value - 11)
  if (uefi.isKeyDown('ArrowRight')) steer(boat.value + 11)
  if (spark.value > 0) spark.value--
  if (spark.value < 0) spark.value++
  const speed = 2 + score.value / 5
  for (const drop of drops) {
    drop.y += speed
    if (drop.y >= 356) {
      drop.y -= 540
      drop.x = 68 + (drop.x * 17 + 231) % 504
      drop.gone = false
    }
    if (drop.gone || drop.y < 264) continue
    const caught = Math.abs(drop.x - boat.value) <= 38 && drop.y <= 302
    if (!caught && drop.y <= 302) continue
    drop.gone = true
    if (caught && !drop.rain) {
      score.value++
      best.value = Math.max(best.value, score.value)
      spark.value = 16
    } else if (caught === drop.rain) {
      lives.value--
      spark.value = -16
    }
    if (lives.value === 0) stage.value = 'lost'
    if (score.value === 12) stage.value = 'won'
    if (stage.value !== 'play') return
  }
}

onFrame(ms => {
  if (stage.value !== 'play') return
  carry.value += Math.min(ms, 250)
  while (carry.value >= 20 && stage.value === 'play') {
    carry.value -= 20
    step()
  }
})

onMounted(() => {
  reset()
  const c = sky.value.getContext('2d')
  const night = c.createLinearGradient(0, 0, 0, 260)
  night.addColorStop(0, '#151e40')
  night.addColorStop(0.7, '#394577')
  night.addColorStop(1, '#a35f7b')
  c.fillStyle = night
  c.fillRect(0, 0, 640, 338)
  c.fillStyle = '#d7e4ff'
  for (let i = 1; i < 75; i++) {
    c.globalAlpha = (i % 6 + 1) / 8
    c.fillRect((i * 371) % 640, (i * i * 23 + i * 11) % 197, 2, 2)
  }
  c.globalAlpha = 1
  const halo = c.createRadialGradient(518, 84, 0, 518, 84, 136)
  halo.addColorStop(0, '#ffd5ab')
  halo.addColorStop(1, 'rgba(255,199,160,0)')
  c.fillStyle = halo
  c.fillRect(382, 0, 258, 220)
  c.fillStyle = '#ffeac5'
  c.beginPath()
  c.arc(518, 84, 43, 0, 2 * Math.PI)
  c.fill()
  c.fillStyle = '#29365a'
  c.beginPath()
  c.moveTo(0, 148)
  c.bezierCurveTo(170, 142, 194, 275, 405, 176)
  c.bezierCurveTo(546, 110, 560, 192, 640, 151)
  c.lineTo(640, 300)
  c.lineTo(0, 300)
  c.fill()
  c.fillStyle = '#14284a'
  c.beginPath()
  c.moveTo(0, 175)
  c.quadraticCurveTo(245, 286, 451, 198)
  c.lineTo(640, 162)
  c.lineTo(640, 302)
  c.lineTo(0, 302)
  c.fill()
  for (let i = 0; i < 60; i++) {
    const x = (i * 173) % 640
    const y = 247 - Math.abs(340 - x) / 6 - (i * 117) % 52
    c.fillStyle = '#10213b'
    c.beginPath()
    c.moveTo(x, y)
    c.lineTo(x + 24, 288)
    c.lineTo(x - 24, 288)
    c.fill()
  }
  c.fillStyle = '#1c3959'
  c.fillRect(0, 284, 640, 54)
  for (let i = 0; i < 58; i++) {
    c.fillStyle = i % 3 === 0 ? '#3d5576' : '#2c496c'
    c.fillRect((i * 223 + i * i * 3) % 640, 289 + (i * 19) % 47, 5 + i % 20, 2)
  }
})

function paint(c) {
  c.drawImage(sky.value, 0, 0)
  for (const drop of drops) {
    if (drop.y < -20 || drop.gone) continue
    c.save()
    c.translate(drop.x, drop.y)
    if (drop.rain) {
      c.fillStyle = '#fd779c'
      c.beginPath()
      c.moveTo(0, -16)
      c.bezierCurveTo(2, -11, 10, -5, 10, 2)
      c.arc(0, 2, 10, 0, Math.PI)
      c.bezierCurveTo(-10, -5, -2, -11, 0, -16)
      c.fill()
      c.fillStyle = '#ffd8d5'
      c.fillRect(-6, 0, 2, 4)
    } else {
      c.fillStyle = 'rgba(255,211,97,0.2)'
      c.beginPath()
      c.arc(0, 0, 17 + 3 * Math.cos(time.value / 7), 0, 2 * Math.PI)
      c.fill()
      for (let i = -1; i <= 1; i += 2) {
        c.fillStyle = '#fff0bd'
        c.beginPath()
        c.ellipse(7 * i, -4, 7, 3.5, -i * (0.6 + 0.4 * Math.cos(time.value / 2)), 0, 2 * Math.PI)
        c.fill()
      }
      c.fillStyle = '#ffd454'
      c.beginPath()
      c.arc(0, 2, 6, 0, 2 * Math.PI)
      c.fill()
    }
    c.restore()
  }
  c.save()
  c.translate(boat.value, 285 + 2 * Math.sin(time.value / 9))
  c.fillStyle = spark.value < 0 ? '#fd779c' : '#f8ae6d'
  c.beginPath()
  c.moveTo(-40, 0)
  c.lineTo(40, 0)
  c.quadraticCurveTo(31, 20, 12, 19)
  c.lineTo(-16, 19)
  c.quadraticCurveTo(-33, 18, -40, 0)
  c.fill()
  c.fillStyle = '#7b404c'
  c.fillRect(-26, 7, 52, 4)
  c.fillRect(-15, -29, 4, 29)
  c.fillRect(-15, -30, 21, 4)
  c.fillStyle = '#fff3b3'
  c.fillRect(-3, -26, 9, 15)
  c.fillRect(-39, -2, 78, 4)
  c.fillStyle = 'rgba(255,208,92,0.25)'
  c.beginPath()
  c.arc(2, -18, 19 + Math.max(0, spark.value), 0, Math.PI * 2)
  c.fill()
  c.restore()
  if (stage.value === 'pause' || stage.value === 'lost' || stage.value === 'won') {
    c.fillStyle = 'rgba(11,17,36,0.82)'
    c.fillRect(0, 112, 640, 102)
    c.textAlign = 'center'
    c.font = 'bold 26px Inter'
    c.fillStyle = '#ffdb83'
    c.fillText(stage.value === 'pause' ? 'At anchor' : stage.value === 'won' ? 'All aboard!' : 'Nightfall', 320, 157)
    c.font = '16px Inter'
    c.fillStyle = '#f1f6ff'
    c.fillText(stage.value === 'pause' ? 'Space to resume' : 'Space for a new crossing', 320, 188)
  }
}
</script>

<template>
  <main @keydown.space.prevent="toggle" @keydown.r="reset"
    @keydown.left.prevent="steer(boat - 12)" @keydown.right.prevent="steer(boat + 12)">
    <article>
      <header>
        <h1>Firefly ferry</h1>
        <div class="space"/>
        <p class="count">{{ score }} / 12</p>
        <p class="hearts">Lives  {{ lives }}</p>
        <p>Best  {{ best }}</p>
      </header>
      <canvas ref="sky" width="640" height="338" class="hidden"/>
      <canvas id="lake" width="640" height="338" @draw="paint"
        @pointermove="steer($event.offsetX)" @pointerdown="steer($event.offsetX)"/>
      <footer>
        <section>
          <p>Catch gold fireflies. Dodge pink drops.</p>
          <p class="note">← →  or mouse   /   Space  play or pause   /   R  reset</p>
        </section>
        <div class="space"/>
        <button id="play" @click="toggle">{{ label }}</button>
      </footer>
    </article>
  </main>
</template>

<style>
main {
  background: #0c1525; color: #f1f6ff;
  align-items: center; justify-content: center; padding: 18px;
}
article { width: 640px; gap: 18px; }
header, footer { flex-direction: row; align-items: center; gap: 22px; }
section { gap: 6px; }
.space { flex: 1; }
h1 { font-size: 32px; }
.count { color: #ffdb83; font-size: 21px; font-weight: bold; }
.hearts { color: #ff98b7; font-weight: bold; }
.note { color: #a4b9d1; font-size: 14px; }
.hidden { display: none; }
#lake { cursor: crosshair; }
button {
  background: #ffdb83; color: #1c223c; outline-color: #f1f6ff;
  border-radius: 24px; padding: 13px 20px; font-weight: bold; width: 126px; border-width: 0;
}
button:hover { background: #fff3b3; }
</style>
