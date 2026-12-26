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
  <main @keydown.left="up" @keydown.right="next" @keydown.f6="cycleVolume">
    <section>
      <header>
        <h1>Volume</h1>
        <p v-if="uefi.volumes.length" class="note">{{ uefi.volumes[uefi.volume].name }}  /  {{ uefi.volumes[uefi.volume].freeMiB }} MiB free</p>
        <p class="badge">{{ uefi.files.length }}{{ uefi.moreFiles ? '+' : '' }} entries</p>
      </header>
      <h2>{{ uefi.path }}</h2>
      <div class="entries">
        <p v-if="uefi.files.length === 0">No entries here.</p>
        <button v-for="i in Math.min(6, uefi.files.length - page * 6)" :key="i"
                :class="uefi.files[page * 6 + i - 1].directory ? 'folder' : 'file'"
                @click="visit(page * 6 + i - 1)">
          {{ uefi.files[page * 6 + i - 1].directory ? '→' : '•' }}
          {{ uefi.files[page * 6 + i - 1].name }}
        </button>
      </div>
      <div v-if="selected >= 0" class="info">
        <p>{{ uefi.files[selected].name }}</p>
        <p v-if="uefi.files[selected].size >= 0">{{ uefi.files[selected].size }} bytes</p>
        <p v-else>Over 2 GiB</p>
      </div>
      <p v-else class="note">{{ uefi.status }}</p>
      <footer>
        <button @click="up">Up</button>
        <button @click="previous">Previous</button>
        <button @click="next">Next</button>
        <button @click="cycleVolume">F6 · Volume</button>
        <p class="note">Page {{ uefi.filePage * 22 + page + 1 }}</p>
      </footer>
    </section>
  </main>
</template>

<style>
main {
  background: #0b1518;
  color: #f1f6ff;
  font-size: 18px;
  padding: 28px;
  align-items: center;
  justify-content: center;
}
section { max-width: 760px; width: 100%; gap: 18px; }
header, footer, .info { flex-direction: row; align-items: center; gap: 14px; }
header, .info { justify-content: space-between; }
.badge { color: #7be8bd; background: #173c36; padding: 8px 14px; border-radius: 18px; font-size: 14px; }
h1 { font-size: 36px; font-weight: bold; }
h2 { font-size: 19px; font-weight: bold; color: #a3cec8; }
.entries { gap: 8px; align-items: stretch; }
button {
  background: #5be5b0;
  color: #092922;
  font-size: 16px;
  font-weight: bold;
  padding: 11px 18px;
  border-width: 0;
  border-radius: 10px;
  outline-color: #8dbdff;
}
.folder, .file { background: #182b31; text-align: left; font-size: 17px; }
.folder { color: #86f2ca; }
.file { color: #e2ebf4; font-weight: normal; }
.note, .info { color: #9cbbbe; font-size: 15px; }
</style>
