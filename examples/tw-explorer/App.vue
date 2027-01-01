<script setup>
const page = ref(0)
const selected = ref(-1)

function visit(i) {
  if (uefi.files[i].directory) {
    uefi.open(i)
    selected.value = -1
    page.value = 0
  } else {
    selected.value = i
  }
}

function up() {
  uefi.up()
  page.value = 0
  selected.value = -1
}

function next() {
  if ((page.value + 1) * 6 < uefi.files.length) page.value++
  else if (uefi.moreFiles) {
    selected.value = -1
    uefi.nextFiles()
    page.value = 0
  }
}

function previous() {
  if (page.value > 0) page.value--
  else if (uefi.filePage > 0) {
    selected.value = -1
    uefi.previousFiles()
    page.value = Math.max(0, (uefi.files.length - 1) / 6)
  }
}

function cycleVolume() {
  selected.value = -1
  page.value = 0
  uefi.refresh()
  if (uefi.volumes.length > 0) {
    uefi.selectVolume((uefi.volume + 1) % uefi.volumes.length)
  }
}
</script>

<template>
  <main class="flex flex-col items-center justify-center bg-[#f2f4f8] text-[#182334] p-6" @keydown.left="up" @keydown.right="next" @keydown.f6="cycleVolume">
    <article class="w-full max-w-[912px] bg-white rounded-2xl shadow-lg shadow-slate-900/10 flex flex-col gap-4 p-6 lg:p-8">
      <header class="flex items-center justify-between">
        <div class="flex gap-3 items-center">
          <svg width="38" height="32" viewBox="0 0 38 32">
            <path d="M1 4 Q1 1 4 1 H15 L19 5 H34 Q37 5 37 8 V27 Q37 30 34 30 H4 Q1 30 1 27 Z" fill="#1841a3"/>
            <rect x="1" y="9" width="36" height="21" rx="4" fill="#5181e8"/>
          </svg>
          <div class="gap-1">
            <h1 class="text-xl">Files</h1>
            <p class="text-sm text-slate-600" v-if="uefi.volumes.length">{{ uefi.volumes[uefi.volume].name }}  /  {{ uefi.volumes[uefi.volume].freeMiB }} MiB free</p>
          </div>
        </div>
        <button id="volume" class="action" @click="cycleVolume">F6   Switch volume</button>
      </header>
      <section class="flex items-center gap-3 rounded-xl bg-slate-100 p-2">
        <button id="up" class="action bg-white!" @click="up">↑   Up</button>
        <p class="font-semibold flex-1 truncate">{{ uefi.path }}</p>
        <p class="text-slate-600 text-sm px-2">{{ uefi.files.length }}{{ uefi.moreFiles ? '+' : '' }} entries</p>
      </section>
      <div class="h-[258px] flex flex-col gap-1">
        <p v-if="!uefi.files.length" class="p-4 text-slate-500">This folder is empty.</p>
        <button v-for="i in Math.min(6, uefi.files.length - page * 6)" :key="i" :id="'entry' + i"
          class="text-left h-10 px-4 py-2 border-0 rounded-lg truncate hover:bg-blue-100 focus:ring-2 focus:ring-blue-400 outline-none"
          :class="[uefi.files[page * 6 + i - 1].directory ? 'text-blue-800 font-semibold' : 'text-slate-800', selected === page * 6 + i - 1 ? 'bg-blue-100' : 'bg-white']"
          @click="visit(page * 6 + i - 1)">
          {{ uefi.files[page * 6 + i - 1].directory ? '→' : '•' }}    {{ uefi.files[page * 6 + i - 1].name }}
        </button>
      </div>
      <footer class="flex gap-3 items-center border-t border-slate-200 pt-4">
        <div class="flex-1 gap-1 text-slate-600 text-sm">
          <p v-if="selected >= 0" class="truncate">{{ uefi.files[selected].name }}  /  {{ uefi.files[selected].size >= 0 ? uefi.files[selected].size + ' bytes' : 'Over 2 GiB' }}</p>
          <p v-else class="truncate">{{ uefi.status }}</p>
        </div>
        <button id="prev" class="action" @click="previous">Previous</button>
        <p class="text-sm">Page {{ uefi.filePage * 22 + page + 1 }}</p>
        <button id="next" class="action" @click="next">Next</button>
      </footer>
    </article>
  </main>
</template>

<style>
.action { @apply px-4 py-2 border-0 rounded-lg text-sm font-bold bg-blue-50 text-blue-800 hover:bg-blue-100 outline-blue-500; }
</style>
