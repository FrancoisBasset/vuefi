<script setup>
// These preferences last for one session. No firmware variables are changed.
const page = ref(0)
const contrast = ref(false)
const scale = ref(1)
const density = ref(12)
const confirm = ref(true)
const mouse = reactive({ speed: 100, acceleration: 100 })

watchEffect(() => uefi.setPointerSpeed(mouse.speed, mouse.acceleration))
const question = ref(null)
const status = ref('Settings apply to this session')

function defaults() {
  contrast.value = false
  scale.value = 1
  density.value = 12
  confirm.value = true
  mouse.speed = 100
  mouse.acceleration = 100
  page.value = 0
  status.value = 'Defaults restored'
}

function leave() {
  if (confirm.value) question.value.showModal()
  else uefi.exit()
}
</script>

<template>
  <main :class="{ high: contrast }" @keydown.r="defaults">
    <article>
      <header>
        <div class="brand">
          <div class="badge"><span /></div>
          <p>AXIS</p>
        </div>
        <p>UEFI SETUP</p>
        <p class="resolution">{{ uefi.width }} × {{ uefi.height }}</p>
      </header>
      <div class="panel">
        <nav>
          <p class="label">SETTINGS</p>
          <button :class="{ selected: page === 0 }" @click="page = 0">Display</button>
          <button id="options" :class="{ selected: page === 1 }" @click="page = 1">Session</button>
          <button id="mouse" :class="{ selected: page === 2 }" @click="page = 2">Pointer</button>
          <button :class="{ selected: page === 3 }" @click="page = 3">System</button>
        </nav>
        <section :style="{ gap: density }" :class="{ large: scale === 2 }">
          <template v-if="page === 0">
            <h1>Display</h1>
            <p class="hint">Fine-tune the console to your screen.</p>
            <div class="setting">
              <label for="contrast">High contrast</label>
              <input type="checkbox" id="contrast" v-model="contrast" />
            </div>
            <div class="setting">
              <label for="scale">Text size</label>
              <select id="scale" v-model.number="scale">
                <option value="1">Standard</option>
                <option value="2">Large</option>
              </select>
            </div>
            <div class="setting">
              <label for="gap">Spacing · {{ density }} px</label>
              <input id="gap" type="range" min="6" max="18" v-model="density" />
            </div>
          </template>
          <template v-else-if="page === 1">
            <h1>Session</h1>
            <p class="hint">These options reset when you leave setup.</p>
            <div class="setting">
              <label for="confirm">Confirm before exit</label>
              <input id="confirm" type="checkbox" v-model="confirm" />
            </div>
            <button class="restore" @click="defaults">Restore defaults</button>
          </template>
          <template v-else-if="page === 2">
            <h1>Pointer</h1>
            <p class="hint">Only relative mice in this app use these settings.</p>
            <div class="setting">
              <label for="speed">Speed · {{ uefi.pointerSensitivity }}%</label>
              <input id="speed" type="range" min="25" max="300" step="5" v-model="mouse.speed" />
            </div>
            <div class="setting">
              <label for="accel">Acceleration · {{ uefi.pointerAcceleration }}%</label>
              <input id="accel" type="range" min="0" max="200" step="5" v-model="mouse.acceleration" />
            </div>
            <button @click="mouse.speed = 100; mouse.acceleration = 100">Reset pointer</button>
          </template>
          <template v-else>
            <h1>System</h1>
            <p class="hint">Read directly from the firmware.</p>
            <div class="setting"><p>Vendor</p><p>{{ uefi.vendor }}</p></div>
            <div class="setting"><p>UEFI revision</p><p>{{ uefi.version }}</p></div>
            <div class="setting"><p>Pointer</p><p>{{ uefi.pointer ? 'Available' : 'Not detected' }}</p></div>
          </template>
        </section>
      </div>
      <footer>
        <p>{{ status }}</p>
        <button @click="defaults">R   Reset</button>
        <button class="primary" @click="leave">Exit setup</button>
      </footer>
    </article>
    <dialog ref="question">
      <h2>Exit setup?</h2>
      <p>Session settings will be cleared.</p>
      <div class="actions">
        <button @click="question.close()">Stay</button>
        <button class="primary" @click="uefi.exit()">Exit</button>
      </div>
    </dialog>
  </main>
</template>

<style>
:root {
  --ink: #e7eefb;
  --accent: #9af4c5;
  --muted: #a4b7ce;
  color: var(--ink);
  background: #0c1525;
  padding: 22px;
  align-items: center;
  justify-content: center;
}
article {
  width: 100%;
  max-width: 930px;
  background: #18263c;
  box-shadow: 0 16px 32px rgba(0,0,0,0.22);
  border-radius: 16px;
}
header, footer, .brand, .actions {
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: 18px;
}
header {
  background: linear-gradient(110deg, #193c4e, #203350);
  border-radius: 16px 16px 0 0;
  padding: 22px 26px;
  font-weight: bold;
  letter-spacing: 2px;
  font-size: 13px;
}
.brand { gap: 10px; font-size: 20px; color: var(--accent); }
.badge { width: 26px; height: 26px; border: 3px solid #9af4c5; border-radius: 50%; padding: 8px; }
.badge span { background: var(--accent); height: 10px; border-radius: 3px; }
.resolution { margin-left: auto; letter-spacing: 0; color: var(--muted); }
.panel { display: grid; grid-template-columns: 196px 1fr; min-height: 340px; }
nav { padding: 32px 16px; background: #121f33; gap: 8px; align-items: stretch; }
.label { color: var(--muted); font-size: 12px; letter-spacing: 2px; padding: 6px 12px; }
button, select, input {
  background: #253953;
  color: var(--ink);
  border: 0;
  padding: 10px 16px;
  border-radius: 7px;
  outline-color: #7a9bff;
  cursor: pointer;
}
nav button { background: transparent; text-align: left; }
button:hover, input:hover, select:hover { background: #385074; }
button:active { background: #4a6284; }
button.selected { background: #244c50; color: var(--accent); font-weight: bold; }
section { padding: 28px 34px; }
h1 { font-size: 30px; color: white; }
.hint, footer p { font-size: 15px; color: var(--muted); }
.setting { flex-direction: row; align-items: center; justify-content: space-between; height: 54px; }
input[type=checkbox] { width: 24px; height: 24px; padding: 0; border: 1px solid #7295bb; }
input[type=range] { width: 180px; padding: 0; background: transparent; color: var(--accent); }
select { width: 180px; }
footer { height: 78px; padding: 14px 26px; }
footer p { flex: 1; }
.primary { background: var(--accent); color: #0d392d; font-weight: bold; }
.primary:hover { background: #cdffe4; }
.large .setting { font-size: 19px; }
.high article, .high section, .high nav, .high footer { background: black; color: white; }
.high .label, .high .hint, .high footer p { color: white; }
dialog { background: #18263c; color: white; padding: 28px; gap: 22px; border: 1px solid #436688; border-radius: 12px; }
.actions { justify-content: end; }
@media (max-width: 840px) {
  .panel { grid-template-columns: 170px 1fr; }
  section { padding: 26px; }
}
</style>
