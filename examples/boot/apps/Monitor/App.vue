<template>
  <main>
    <p>MONITOR    /    {{ uefi.clock }}</p>
    <h1>{{ uefi.vendor }}  ·  UEFI {{ uefi.version }}</h1>
    <p>{{ uefi.width }} × {{ uefi.height }} pixels</p>
    <p>Free at launch · {{ uefi.memory }} MiB</p>
    <button @click="uefi.exit()">← Back to launcher</button>
  </main>
</template>

<style>
main {
  align-items: center;
  justify-content: center;
  background: #102927;
  color: #f1f6ff;
  font-size: 18px;
  padding: 0;
  gap: 24px;
}
h1 { font-size: 36px; font-weight: bold; }
p { color: #86d6bc; }
button {
  background: #5be5b0;
  color: #092922;
  font-weight: bold;
  padding: 11px 18px;
  border-width: 0;
  outline-color: #8dbdff;
  border-radius: 10px;
}
</style>
