<script setup>
import Metric from './Metric.vue'
const night = ref(false)
const devices = ref(false)
const seconds = ref(0)
onTick(() => seconds.value++)
</script>

<template>
  <main class="flex flex-col justify-center items-center bg-[#f0f5f4] dark:bg-[#09171b] text-[#122f33] dark:text-white p-6 lg:p-12" :class="{ dark: night }">
    <article class="w-full max-w-[976px] flex flex-col gap-5 lg:gap-7">
      <header class="flex items-center justify-between">
        <div class="flex items-center gap-3">
          <svg width="38" height="38" viewBox="0 0 38 38">
            <rect width="38" height="38" rx="11" fill="#087d72"/>
            <path d="M6 10 H13 L19 21 L25 10 H32 L19 32 Z" fill="#fff"/>
            <path d="M15 10 H23 L19 17 Z" fill="#8ce5c5"/>
          </svg>
          <h1 class="text-xl font-bold tracking-tight">System overview</h1>
        </div>
        <button id="theme" class="control" @click="night = !night">{{ night ? 'Light theme' : 'Dark theme' }}</button>
      </header>

      <section class="flex items-center justify-between p-7 lg:p-10 rounded-3xl bg-linear-to-br from-[#0c4647] via-[#086c65] to-[#129279] text-white shadow-lg shadow-teal-900/20">
        <div class="flex flex-col gap-2">
          <p class="text-xs tracking-widest font-bold text-mint">FIRMWARE CLOCK</p>
          <h2 class="text-5xl lg:text-6xl tracking-tight">{{ uefi.clock }}</h2>
          <p class="text-sm text-teal-50">{{ uefi.date }}</p>
        </div>
        <svg width="300" height="150" viewBox="0 0 300 150">
          <circle cx="181" cy="56" r="44" fill="#baf4d1"/>
          <path d="M1 125 L73 43 L119 87 L149 61 L191 98 L242 50 L300 120 L300 142 H1 Z" fill="#56c4a4"/>
          <path d="M1 134 L82 84 L110 104 L171 55 L256 125 L300 103 V144 H1 Z" fill="#2a9d8b"/>
          <path d="M1 144 L60 113 L96 129 L147 99 L178 112 L227 87 L300 135 V146 H1 Z" fill="#113f44"/>
          <path d="M16 146 H286 M100 138 H213 M142 130 H174" stroke="#90e6c6" stroke-width="2"/>
        </svg>
      </section>

      <nav class="flex items-center justify-between">
        <h2 class="text-xl">{{ devices ? 'Display and input' : 'Current session' }}</h2>
        <button id="details" class="control" @click="devices = !devices">{{ devices ? 'View session' : 'View devices' }}  →</button>
      </nav>
      <div v-if="devices" class="grid grid-cols-3 gap-4">
        <Metric label="Display width" :amount="uefi.width" unit="px"/>
        <Metric label="Display height" :amount="uefi.height" unit="px"/>
        <Metric label="Pointer" :amount="uefi.pointer ? 1 : 0" unit="device"/>
      </div>
      <div v-else class="grid grid-cols-3 gap-4">
        <Metric label="Free memory" :amount="uefi.memory" unit="MiB"/>
        <Metric label="Volume entries" :amount="uefi.files.length" unit="items"/>
        <Metric label="Uptime" :amount="seconds" unit="sec"/>
      </div>
      <footer class="flex items-center justify-between text-sm text-slate-600 dark:text-slate-300">
        <p>{{ uefi.vendor }}  /  UEFI {{ uefi.version }}</p>
        <p>VueFI   +   Tailwind CSS</p>
      </footer>
    </article>
  </main>
</template>

<style>
@theme {
  --color-mint: #a4f6d2;
}
.control {
  @apply rounded-full border-0 px-4 py-2 bg-white text-teal-900 font-semibold text-sm
    dark:bg-[#193337] dark:text-mint hover:ring-2 hover:ring-teal-400
    outline-teal-600 active:scale-95 transition-transform duration-150;
}
</style>
