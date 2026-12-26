<script setup>
const name = ref('')
const ready = ref(false)

function greet() {
  ready.value = true
}
</script>

<template>
  <main @keydown.enter="ready = !ready">
    <img src="./mark.png" />
    <h1>Hello, {{ ready && name.length > 0 ? name : 'UEFI' }}!</h1>
    <p v-if="ready">Your first VueFI application is running.</p>
    <p v-else>Who is at the keyboard?</p>
    <section v-if="!ready">
      <input v-model="name" placeholder="Type your name" />
      <button @click="greet">Say hello  →</button>
    </section>
    <button v-else @click="ready = false">Start over</button>
  </main>
</template>

<style>
main {
  background-color: #eef4f1;
  color: #102b2b;
  font-size: 18px;
  justify-content: center;
  align-items: center;
  padding: 40px;
  gap: 22px;
}
h1 { font-size: 48px; font-weight: bold; text-align: center; }
p { color: #496760; }
section { width: 320px; gap: 16px; align-items: stretch; }
input, button { border-radius: 10px; outline-color: #8dbdff; }
input { background: white; color: #102b2b; border-color: #b6ccc3; border-width: 1px; padding: 16px; }
button {
  background-color: #112d2b;
  color: #74f1b6;
  padding: 16px 22px;
  font-weight: bold;
  border-width: 0;
}
</style>
