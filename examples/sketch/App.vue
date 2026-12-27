<script setup>
// Both canvases live for the duration of this session. The hidden one
// preserves the bitmap from just before the current stroke.
const paper = ref(null)
const previous = ref(null)
const brush = paper.value.getContext('2d')
const backup = previous.value.getContext('2d')
const tools = ['Brush', 'Line', 'Rectangle', 'Ellipse', 'Eraser']
const palette = ['#1b2b47', '#0f847a', '#8cc3aa', '#fac467', '#ec7355', '#c34b78', '#6555a1', '#ffffff']
const color = ref('#1b2b47')
const size = ref(8)
const tool = ref(0)
const undo = ref(false)
const redo = ref(false)
const pen = reactive({ down: false, x: 0, y: 0 })

function remember() {
  backup.clearRect(0, 0, 580, 348)
  backup.drawImage(paper.value, 0, 0)
  undo.value = true
  redo.value = false
}

function restore() {
  brush.clearRect(0, 0, 580, 348)
  brush.drawImage(previous.value, 0, 0)
}

function swap() {
  if (!undo.value || pen.down) return
  const pixels = brush.getImageData(0, 0, paper.value.width, paper.value.height)
  restore()
  backup.putImageData(pixels, 0, 0)
  redo.value = !redo.value
}

function blank() {
  if (pen.down) return
  remember()
  brush.clearRect(0, 0, 580, 348)
}

function move(x, y) {
  if (!pen.down) return
  if (tool.value > 0 && tool.value < 4) restore()
  brush.save()
  brush.fillStyle = color.value
  brush.strokeStyle = color.value
  brush.lineWidth = size.value
  brush.lineCap = 'round'
  if (tool.value === 4) brush.globalCompositeOperation = 'destination-out'
  brush.beginPath()
  if (tool.value === 2) {
    brush.strokeRect(pen.x, pen.y, x - pen.x, y - pen.y)
  } else if (tool.value === 3) {
    brush.ellipse((pen.x + x) / 2, (pen.y + y) / 2,
      Math.abs(x - pen.x) / 2, Math.abs(y - pen.y) / 2, 0, 0, Math.PI * 2)
    brush.stroke()
  } else {
    if (pen.x === x && pen.y === y) {
      brush.arc(x, y, size.value / 2, 0, Math.PI * 2)
      brush.fill()
    } else {
      brush.moveTo(pen.x, pen.y)
      brush.lineTo(x, y)
      brush.stroke()
    }
    if (tool.value !== 1) {
      pen.x = x
      pen.y = y
    }
  }
  brush.restore()
}

function start(x, y) {
  remember()
  pen.x = x
  pen.y = y
  pen.down = true
  move(x, y)
}

function choose(ink) {
  color.value = ink
  if (tool.value === 4) tool.value = 0
}

function seed() {
  brush.save()
  brush.beginPath()
  brush.arc(290, 174, 136, 0, Math.PI * 2)
  brush.clip()
  const sky = brush.createLinearGradient(0, 42, 0, 250)
  sky.addColorStop(0, '#f7d8ad')
  sky.addColorStop(1, '#fff3d4')
  brush.fillStyle = sky
  brush.fillRect(0, 0, 580, 348)
  brush.fillStyle = '#ec7355'
  brush.beginPath()
  brush.arc(325, 128, 54, 0, Math.PI * 2)
  brush.fill()
  for (let i = 0; i < 3; i++) {
    brush.fillStyle = i === 0 ? '#8cc3aa' : i === 1 ? '#0f847a' : '#1b2b47'
    brush.beginPath()
    brush.moveTo(130, 170 + i * 20)
    brush.bezierCurveTo(240, 66 + 98 * i, 298, 300 - 42 * i, 454, 146 + i * 44)
    brush.lineTo(460, 348)
    brush.lineTo(130, 348)
    brush.fill()
  }
  brush.restore()
}

onMounted(seed)
</script>

