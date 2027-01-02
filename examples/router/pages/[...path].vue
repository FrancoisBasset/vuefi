<script setup>
const route = useRoute()
</script>

<template>
  <section class="gap-5">
    <h1 class="text-4xl">Off the map</h1>
    <p>We could not find {{ route.path }} in the atlas.</p>
    <RouterLink to="/" replace class="text-[#215e4e]">All trails</RouterLink>
  </section>
</template>
