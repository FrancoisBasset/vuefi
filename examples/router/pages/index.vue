<script setup>
import TrailCard from '../TrailCard.vue'
definePageMeta({ title: 'Trail atlas' })
</script>

<template>
  <section class="gap-3 md:gap-5">
    <div class="gap-1">
      <p class="text-[#985124] text-xs font-bold tracking-widest">TRAIL ATLAS   /   01 – 03</p>
      <h1 class="text-4xl tracking-tight">Where to next?</h1>
    </div>
    <div class="grid grid-cols-3 gap-4">
      <TrailCard trail="ridge" title="Copper Ridge" distance="6.4 km    ·    2 h 15" />
      <TrailCard trail="lake" title="Mirror Lake" distance="4.8 km    ·    1 h 30" />
      <TrailCard trail="pines" title="Tall Pines" distance="3.2 km    ·    1 h 05" />
    </div>
    <RouterLink id="guide" to="/guide" class="text-sm text-[#215e4e]">How to use this atlas</RouterLink>
  </section>
</template>
