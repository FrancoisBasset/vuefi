<script setup>
// This scratchpad keeps its checkpoint, clipboard and undo stack in RAM.
const paper = ref(null)
const text = ref('A clear morning\n\nWe followed the shoreline until we reached a small stone pier.\n\nThe tide was low. Three gulls circled the bay.')
const checkpoint = ref(text.value)
const history = ref([])
const future = ref([])
const clips = ['[ ] ', 'Observation · ', 'Next stop · ']
const moving = ref(false)
const replay = ref(false)
const message = ref('Ready')
const changed = computed(() => text.value !== checkpoint.value)

watch(text, (current, previous) => {
  if (replay.value) {
    replay.value = false
    return
  }
  if (history.value.length >= 12) history.value.shift()
  history.value.push(previous)
  future.value = []
  message.value = 'Editing'
})

function undo() {
  if (!history.value.length) return
  replay.value = true
  future.value.push(text.value)
  text.value = history.value[history.value.length - 1]
  history.value.pop()
  message.value = 'Undone'
  paper.value.focus()
}

function redo() {
  if (!future.value.length) return
  replay.value = true
  history.value.push(text.value)
  text.value = future.value[future.value.length - 1]
  future.value.pop()
  message.value = 'Redone'
  paper.value.focus()
}

function insert(clip) {
  const start = paper.value.selectionStart
  const end = paper.value.selectionEnd
  if (text.value.length + clip.length - (end - start) > 2047) {
    message.value = 'Note is full'
    return
  }
  text.value = text.value.slice(0, start) + clip + text.value.slice(end)
  paper.value.setSelectionRange(start + clip.length, start + clip.length)
}

function mark() {
  checkpoint.value = text.value
  message.value = 'Snapshot in RAM'
  paper.value.focus()
}

function restore() {
  text.value = checkpoint.value
  paper.value.focus()
}
</script>

<template>
  <main @keydown.ctrl.z.exact.prevent="undo" @keydown.ctrl.shift.z.prevent="redo"
    @keydown.ctrl.y.prevent="redo" @keydown.ctrl.s.prevent="mark" @keydown.f6="mark">
    <article>
      <header>
        <div class="brand"><div class="seal"><span/><span/><span/></div><h1>Daybook</h1></div>
        <p>{{ changed ? 'Edited' : 'At snapshot' }}</p>
        <button id="mark" class="primary" @click="mark">Snapshot   F6</button>
      </header>
      <section>
        <div class="page">
          <textarea id="note" ref="paper" autofocus v-model="text" rows="12" maxlength="2047"
            :class="{ target: moving }" placeholder="Begin a note..."
            @dragover.prevent @drop="insert($event.dataTransfer.data)" />
          <footer>
            <p>{{ message }}</p>
            <p>{{ paper.selectionEnd - paper.selectionStart }} selected</p>
            <p>{{ text.length }} / 2047</p>
          </footer>
        </div>
        <aside>
          <p>EDIT</p>
          <div class="row">
            <button id="undo" :disabled="!history.length" @click="undo">Undo</button>
            <button id="redo" :disabled="!future.length" @click="redo">Redo</button>
          </div>
          <button :disabled="!changed" @click="restore">Restore snapshot</button>
          <p>INSERT</p>
          <button v-for="(clip, i) in clips" :key="clip" :id="'clip'+i" class="clip"
            draggable="true" :data-drag="clip" @dragstart="moving = true" @dragend="moving = false"
            @click="insert(clip)">{{ clip }}</button>
          <span>Click or drag a clip onto the page.</span>
        </aside>
      </section>
      <footer>
        <p>Ctrl+C   Copy      Ctrl+X   Cut      Ctrl+V   Paste</p>
        <p>Session only   /   RAM</p>
      </footer>
    </article>
  </main>
</template>

<style>
main {
  padding: 18px;
  background: #e6e5de;
  color: #102b2b;
  justify-content: center;
  align-items: center;
}
article { width: 100%; max-width: 930px; background: #f7f6f1; padding: 26px; border-radius: 16px; gap: 20px; }
header, footer, .brand, .row { flex-direction: row; align-items: center; gap: 12px; }
header p { margin-left: auto; font-size: 14px; color: #5d675f; }
h1 { font-size: 24px; }
.seal { width: 25px; padding: 7px 5px; background: #c75830; border-radius: 3px; gap: 3px; }
.seal span { height: 2px; background: white; }
.seal span:last-child { width: 8px; }
section { display: grid; grid-template-columns: 1fr 184px; gap: 20px; }
.page { gap: 12px; }
textarea {
  width: 100%;
  height: 344px;
  padding: 20px;
  font-size: 17px;
  line-height: 25px;
  border: 1px solid #d6d6c9;
  border-radius: 8px;
  color: #273836;
  outline-color: #297464;
}
textarea.target { background: #ecf8f2; border-color: #207052; }
aside { gap: 9px; }
aside p { font-size: 12px; letter-spacing: 2px; color: #69756e; font-weight: bold; margin-top: 6px; }
aside span { font-size: 14px; line-height: 20px; color: #54635a; }
button {
  background: #fff;
  border: 1px solid #c4c7bf;
  border-radius: 6px;
  padding: 10px 12px;
  font-size: 15px;
  color: #102b2b;
}
aside button { width: 100%; }
.row button { width: 86px; }
button:hover { background: #e2eee7; }
button:disabled { color: #636b63; background: #eeeee7; opacity: 1; }
.primary { background: #185948; color: white; border-width: 0; font-weight: bold; }
.primary:hover { background: #297462; }
.clip { text-align: left; cursor: grab; }
.clip:active { cursor: grabbing; }
footer { justify-content: space-between; font-size: 13px; color: #596961; }
</style>
