<script setup>
const colors = ['#ffffff', '#ff0000', '#00ff00', '#0000ff', '#000000']
const page = ref(0)
</script>
<template>
  <main @keydown.right="page = (page + 1) % 6" @keydown.left="page = (page + 5) % 6">
    <section v-if="page === 0" class="bars">
      <div v-for="color in colors" :key="color" :style="{ backgroundColor: color }"/>
    </section>
    <section v-else :style="{ backgroundColor: colors[page - 1] }"/>
    <nav>
      <button @click="uefi.exit()">← Departures</button>
      <p>{{ uefi.width }} × {{ uefi.height }}    /    {{ page === 0 ? 'RGB' : colors[page - 1] }}</p>
      <button @click="page = (page + 1) % 6">Next color →</button>
    </nav>
  </main>
</template>

<style>
main { background: #090f1a; color: #f1f6ff; padding: 0; }
section { flex: 1; width: 100%; flex-direction: row; }
div { flex: 1; height: 100%; }
nav { flex-direction: row; align-items: center; justify-content: space-between; padding: 24px; }
button {
  background: #ffd292; color: #101b32; font-weight: bold;
  padding: 14px 20px; border-radius: 9px; border-width: 0; outline-color: #83f8ec;
}
</style>
