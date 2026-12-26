<script setup>
const canvas = ref(null)
const time = ref(0)
const started = ref(false)

function paint() {
  const c = canvas.value.getContext('2d')
  const g = c.createLinearGradient(0, 0, canvas.value.width, 0)
  g.addColorStop(0, '#1c334f')
  g.addColorStop(1, '#42b883')
  c.fillStyle = g
  c.fillRect(0, 0, 350, 220)
  c.fillStyle = 'white'
  c.beginPath()
  c.arc(175, 85, 54, 0, Math.PI * 2)
  c.fill()
  c.lineWidth = 4
  c.strokeStyle = 'white'
  c.beginPath()
  c.moveTo(20, 65)
  c.bezierCurveTo(20, 180, 320, 170, 325, 70)
  c.stroke()
  c.font = 'bold 22px sans-serif'
  c.textAlign = 'center'
  c.fillText('Native canvas', 175, 190)
}

function move(delta) {
  if (!started.value || time.value >= 300) return
  time.value = Math.min(300, time.value + delta)
  const c = canvas.value.getContext('2d')
  c.fillStyle = '#fdc260'
  c.fillRect(25, 205, time.value, 5)
}

onMounted(paint)
onFrame(move)
</script>
<template>
  <main>
    <canvas ref="canvas" width="350" height="220"/>
    <button @click="started = true">Draw</button>
  </main>
</template>
<style>
main { background: #101523; color: white; }
</style>
