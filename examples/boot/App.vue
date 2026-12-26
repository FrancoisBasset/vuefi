<script setup>
import LaunchButton from './LaunchButton.vue'
</script>

<template>
  <main>
    <div class="frame">
      <header>
        <p class="brand">VUEFI    /    BOOT</p>
        <p>{{ uefi.clock }}</p>
      </header>
      <h1>Choose an application</h1>
      <section>
        <LaunchButton title="System monitor" @launch="uefi.launch('/EFI/Monitor.efi')" />
        <LaunchButton title="Display test" @launch="uefi.launch('/EFI/Signal.efi')" />
        <button class="exit" @click="uefi.exit()">Return to firmware</button>
      </section>
      <p class="message">{{ uefi.status }}</p>
      <p class="hint">Tab   /   Navigate          Enter   /   Launch          Esc   /   Return</p>
    </div>
  </main>
</template>

<style>
main {
  align-items: center;
  justify-content: center;
  padding: 30px;
  background: #101725;
  color: #f1f6ff;
  font-size: 18px;
}
.frame { width: 100%; max-width: 640px; gap: 24px; }
header { flex-direction: row; justify-content: space-between; color: #b5c3de; }
.brand { color: #66efbc; letter-spacing: 2px; font-size: 15px; font-weight: bold; }
h1 { font-size: 42px; font-weight: bold; }
section { gap: 14px; align-items: stretch; }
.exit {
  background: #212c3f;
  color: #c5d2ec;
  text-align: left;
  font-weight: bold;
  padding: 20px;
  border-width: 0;
  outline-color: #8dbdff;
  border-radius: 10px;
}
.message { color: #8fe6c8; }
.hint { color: #90a0bc; font-size: 15px; }
</style>
