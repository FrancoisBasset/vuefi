<script setup>
const storage = ref(false)

function inspect() {
  uefi.refresh()
  storage.value = !storage.value
}
</script>

<template>
  <main>
    <section>
      <p class="label">VUEFI    /    SYSTEM REPORT</p>
      <h1>{{ storage ? 'Application volume' : 'Firmware diagnostics' }}</h1>
      <div v-if="!storage" class="panel">
        <div class="line"><p>Firmware</p><p class="result">{{ uefi.vendor }}</p></div>
        <div class="line"><p>UEFI revision</p><p class="result">{{ uefi.version }}</p></div>
        <div class="line"><p>Graphics output</p><p class="result">{{ uefi.width }} × {{ uefi.height }}</p></div>
        <div class="line">
          <p>Conventional memory at launch</p>
          <p class="result" v-if="uefi.memory >= 0">{{ uefi.memory }} MiB</p>
          <p class="warn" v-else>Unavailable</p>
        </div>
        <div class="line">
          <p>Pointer protocol</p>
          <p class="result">{{ uefi.pointer ? 'Exposed' : 'Unavailable' }}</p>
        </div>
        <div class="line"><p>Firmware time</p><p class="result">{{ uefi.date }} / {{ uefi.clock }}</p></div>
      </div>
      <div v-else class="panel">
        <div class="line"><p>Current path</p><p class="result">{{ uefi.path }}</p></div>
        <div class="line"><p>Entries listed</p><p class="result">{{ uefi.files.length }}</p></div>
        <div class="line"><p>Directory scan</p><p class="result">{{ uefi.status }}</p></div>
      </div>
      <footer>
        <button @click="inspect">{{ storage ? '←  Firmware' : 'Inspect volume  →' }}</button>
        <button class="quiet" @click="uefi.exit()">Exit</button>
      </footer>
    </section>
  </main>
</template>

<style>
main {
  padding: 32px;
  align-items: center;
  justify-content: center;
  background: #101520;
  color: #f1f6ff;
  font-size: 18px;
}
section { width: 100%; max-width: 740px; gap: 22px; }
h1 { font-size: 36px; font-weight: bold; }
.label { color: #98a7cb; font-size: 14px; font-weight: bold; letter-spacing: 2px; }
.panel { background: #1c2435; border-radius: 18px; padding: 22px 26px; gap: 24px; }
.line, footer { flex-direction: row; align-items: center; gap: 16px; }
.line { justify-content: space-between; color: #c4cfea; }
.result, .warn { color: #74efbd; font-weight: bold; }
.warn { color: #ffc687; }
button {
  background: #5be5b0;
  color: #092922;
  font-weight: bold;
  padding: 11px 18px;
  border-width: 0;
  border-radius: 10px;
  outline-color: #8dbdff;
}
.quiet { color: white; background: #313e59; }
</style>
