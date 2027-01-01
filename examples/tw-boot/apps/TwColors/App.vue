<script setup>
const swatches = ['bg-white', 'bg-[#ffff00]', 'bg-[#00ffff]', 'bg-[#00ff00]', 'bg-[#ff00ff]', 'bg-[#ff0000]', 'bg-[#0000ff]', 'bg-black']
const reverse = ref(false)
</script>

<template>
  <main class="bg-black text-white p-0 gap-0 flex flex-col">
    <section class="flex flex-1 gap-0" :class="reverse ? 'flex-row-reverse' : 'flex-row'">
      <div v-for="tone in swatches" :key="tone" class="flex-1 h-full" :class="tone"/>
    </section>
    <footer class="flex items-center p-5 gap-4">
      <h1 class="text-xl flex-1">{{ uefi.width }} × {{ uefi.height }}</h1>
      <button class="py-2 px-4 border-0 rounded-lg" @click="reverse = !reverse">Reverse</button>
      <button class="py-2 px-4 border-0 rounded-lg" @click="uefi.exit()">Back to launcher</button>
    </footer>
  </main>
</template>
