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
  if (mode.value === 2 && film.value.currentFrame !== last.value) {
    pictures.value++
    last.value = film.value.currentFrame
  }
  peak.value = Math.max(peak.value, ms)
})
</script>
<template>
  <main @keydown.f1="start(1)" @keydown.f2="start(2)">
    <h1>Refresh rate</h1>
    <p>F1   Small changes     F2   Film at 800 × 450</p>
    <p>{{ frames }} frames   ·   {{ elapsed }} ms   ·   {{ peak }} ms peak   ·   {{ uefi.memory }} MiB free</p>
    <div v-if="done" class="bars">
      <div class="count" :style="{ width: frames + 'px' }" />
      <div class="time" :style="{ width: elapsed / 10 + 'px' }" />
      <div class="peak" :style="{ width: peak + 'px' }" />
      <div class="free" :style="{ width: uefi.memory + 'px' }" />
      <div class="pictures" :style="{ width: pictures + 1 + 'px' }" />
    </div>
    <div v-else class="bars"><div :style="{ width: (frames * 3 + 1) + 'px' }"/></div>
    <video ref="film" v-if="mode === 2" width="800" height="450" autoplay loop muted src="./flight.mp4" />
  </main>
</template>
<style>
main { background: #101520; color: white; gap: 8px; padding: 14px; align-items: flex-start; }
.bars { width: 720px; height: 30px; gap: 2px; }
.bars div { height: 4px; background: #7a8aa8; }
.bars .count { background: #e7fa79; }
.bars .time { background: #a7ef89; }
.bars .peak { background: #ffad95; }
.bars .free { background: #83d6fe; }
.bars .pictures { background: #cf83fe; }
</style>
