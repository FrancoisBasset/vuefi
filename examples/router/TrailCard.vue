<script setup>
import Landscape from './Landscape.vue'
const props = defineProps({ trail: String, title: String, distance: String })
</script>

<template>
  <RouterLink :id="props.trail" :to="{ name: 'trails-id', params: { id: props.trail }, query: { view: 'notes' } }"
    class="flex flex-col bg-white rounded-2xl p-2 text-[#183f38] no-underline hover:bg-[#e1ebdf] focus:ring-2 focus:ring-[#387c64] outline-none">
    <Landscape :kind="props.trail" />
    <div class="gap-1 p-3">
      <div class="flex items-center justify-between">
        <h2 class="text-lg tracking-tight">{{ props.title }}</h2>
        <p class="font-bold">→</p>
      </div>
      <p class="text-sm text-[#526962]">{{ props.distance }}</p>
    </div>
  </RouterLink>
</template>
