<script setup>
const titles = ['Ember valley', 'Still water', 'Lunar ridge']
const frame = ref(0)
const playing = ref(false)
const mono = ref(false)
function next(step) { frame.value = (frame.value + step + 3) % 3 }
setInterval(() => {
  if (playing.value) next(1)
}, 3500)
</script>

<template>
  <main class="bg-[#f6f1e7] text-[#342a24] flex flex-col justify-center items-center gap-5 p-6" @keydown.left.prevent="next(-1)" @keydown.right.prevent="next(1)">
    <section class="w-[640px] flex flex-col gap-5">
      <header class="flex justify-between items-center">
        <div class="gap-1">
          <p class="font-bold text-[12px] tracking-widest text-[#91572e]">FIELD NOTES   /   0{{ frame + 1 }}</p>
          <h1 class="text-3xl tracking-tight">{{ titles[frame] }}</h1>
        </div>
        <button id="mono" @click="mono = !mono" class="chip" :class="{ 'bg-[#342a24]! text-white!': mono }">{{ mono ? 'Restore color' : 'Monochrome' }}</button>
      </header>
      <figure class="bg-white shadow-lg shadow-amber-950/20 w-full p-5 rounded-xl items-center gap-3">
        <img id="photo" width="576" height="320"
          :src="frame === 0 ? './ember.png' : frame === 1 ? './lagoon.png' : './lunar.png'"
          :class="mono ? 'grayscale' : 'grayscale-0'" class="transition-[filter] duration-300"/>
        <figcaption class="flex items-center justify-center gap-2">
          <div v-for="n in 3" :key="n" class="h-1 rounded-full" :class="frame === n - 1 ? 'bg-[#ac5b29] w-8' : 'bg-stone-200 w-4'"/>
        </figcaption>
      </figure>
      <footer class="flex justify-between items-center">
        <button id="previous" class="chip" @click="next(-1)">←    Previous</button>
        <button id="play" class="chip" @click="playing = !playing">{{ playing ? 'Pause' : 'Start slideshow' }}</button>
        <button id="next" class="chip" @click="next(1)">Next    →</button>
      </footer>
    </section>
  </main>
</template>

<style>
.chip { @apply py-3 px-5 bg-white text-stone-800 border-0 rounded-full font-semibold text-sm hover:bg-orange-100 outline-amber-700; }
</style>
