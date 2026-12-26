<script setup>
const first = ref('')
const last = ref('')
</script>
<template>
  <main>
    <p v-if="first.length === 0">Name required</p>
    <input v-model="first" placeholder="First" />
    <input v-model="last" placeholder="Last" />
    <p>First: {{ first }} / Last: {{ last }}</p>
    <button @click="first = ''">Reset</button>
  </main>
</template>
