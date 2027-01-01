<script setup>
const props = defineProps({ code: String, title: String, note: String })
const emit = defineEmits(['open'])
</script>

<template>
  <button class="group flex flex-col items-start text-left p-6 gap-3 text-white bg-[#202b48] border-0 rounded-2xl hover:bg-[#334572] outline-none focus:ring-2 focus:ring-indigo-300 transition-colors"
    @click="emit('open')">
    <p class="rounded-lg bg-indigo-200 text-indigo-950 font-semibold py-2 px-4 mb-5 group-hover:bg-white">{{ props.code }}</p>
    <h2 class="text-2xl tracking-tight">{{ props.title }}</h2>
    <p class="text-sm text-indigo-100">{{ props.note }}</p>
  </button>
</template>
