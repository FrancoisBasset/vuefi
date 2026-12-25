<template>
  <main>
    <section>
      <div class="white" />
      <div class="yellow" />
      <div class="cyan" />
      <div class="green" />
      <div class="pink" />
      <div class="red" />
      <div class="blue" />
    </section>
    <p>RGB test   /   {{ uefi.width }} × {{ uefi.height }}</p>
    <button @click="uefi.exit()">← Back to launcher</button>
  </main>
</template>

<style>
main { align-items: center; justify-content: center; gap: 24px; background: black; }
section { width: 100%; height: 60%; flex-direction: row; }
div { flex: 1; }
.white { background: #fff; }
.yellow { background: #ff0; }
.cyan { background: #0ff; }
.green { background: #0f0; }
.pink { background: #f0f; }
.red { background: #f00; }
.blue { background: #00f; }
</style>
