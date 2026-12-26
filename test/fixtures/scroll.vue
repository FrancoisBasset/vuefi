<script setup>
const count = ref(0)
</script>
<template>
  <main>
    <button @click="count++">Click {{ count }}</button>
    <p v-for="i in 24" :key="i">{{ i }}</p>
  </main>
</template>
<style>
main { padding: 18px; background: #0c101a; color: white; }
p { height: 64px; }
button { height: 48px; }
</style>
