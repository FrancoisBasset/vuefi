<script setup lang="ts">
import { clamp } from 'lodash-es'
import { vec3 } from 'gl-matrix'
import { clsx } from 'clsx'
import mitt from 'mitt'
import { z } from 'zod'
import limits from './limits.json' with { type: 'json' }
import { caption } from './meter.ts'

const power = ref<number>(40)
const bus = mitt()
const target = z.number().int().min(60).max(85)
const ready = computed(() => target.safeParse(power.value).success)
function move(delta: number) {
  power.value = clamp(power.value + delta, 0, 100)
}
onMounted(() => bus.on('step', move))
</script>

<template>
  <main class="bg-[#11131b] text-white items-center justify-center p-8">
    <article class="w-full max-w-[500px] p-8 bg-[#202432] rounded-3xl gap-5">
      <header class="flex items-center justify-between">
        <p class="text-[#b8c2db] text-sm font-bold">VUEFI / THRUST TEST</p>
        <p :class="clsx('text-sm font-bold', ready ? 'text-emerald-300' : 'text-amber-300')">
          {{ ready ? 'Ready' : 'Adjust power' }}
        </p>
      </header>
      <h1 class="text-6xl">{{ power }}%</h1>
      <div class="h-4 rounded-lg bg-[#0f1117] overflow-hidden">
        <div
          class="h-4 rounded-lg"
          :style="{ width: (power * 436) / 100, backgroundColor: ready ? '#6ee7b7' : '#fcd34d' }"
        />
      </div>
      <p class="text-[#b8c2db]">{{ caption(power) }} · {{ vec3.dot([2, 3, 5], [power, power, power]) }} N</p>
      <div class="flex gap-3">
        <button id="minus" @click="bus.emit('step', -10)">− 10</button>
        <button id="plus" @click="bus.emit('step', 10)">+ 10</button>
      </div>
      <div class="gap-1">
        <p class="text-sm text-[#b8c2db]" v-for="limit in limits" :key="limit.name">
          {{ limit.name }} / {{ limit.value }}%
        </p>
      </div>
    </article>
  </main>
</template>

<style>
button {
  flex: 1;
  background: #394157;
  border: 0;
  border-radius: 12px;
  color: white;
  font-weight: bold;
  padding: 14px;
}
button:hover {
  background: #525f7c;
}
</style>
