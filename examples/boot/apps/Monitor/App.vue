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
main { align-items: center; justify-content: center; background: #102927; gap: 24px; }
p { color: #86d6bc; }
</style>
