<script setup>
const count = ref(0)
</script>

<template>
  <div class="container">
    <h1>Hello, UEFI!</h1>

    <p>You clicked {{ count }} times.</p>

    <button @click="count++">
      Click me!
    </button>
  </div>
</template>

<style>
.container {
  background-color: #121212;
  color: white;
  padding: 24px;
}

button {
  background-color: #42b883;
  border-radius: 8px;
  padding: 12px;
}
</style>
