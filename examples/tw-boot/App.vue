<script setup>
import Tool from './Tool.vue'
function system() { uefi.launch('/EFI/TwStatus.efi') }
function display() { uefi.launch('/EFI/TwColors.efi') }
</script>

<template>
  <main class="bg-[#11182b] text-white flex flex-col justify-center items-center p-8" @keydown.f1="system" @keydown.f2="display">
    <article class="w-full max-w-[860px] flex flex-col gap-7">
      <header class="flex items-center justify-between text-indigo-200">
        <p class="text-sm tracking-widest font-bold">VUEFI   /   LAUNCHER</p>
        <p class="font-mono">{{ uefi.clock }}</p>
      </header>
      <h1 class="text-4xl lg:text-5xl tracking-tight">Choose a boot tool</h1>
      <div class="grid grid-cols-2 gap-5">
        <Tool code="F1" title="System status" note="Inspect firmware and memory" @open="system"/>
        <Tool code="F2" title="Display check" note="Test colors at full resolution" @open="display"/>
      </div>
      <p class="text-sm h-8 text-indigo-200">{{ uefi.status }}</p>
      <footer class="flex justify-between items-center border-t border-slate-700 pt-5">
        <p class="text-slate-300 text-sm">Tab to navigate   /   Enter to launch</p>
        <button id="leave" class="px-5 py-3 bg-[#273454] border-0 rounded-xl text-white hover:bg-indigo-700 focus:ring-2 focus:ring-indigo-300 outline-none" @click="uefi.exit()">Return to firmware   →</button>
      </footer>
    </article>
  </main>
</template>