<template>
  <main @keydown.ctrl.z.prevent="swap" @keydown.ctrl.y.prevent="swap"
    @keydown.b="tool = 0" @keydown.e="tool = 4">
    <article>
      <header>
        <svg width="42" height="42" viewBox="0 0 42 42">
          <defs>
            <clipPath id="disk"><circle cx="21" cy="21" r="20" /></clipPath>
            <mask id="cut">
              <rect width="42" height="42" fill="white" />
              <circle cx="30" cy="13" r="5" fill="black" />
            </mask>
          </defs>
          <g clip-path="url(#disk)" mask="url(#cut)">
            <rect width="42" height="42" fill="#ec7355"/>
            <path d="M0 11 Q18 28 42 18 V42 H0Z" fill="#0f847a"/>
            <path d="M0 25 Q24 40 42 24 V42 H0Z" fill="#1b2b47"/>
          </g>
        </svg>
        <h1>Ink &amp; paper</h1>
        <div class="space"/>
        <button id="undo" :disabled="!undo" @click="swap">{{ redo ? 'Redo' : 'Undo' }}</button>
        <button id="clear" @click="blank">Clear</button>
      </header>
      <section>
        <aside>
          <p>TOOLS</p>
          <button v-for="(label, i) in tools" :key="label" :id="'tool' + i"
            :class="{ active: tool === i }" @click="tool = i">{{ label }}</button>
          <div class="space"/>
          <label for="width">{{ size }} px</label>
          <input type="range" id="width" min="1" max="40" v-model="size" />
        </aside>
        <canvas id="paper" ref="paper" width="580" height="348"
          @pointerdown.left="start($event.offsetX, $event.offsetY)"
          @pointermove="move($event.offsetX, $event.offsetY)"
          @pointerup="pen.down = false" @pointercancel="pen.down = false" />
        <canvas ref="previous" width="580" height="348" class="hidden"/>
      </section>
      <footer>
        <label for="mix">COLOR</label>
        <input type="color" id="mix" v-model="color" @change="choose(color)"/>
        <div class="space"/>
        <button v-for="(ink, i) in palette" :key="ink" :id="'ink' + i" :title="ink"
          class="chip" :class="{ chosen: color === ink }" :style="{ backgroundColor: ink }"
          @click="choose(ink)" :aria-label="'Use ' + ink">{{ color === ink ? '•' : '' }}</button>
      </footer>
      <p class="hint">B · Brush     /     E · Eraser     /     Ctrl Z · Undo or redo     /     Session only</p>
    </article>
  </main>
</template>

<style>
main {
  background: #e8e7df; color: #1b2b47;
  align-items: center; justify-content: center; padding: 18px;
}
article { width: 728px; gap: 16px; }
header, section, footer { flex-direction: row; align-items: center; gap: 12px; }
h1 { font-size: 30px; }
.space { flex: 1; }
aside { width: 136px; height: 348px; gap: 9px; }
p, label { color: #526170; font-weight: bold; font-size: 13px; letter-spacing: 1px; }
button {
  background: #f9f8f2; color: #1b2b47; border-width: 0; border-radius: 7px;
  padding: 11px 20px; font-size: 16px; outline-color: #235a99;
}
button:hover { background: white; }
button:disabled { background: #deddd5; color: #535454; opacity: 1; }
aside button { width: 128px; text-align: left; }
.active { background: #1b2b47; color: white; }
.active:hover { background: #304466; }
canvas { background: white; cursor: crosshair; }
.hidden { display: none; }
input { width: 128px; color: #0f847a; }
#mix { width: 68px; height: 38px; }
.chip { width: 44px; height: 38px; padding: 0; border: 2px solid #e8e7df; border-radius: 10px; }
.chosen { border-color: #1b2b47; border-width: 3px; color: #1b2b47; font-size: 22px; }
#ink0 { color: white; }
.hint { color: #53606a; font-size: 14px; font-weight: normal; letter-spacing: 0; text-align: center; }
</style>
