<script setup>
definePageMeta({ title: 'Guide' })
</script>

<template>
  <section class="gap-5">
    <h1 class="text-4xl tracking-tight">Explore the atlas</h1>
    <article class="p-6 rounded-2xl bg-white gap-4">
      <h2>Three imaginary trails</h2>
      <p>Pick a trail to see field notes. Switch to Elevation and watch the address change above.</p>
      <p>Use Back and Forward to retrace your steps. Changing tabs keeps just one entry per visit.</p>
      <p>Use Tab to move, Enter to open a link, or F1 to see all trails.</p>
    </article>
    <RouterLink to="/" class="text-[#215e4e]">←   All trails</RouterLink>
  </section>
</template>
