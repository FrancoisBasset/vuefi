<script setup>
const reverse = ref(false)
const level = ref(35)
const tapped = ref(false)
function bend(c) {
  c.lineWidth = 12
  c.lineCap = 'round'
  c.lineJoin = 'bevel'
  const light = c.createRadialGradient(reverse.value ? 152 : 52,80,8,105,104,97)
  light.addColorStop(0, '#ffeec5')
  light.addColorStop(0.5, '#ff926b')
  light.addColorStop(1, '#be377c')
  c.fillStyle = light
  c.beginPath()
  c.arc(105,104,84,0,Math.PI*2)
  c.fill()
  c.strokeStyle = '#17364c'
  c.beginPath()
  c.moveTo(24,152)
  c.arcTo(105,20,186,152,reverse.value ? 32 : 12)
  c.lineTo(186,152)
  c.lineTo(24,152)
  c.stroke()
  c.strokeStyle = 'white'
  c.lineWidth = 5
  c.setLineDash([12,10])
  c.lineDashOffset = reverse.value ? 11 : 0
  c.stroke()
}
</script>
<template>
  <main @keydown.r="reverse=!reverse" @keydown.l="level=level===35?78:35">
    <article>
      <h1>Waypoints</h1>
      <section>
        <svg id="map" width="210" height="210" viewBox="0 0 210 210">
          <defs>
            <linearGradient id="tint" x2="50%" spreadMethod="reflect"
              :gradientTransform="`rotate(${reverse ? 55 : 0} .5 .5)`">
              <stop offset="0" stop-color="#14878c"/>
              <stop offset="1" stop-color="#82d8ac"/>
            </linearGradient>
          </defs>
          <circle cx="105" cy="105" r="85" fill="none" stroke="#dbe4eb" stroke-width="14"/>
          <circle cx="105" cy="105" r="85" fill="none" stroke="url(#tint)" stroke-width="14"
            stroke-linecap="round" pathLength="100" stroke-dasharray="100 100"
            :stroke-dashoffset="100-level" transform="rotate(-90 105 105)"/>
          <path :d="`M44 105 a61 ${reverse?24:48} 0 0 ${reverse?0:1} 122 0 Z`"
            :fill="tapped?'#be377c':'#17364c'" @click="tapped=!tapped"/>
          <g :transform="`skewX(${reverse?8:0})`">
            <path d="M56 105 H154" stroke="#ff926b" stroke-width="8"
              :stroke-dasharray="[reverse?4:12,6]"/>
          </g>
        </svg>
        <canvas id="art" width="210" height="210" @draw="bend"/>
      </section>
      <nav>
        <button @click="reverse=!reverse">R   Reverse</button>
        <button @click="level=level===35?78:35">L   Level</button>
        <p>{{level}}%   /   {{tapped?'selected':'ready'}}</p>
      </nav>
    </article>
  </main>
</template>
<style>
main{background:#e8eef4;padding:32px;color:#17364c}
article{width:508px;padding:24px;gap:12px;background:white;border-radius:20px}
section,nav{display:flex;align-items:center;justify-content:space-between}
button{color:white;background:#17364c;padding:12px;border:0;border-radius:8px}
</style>
