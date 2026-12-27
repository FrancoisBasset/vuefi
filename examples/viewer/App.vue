<script setup>
const titles = ['Copper coast', 'Saltwater', 'Lunar valley']
const frame = ref(0)
const photo = ref(null)
const path = ref('')
const zoom = ref(1)
const turn = ref(0)
const play = ref(false)
const drag = reactive({ down: false, x: 0, y: 0, left: 0, top: 0 })
const message = ref('')

function center() {
  drag.left = 0
  drag.top = 0
  drag.down = false
}

function reset() {
  turn.value = 0
  zoom.value = 1
  center()
}

function change(amount) {
  path.value = ''
  frame.value = (frame.value + amount + 3) % 3
  reset()
}

function toggle() {
  if (path.value !== '') change(0)
  play.value = !play.value
}

function animation() {
  if (photo.value.animated) photo.value.toggle()
  else {
    play.value = false
    path.value = '\\EFI\\AURORA.GIF'
    reset()
  }
}

function move(x, y) {
  if (drag.down && zoom.value > 1) {
    drag.left = Math.max(-180, Math.min(180, x - drag.x))
    drag.top = Math.max(-100, Math.min(100, y - drag.y))
  }
}

function start(x, y) {
  drag.x = x - drag.left
  drag.y = y - drag.top
  drag.down = true
}

function enlarge() {
  zoom.value = zoom.value % 3 + 1
  center()
}

setInterval(() => {
  if (play.value) change(1)
}, 3500)
</script>

<template>
  <main @keydown.left.prevent="change(-1)" @keydown.right.prevent="change(1)"
    @keydown.z="enlarge" @keydown.r="turn = (turn + 1) % 4" @keydown.s="toggle" @keydown.g="animation"
    @keydown.home="photo.value.stop()">
    <link rel="attachment" href="./aurora.gif"/>
    <article>
      <header>
        <section>
          <p class="label">{{ path ? 'FROM DISK' : 'LANDSCAPES    /    0' + (frame + 1) }}</p>
          <h1>{{ path ? (photo.animated ? 'Animated GIF' : 'Local picture') : titles[frame] }}</h1>
        </section>
        <div class="space"/>
        <button id="gif" @click="animation">{{ photo.playing ? 'Pause GIF' : photo.animated ? 'Play GIF' : 'Try GIF' }}</button>
        <label for="open">Open</label>
        <input id="open" type="file" accept=".bmp,.png,.jpg,.jpeg,.gif" v-model="path" @change="play = false; reset()"/>
      </header>
      <figure id="stage" :class="{ zoom: zoom > 1, down: drag.down }"
        @pointerdown="start($event.clientX, $event.clientY)"
        @pointermove="move($event.clientX, $event.clientY)"
        @pointerup="drag.down = false" @pointercancel="drag.down = false"
        @dblclick="enlarge">
        <img ref="photo" id="photo" :file="path"
          :src="frame === 0 ? './ember.png' : frame === 1 ? './lagoon.png' : './lunar.png'"
          @load="message = ''" @error="message = $event.error"
          :class="{ quarter: turn === 1, half: turn === 2, last: turn === 3 }"
          :style="{ width: 576 * zoom, height: 320 * zoom,
            left: (1 - zoom) * 288 + drag.left, top: (1 - zoom) * 160 + drag.top }" />
      </figure>
      <footer>
        <p v-if="message">{{ message }} · showing built-in art</p>
        <p v-else>{{ photo.naturalWidth }} × {{ photo.naturalHeight }}   /   {{ zoom * 100 }}%</p>
        <p>{{ zoom > 1 ? 'Drag to pan' : 'Double-click to zoom' }}</p>
      </footer>
      <nav>
        <button @click="change(-1)">← Prev</button>
        <button @click="change(1)">Next →</button>
        <button @click="enlarge">Zoom</button>
        <button @click="turn = (turn + 1) % 4">Rotate</button>
        <button @click="reset">Fit</button>
        <button class="accent" @click="toggle">{{ play ? 'Pause' : 'Slide show' }}</button>
      </nav>
    </article>
  </main>
</template>

<style>
main {
  background: #191923;
  color: #f1f6ff;
  align-items: center;
  justify-content: center;
  padding: 18px;
}
article { width: 576px; gap: 14px; }
header, footer, nav { flex-direction: row; align-items: center; gap: 8px; }
.space { flex: 1; }
.label { color: #f1b58b; font-size: 13px; letter-spacing: 2px; font-weight: bold; }
h1 { font-size: 30px; }
label, input { font-size: 14px; }
input { width: 154px; border-radius: 6px; border-color: #5b5567; background: #302e3a; color: white; }
figure { position: relative; width: 576px; height: 320px; overflow: hidden; background: #0c0a12; }
img { position: absolute; object-fit: contain; }
.zoom { cursor: grab; }
.down { cursor: grabbing; }
.quarter { transform: rotate(90deg) scale(0.55); }
.half { transform: rotate(180deg); }
.last { transform: rotate(270deg) scale(0.55); }
footer { justify-content: space-between; font-size: 14px; color: #c1bdcd; }
button {
  background: #383746; color: white; border-width: 0; border-radius: 7px;
  padding: 11px 15px; outline-color: #ffa978;
}
button:hover { background: #514e61; }
.accent { background: #f1b58b; color: #241519; font-weight: bold; flex: 1; }
.accent:hover { background: #ffd5b5; }
</style>
