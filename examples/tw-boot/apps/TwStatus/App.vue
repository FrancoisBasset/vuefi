<template>
  <main class="flex flex-col items-center justify-center bg-[#11182b] text-white">
    <section class="w-[550px] bg-[#202b48] p-8 rounded-3xl gap-5">
      <p class="text-sm text-indigo-200">SYSTEM STATUS</p>
      <h1 class="text-3xl">{{ uefi.vendor }}</h1>
      <p>Firmware        UEFI {{ uefi.version }}</p>
      <p>Display             {{ uefi.width }} × {{ uefi.height }} px</p>
      <p>Memory           {{ uefi.memory }} MiB free</p>
      <button class="border-0 rounded-lg bg-indigo-200 text-indigo-950 py-3 mt-4 font-semibold" @click="uefi.exit()">Back to launcher</button>
    </section>
  </main>
</template>
