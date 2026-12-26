<script setup>
const name = ref('')
</script>

<template>
  <main>
    <h1>Hello, {{ name.length > 0 ? name : 'UEFI' }}!</h1>
    <label>Your name</label>
    <input v-model="name" placeholder="Type your name" />
    <button @click="name = ''">Clear</button>
  </main>
</template>
