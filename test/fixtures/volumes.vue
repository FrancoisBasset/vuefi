<script setup>
const file = ref('')
const p = ref(null)
function inspect() {
  uefi.selectVolume(1)
  for (let i=0;i<uefi.files.length;i++) {
    if (uefi.files[i].directory) {
      uefi.open(i)
      break
    }
  }
}
</script>
<template>
  <main @keydown.f2="inspect" @keydown.f3="uefi.nextFiles()" @keydown.f4="uefi.previousFiles()">
    <h1>Attached volumes</h1>
    <input type="file" id="file" v-model="file" accept=".vfm" />
    <p v-for="(disk,i) in uefi.volumes" :key="disk.prefix">{{ i }} {{ disk.name }} {{ disk.sizeMiB }} MiB</p>
    <p :class="{ mounted: uefi.volumes.length > 1 && uefi.volumes[0].boot }">{{ uefi.path }} {{ uefi.files.length }}</p>
    <p v-if="uefi.moreFiles" class="more">Next volume page</p>
    <p v-if="uefi.filePage > 0" class="later">Last page</p>
    <video ref="p" :file="file" controls width="320" height="180" muted />
    <p>{{ file }} {{ p.durationMs }}</p>
    <button @click="uefi.refresh()">Refresh</button>
    <button @click="uefi.selectVolume(0)">Boot</button>
    <button @click="uefi.selectVolume(38)">Missing</button>
    <p>{{ uefi.status }}</p>
  </main>
</template>
<style>
main { padding: 18px; gap: 6px; }
.mounted { background: #41999a; }
.more { background: #ccd35b; }
.later { background: #cc005b; }
</style>
