<script setup>
import dayjs from 'dayjs'
import { addDays, format, parseISO } from 'date-fns'

const offset = ref(0)
const date = computed(() => format(addDays(parseISO(uefi.date), offset.value), 'dd/MM/yyyy'))
</script>

<template>
  <main class="items-center justify-center bg-[#efece5] text-[#292d35] p-8">
    <article class="w-full max-w-[500px] gap-6">
      <header class="flex justify-between items-center">
        <p class="font-bold">Desk clock</p>
        <p class="text-sm text-[#625d56]">Local time / {{ dayjs().format('DD.MM.YYYY') }}</p>
      </header>
      <div class="p-8 items-center rounded-3xl bg-[#163d38]">
        <p class="text-7xl text-[#c2f2c2] font-bold">{{ dayjs().format('HH:mm:ss') }}</p>
      </div>
      <div class="items-center gap-2">
        <p class="text-sm text-[#625d56]">{{ offset === 0 ? 'Today' : 'Day offset ' + offset }}</p>
        <h1 class="text-3xl">{{ date }}</h1>
      </div>
      <div class="flex gap-3">
        <button id="prev" @click="offset--">Previous</button>
        <button @click="offset = 0">Today</button>
        <button id="next" @click="offset++">Next</button>
      </div>
    </article>
  </main>
</template>

<style>
button {
  flex: 1;
  padding: 14px;
  background: #fffdf8;
  color: #12362b;
  border: 1px solid #d5d0c8;
  border-radius: 12px;
}
button:hover {
  background: #d7ecdf;
}
</style>
