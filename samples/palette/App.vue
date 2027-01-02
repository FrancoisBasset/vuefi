<script setup>
import chroma from 'chroma-js'
const hue = ref(200)
const base = computed(() => chroma.hsl(hue.value, 0.64, 0.48).hex())
const light = computed(() => chroma.mix(base.value, '#ffffff', 0.8, 'rgb').hex())
const dark = computed(() => chroma.mix(base.value, '#000000', 0.65, 'rgb').hex())
</script>

<template>
  <main class="items-center justify-center p-6 bg-[#f7f5f2] text-[#15171a]">
    <article class="gap-6 max-w-[630px] w-full">
      <header class="flex items-center justify-between">
        <h1 class="text-4xl">Hue lab</h1>
        <p class="font-bold">HSL / {{ hue }}°</p>
      </header>
      <section class="flex overflow-hidden rounded-3xl">
        <div class="chip" :style="{ backgroundColor: dark }">
          <p>Shade</p>
          <p>{{ dark }}</p>
        </div>
        <div class="chip" :style="{ backgroundColor: base }">
          <p>Base</p>
          <p>{{ base }}</p>
        </div>
        <div class="chip ink" :style="{ backgroundColor: light }">
          <p>Tint</p>
          <p>{{ light }}</p>
        </div>
      </section>
      <div class="flex gap-2">
        <button id="prev" @click="hue = (hue + 345) % 360">− 15°</button>
        <button id="opposite" @click="hue = (hue + 180) % 360">Complement</button>
        <button id="next" @click="hue = (hue + 15) % 360">+ 15°</button>
      </div>
    </article>
  </main>
</template>

<style>
.chip {
  flex: 1;
  height: 224px;
  padding: 24px;
  justify-content: space-between;
  font-size: 18px;
  font-weight: bold;
  color: white;
}
.ink {
  color: #121921;
}
button {
  flex: 1;
  background: #202529;
  color: #ffffff;
  border: 0;
  border-radius: 12px;
  padding: 14px;
}
button:hover {
  background: #374048;
}
</style>
