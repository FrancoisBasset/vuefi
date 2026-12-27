<script setup>
// A visual benchmark. Widths below are real measurements in screen pixels
// so a QMP screenshot can be read without instrumenting the firmware.
const mode = ref(0)
const elapsed = ref(0)
const frames = ref(0)
const film = ref(null)
const last = ref(0)
const pictures = ref(0)
const peak = ref(0)
const warmup = ref(0)
const done = computed(() => elapsed.value >= 4000)

function draw(c) {
  const phase = frames.value * Math.PI / 75
  const glow = c.createRadialGradient(105 + 56 * Math.sin(phase), 65, 8, 105, 105, 95)
  glow.addColorStop(0, '#ffeec5')
  glow.addColorStop(1, '#be377c')
  c.fillStyle = glow
  c.beginPath()
  c.arc(105, 105, 95, 0, Math.PI * 2)
  c.fill()
  c.strokeStyle = 'white'
  c.lineWidth = 6
  c.lineCap = 'round'
  c.lineDashOffset = -frames.value
  c.setLineDash([12,10])
  c.beginPath()
  c.moveTo(32, 132)
  c.arcTo(105, 18, 178, 132, 22)
  c.lineTo(178, 132)
  c.closePath()
  c.stroke()
}

function start(which) {
  mode.value = which
  warmup.value = 0
  elapsed.value = 0
  frames.value = 0
  pictures.value = 0
  peak.value = 0
}

onFrame(ms => {
  if (!mode.value || done.value) return
  if (warmup.value < 500) {
    warmup.value += ms
    last.value = film.value.currentFrame
    return
  }
  elapsed.value += ms
  frames.value++
  if ((mode.value === 2 || mode.value === 4) && film.value.currentFrame !== last.value) {
    pictures.value++
    last.value = film.value.currentFrame
  }
  peak.value = Math.max(peak.value, ms)
})
</script>
<template>
  <main @keydown.f1="start(1)" @keydown.f2="start(2)" @keydown.f3="start(3)" @keydown.f4="start(4)">
    <h1>Refresh rate</h1>
    <p>F1   Small changes     F2   Film at 800 × 450     F3   Paths     F4   Film and paths</p>
    <p>{{ frames }} frames   ·   {{ elapsed }} ms   ·   {{ peak }} ms peak   ·   {{ uefi.memory }} MiB free</p>
    <div v-if="done" class="bars">
      <div class="count" :style="{ width: frames + 'px' }" />
      <div class="time" :style="{ width: elapsed / 10 + 'px' }" />
      <div class="peak" :style="{ width: peak + 'px' }" />
      <div class="free" :style="{ width: uefi.memory + 'px' }" />
      <div class="pictures" :style="{ width: pictures + 1 + 'px' }" />
    </div>
    <div v-else class="bars"><div :style="{ width: (frames * 3 + 1) + 'px' }"/></div>
    <section>
      <video ref="film" v-if="mode === 2 || mode === 4" width="800" height="450" autoplay loop muted src="./flight.mp4" />
      <aside v-if="mode >= 3">
        <svg width="210" height="210">
          <circle cx="105" cy="105" r="85" fill="none" stroke="#14878c" stroke-width="14"
            stroke-linecap="round" pathLength="100" stroke-dasharray="65 35"
            :stroke-dashoffset="frames % 100" />
          <path :d="`M44 105 a61 ${24 + frames % 48} 0 0 1 122 0 Z`" fill="#82d8ac"/>
        </svg>
        <canvas width="210" height="210" @draw="draw"/>
      </aside>
    </section>
  </main>
</template>
<style>
main { background: #101520; color: white; gap: 8px; padding: 14px; align-items: flex-start; }
section { display: flex; gap: 12px; }
.bars { width: 720px; height: 30px; gap: 2px; }
.bars div { height: 4px; background: #7a8aa8; }
.bars .count { background: #e7fa79; }
.bars .time { background: #a7ef89; }
.bars .peak { background: #ffad95; }
.bars .free { background: #83d6fe; }
.bars .pictures { background: #cf83fe; }
</style>
