<script setup>
const transfer = useDownload()
const network = useNetwork()
const source = ref('http://10.0.2.2:8181/cove.mp4')
const selected = ref(0)
const confirm = ref(false)

onMounted(() => {
  if (network.interface === 'preview') source.value = 'http://127.0.0.1:8181/cove.mp4'
})
function inspect() {
  confirm.value = false
  transfer.prepare(source.value)
}
function change() {
  if (transfer.active) return
  confirm.value = false
  if (uefi.volumes.length) selected.value = (selected.value + 1) % uefi.volumes.length
}
function refresh() {
  if (transfer.active) return
  confirm.value = false
  uefi.refresh()
  selected.value = 0
}
function save() {
  if (!transfer.ready || !uefi.volumes.length || uefi.volumes[selected.value].readOnly) return
  if (confirm.value) {
    confirm.value = false
    transfer.save(selected.value)
  } else confirm.value = true
}
function stop() {
  confirm.value = false
  transfer.cancel()
}
function verify() {
  confirm.value = false
  transfer.verify()
}
</script>

<template>
  <main @keydown.f5="refresh" @keydown.f6="change" @keydown.f7="save">
    <article>
      <header>
        <div>
          <strong>VUEFI / FILE TRANSFER</strong>
          <h1>Downloads</h1>
        </div>
        <span>{{ network.interface }} · {{ network.status }}</span>
      </header>
      <div class="row">
        <input aria-label="Source URL" v-model="source" :disabled="transfer.active || transfer.ready" />
        <button id="inspect" :disabled="transfer.active || transfer.ready" @click="inspect">Inspect</button>
      </div>
      <section>
        <header>
          <h2>{{ transfer.name ? transfer.name : transfer.status }}</h2>
          <p>{{ transfer.receivedKiB }} / {{ transfer.totalKiB }} KiB</p>
        </header>
        <progress :value="transfer.progress" max="100" />
        <p v-if="transfer.error" class="error">{{ transfer.error }}</p>
        <p v-else-if="transfer.status === 'saved'" class="saved">
          New file saved. Rename the .BIN copy on your computer.
        </p>
        <p v-else-if="transfer.status === 'verified'" class="verified">
          All bytes received. No file was written.
        </p>
        <p v-else-if="transfer.ready" class="ready">{{ transfer.type }} · Ready to verify or save</p>
        <p v-else>Use vuefi network --demo for a local file, or enter your own URL.</p>
        <div class="row">
          <button id="verify" @click="verify" :disabled="!transfer.ready">Verify only</button>
          <button id="stop" @click="stop" :disabled="!transfer.active && !transfer.ready">Cancel</button>
        </div>
      </section>
      <div class="row">
        <button id="scan" @click="refresh" :disabled="transfer.active">F5 Scan</button>
        <button id="dest" @click="change" :disabled="transfer.active || uefi.volumes.length < 2">
          {{ uefi.volumes.length ? 'F6  ' + uefi.volumes[selected].name : 'No volume' }}
        </button>
        <button
          id="save"
          @click="save"
          :disabled="!transfer.ready || !uefi.volumes.length || uefi.volumes[selected].readOnly"
        >
          {{ confirm ? 'F7 Confirm' : 'F7 Save copy' }}
        </button>
      </div>
      <p v-if="confirm" class="confirm">Confirm a new .BIN file on the selected volume. F5 cancels.</p>
      <p v-else-if="network.interface === 'preview'">
        Preview supports Verify only. No access to host disks.
      </p>
      <p v-else-if="uefi.volumes.length > 0 && !uefi.volumes[selected].readOnly">
        {{ uefi.volumes[selected].freeMiB }} MiB free · Save only to your test drive.
      </p>
      <p v-else>Read-only volume. Use Verify only, or select a writable test drive.</p>
    </article>
  </main>
</template>
<style>
main {
  background: #102127;
  color: white;
  align-items: center;
  justify-content: center;
  accent-color: #9de8d0;
}
article {
  width: 582px;
  gap: 16px;
}
header,
.row {
  flex-direction: row;
  align-items: center;
  gap: 12px;
}
header {
  justify-content: space-between;
}
section {
  padding: 21px;
  gap: 16px;
  background: #1d353f;
  border-radius: 12px;
}
strong,
.ready {
  color: #a4e7d4;
}
strong {
  letter-spacing: 1px;
  font-size: 13px;
}
p,
span {
  margin: 0;
  color: #bbd0d5;
  font-size: 15px;
}
h1,
h2 {
  margin: 0;
  font-size: 32px;
}
h2 {
  font-size: 21px;
}
input,
button {
  color: white;
  background: #274652;
  padding: 11px 16px;
  border: 0;
  border-radius: 6px;
}
input {
  flex: 1;
  background: #172f38;
  border: 1px solid #58737b;
}
#inspect,
#save {
  color: #11242c;
  background: #9de8d0;
}
button:hover {
  background: #45677a;
}
button:disabled,
#save:disabled,
#inspect:disabled {
  background: #253941;
  color: #8e9ba0;
}
#dest {
  flex: 1;
}
progress {
  width: 100%;
  height: 12px;
}
.error {
  color: #ff9a87;
}
.saved {
  color: #95f7be;
}
.verified {
  color: #99cafa;
}
.confirm {
  color: #ffcf80;
}
</style>
