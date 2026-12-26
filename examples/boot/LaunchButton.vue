<script setup>
const props = defineProps({ title: String })
const emit = defineEmits(['launch'])
</script>

<template>
  <button @click="emit('launch')">{{ props.title }}  →</button>
</template>

<style scoped>
button {
  background: #263c4a;
  color: #9af9d3;
  text-align: left;
  font-weight: bold;
  padding: 20px;
  border-width: 0;
  outline-color: #8dbdff;
  border-radius: 12px;
}
</style>
