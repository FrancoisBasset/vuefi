<script setup>
const length = ref(70)
function draw(ctx) {
  ctx.fillStyle = '#113d39'
  ctx.fillRect(0, 0, 216, 180)
  ctx.translate(108, 90)
  for (let i = 0; i < 12; i++) {
    ctx.rotate(Math.PI / 6)
    ctx.fillStyle = i % 2 === 0 ? '#acf4cf' : '#f5ae69'
    ctx.fillRect(-3, 10, 6, length.value)
  }
}
</script>
<template>
  <section>
    <div>
      <figure>
        <canvas width="216" height="180" @draw="draw"/>
        <figcaption>Canvas 2D</figcaption>
      </figure>
      <figure>
        <svg width="216" height="180" viewBox="0 0 216 180">
          <rect width="216" height="180" fill="#d2eee0"/>
          <circle cx="108" cy="90" :r="length" fill="#156358"/>
          <circle cx="108" cy="90" :r="length/2" fill="#f5ae69" />
        </svg>
        <figcaption>Inline SVG</figcaption>
      </figure>
    </div>
    <label for="size">Radius · {{ length }} px</label>
    <input type="range" id="size" v-model="length" min="10" max="75"/>
  </section>
</template>
<style>
section { gap: 20px; }
div { flex-direction: row; justify-content: space-between; gap: 16px; }
figure { margin: 0; gap: 8px; }
canvas, svg { border-radius: 10px; }
input { width: 100%; }
label, figcaption { font-weight: bold; }
</style>
