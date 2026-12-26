<script setup>
const props = defineProps({ title: String, value: Number, unit: String })
</script>

<template>
  <section>
    <p>{{ props.title }}</p>
    <h2>{{ props.value }} {{ props.unit }}</h2>
  </section>
</template>

<style scoped>
section {
  flex: 1;
  gap: 14px;
  background: #202839;
  border-radius: 18px;
  padding: 22px;
}
p { color: #afbdd7; font-size: 15px; }
h2 { font-size: 28px; font-weight: bold; }
</style>
