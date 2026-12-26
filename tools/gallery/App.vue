<script setup>
// These labels and shortcuts point to the actual compiled example images.
const apps = [
  'Hello, UEFI!',
  'Counter',
  'Dashboard',
  'Calculator',
  'File explorer',
  'System diagnostics',
  'Night Shift',
  'Boot menu'
]
const shortcuts = ['1', '2', '3', '4', '5', '6', '7', '8']

function openApp(key) {
  if (key === '1') uefi.launch('/EFI/hello.efi')
  if (key === '2') uefi.launch('/EFI/counter.efi')
  if (key === '3') uefi.launch('/EFI/dashboard.efi')
  if (key === '4') uefi.launch('/EFI/calculator.efi')
  if (key === '5') uefi.launch('/EFI/explorer.efi')
  if (key === '6') uefi.launch('/EFI/diagnostics.efi')
  if (key === '7') uefi.launch('/EFI/game.efi')
  if (key === '8') uefi.launch('/EFI/boot.efi')
}
</script>

<template>
  <main @keydown="openApp($event.key)">
    <div class="frame">
      <header>
        <div class="brand">
          <img src="./mark.png" />
          <p>VueFI</p>
        </div>
        <p class="badge">UEFI / x86-64</p>
      </header>
      <section>
        <div class="cover">
          <p class="label">START HERE</p>
          <h1>App gallery</h1>
          <img class="island" src="./island.png" />
          <p class="caption">Choose a number or use Tab and Enter. Press Esc in an app to come back.</p>
        </div>
        <nav>
          <button v-for="(app, i) in apps" :key="app" @click="openApp(shortcuts[i])">
            {{ shortcuts[i] }} / {{ app }}
          </button>
        </nav>
      </section>
      <footer>
        <p class="status">{{ uefi.status }}</p>
        <p>Esc / Exit gallery</p>
      </footer>
    </div>
  </main>
</template>

<style>
main {
  align-items: center;
  justify-content: center;
  background: #101623;
  color: #f1f6ff;
  padding: 26px;
}
.frame {
  max-width: 860px;
  width: 100%;
  gap: 20px;
}
header,
footer,
section,
.brand {
  flex-direction: row;
}
header,
footer {
  align-items: center;
  justify-content: space-between;
}
.brand {
  align-items: center;
  gap: 9px;
  font-size: 24px;
  font-weight: bold;
}
.badge {
  color: #b6aadf;
  font-size: 14px;
  letter-spacing: 2px;
}
section {
  gap: 24px;
}
.cover {
  flex: 1;
  background: #bdb1ff;
  color: #241e49;
  padding: 28px;
  border-radius: 22px;
  justify-content: center;
  gap: 10px;
}
.label {
  font-size: 13px;
  font-weight: bold;
  letter-spacing: 3px;
}
h1 {
  font-size: 44px;
  font-weight: bold;
}
.island {
  width: 82%;
}
.caption {
  color: #403668;
  font-size: 17px;
}
nav {
  flex: 1;
  gap: 10px;
  align-items: stretch;
}
button {
  text-align: left;
  font-size: 18px;
  font-weight: bold;
  background: #202c41;
  color: #ecf4ff;
  padding: 12px 22px;
  border-width: 0;
  border-radius: 10px;
  outline-color: #8dbdff;
}
footer {
  color: #a4b7ce;
  font-size: 16px;
}
.status {
  color: #66efbc;
}
</style>
