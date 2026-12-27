<script setup>
const items = uefi.devices
const selected = ref(0)
const volume = ref(0)
const confirm = ref(false)

function next() {
  if (items.length) selected.value = (selected.value + 1) % items.length
}

function previous() {
  if (items.length) selected.value = (selected.value + items.length - 1) % items.length
}

function refresh() {
  uefi.refresh()
  volume.value = 0
  confirm.value = false
}

function change() {
  if (uefi.volumes.length) volume.value = (volume.value + 1) % uefi.volumes.length
  confirm.value = false
}

function save() {
  if (!uefi.volumes.length || uefi.volumes[volume.value].readOnly) return
  if (confirm.value) {
    uefi.exportDiagnostics(volume.value)
    confirm.value = false
  } else confirm.value = true
}
</script>

<template>
  <main
    @keydown.left.prevent="previous"
    @keydown.right.prevent="next"
    @keydown.f5="refresh"
    @keydown.f6="change"
    @keydown.f7="save"
  >
    <article>
      <header>
        <div>
          <p class="label">FIRMWARE / PCI</p>
          <h1>Hardware report</h1>
        </div>
        <div class="space" />
        <div class="driver">
          <p>Audio output</p>
          <h2>{{ uefi.audioDevice }}</h2>
        </div>
      </header>
      <section>
        <nav>
          <button @click="previous" :disabled="items.length < 2">←</button>
          <p>
            Device {{ items.length ? selected + 1 : 0 }} / {{ items.length
            }}{{ uefi.devicesTruncated ? '+' : '' }}
          </p>
          <button @click="next" :disabled="items.length < 2">→</button>
          <div class="space" />
          <p v-if="items.length" class="label">{{ items[selected].type }}</p>
        </nav>
        <div v-if="items.length" class="data">
          <div>
            <p>PCI ID</p>
            <h2 id="pci">{{ items[selected].id }}</h2>
          </div>
          <div>
            <p>Class</p>
            <h2>{{ items[selected].classId }}</h2>
          </div>
          <div>
            <p>Codec</p>
            <h2>{{ items[selected].codec ? items[selected].codec : '—' }}</h2>
          </div>
          <div>
            <p>Driver</p>
            <h2>{{ items[selected].driver }}</h2>
          </div>
          <div>
            <p>PCM</p>
            <h2>{{ items[selected].rate }} Hz</h2>
          </div>
          <div>
            <p>Pin / Mixer / DAC</p>
            <h2>{{ items[selected].pin }} / {{ items[selected].mixer }} / {{ items[selected].dac }}</h2>
          </div>
        </div>
        <p v-if="items.length" class="result" id="status">{{ items[selected].status }}</p>
        <h2 v-else>No PCI audio or network device reported</h2>
      </section>
      <section class="save">
        <p>Save a hardware report on a writable test drive. Existing files are kept.</p>
        <nav>
          <button @click="refresh">F5 Refresh</button>
          <button id="volume" class="drive" @click="change">
            {{ uefi.volumes.length ? 'F6  ' + uefi.volumes[volume].name : 'No volume' }}
          </button>
          <button
            class="primary"
            id="save"
            @click="save"
            :disabled="!uefi.volumes.length || uefi.volumes[volume].readOnly"
          >
            {{ confirm ? 'F7  Confirm' : 'F7  Export' }}
          </button>
        </nav>
        <p v-if="confirm">Press F7 again to write a new VUEFIxxx.TXT file. F5 cancels.</p>
        <p v-else id="message">{{ uefi.status }}</p>
      </section>
      <footer>
        <p>← → Select device</p>
        <p>Esc Exit</p>
      </footer>
    </article>
  </main>
</template>

<style>
main {
  background: #10232c;
  color: #e7f2ef;
  align-items: center;
  justify-content: center;
  padding: 18px;
}
article {
  width: 690px;
  gap: 16px;
}
header,
footer,
nav {
  flex-direction: row;
  align-items: center;
  gap: 14px;
}
footer {
  justify-content: space-between;
}
.space,
.drive {
  flex: 1;
}
.drive {
  text-overflow: ellipsis;
  white-space: nowrap;
  overflow: hidden;
}
.driver {
  align-items: flex-end;
}
section {
  padding: 18px;
  gap: 14px;
  background: #1c3541;
  border-radius: 12px;
}
.data {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 12px;
}
h1 {
  font-size: 32px;
}
h2 {
  font-size: 20px;
}
p {
  color: #bbd0d5;
  font-size: 15px;
}
.label {
  color: #75e0bd;
  font-weight: bold;
}
.result {
  color: #f9d690;
}
button {
  padding: 10px 16px;
  border-width: 0;
  border-radius: 6px;
  background: #30505c;
  color: white;
  outline-color: #ffce89;
}
button:hover {
  background: #426476;
}
.primary {
  background: #75e0bd;
  color: #10232c;
}
button:disabled {
  background: #243f4b;
  color: #abc0c8;
}
</style>
