<script setup>
const props = defineProps({ label: String, amount: Number, unit: String })
</script>

<template>
  <article class="flex flex-col gap-3 bg-white dark:bg-[#142b30] shadow-sm rounded-2xl p-5 lg:p-6">
    <p class="text-sm text-slate-600 dark:text-slate-300">{{ props.label }}</p>
    <div class="flex items-baseline gap-2">
      <h2 class="text-2xl lg:text-3xl tracking-tight">{{ props.amount }}</h2>
      <p class="text-sm text-teal-800 dark:text-mint">{{ props.unit }}</p>
    </div>
  </article>
</template>
