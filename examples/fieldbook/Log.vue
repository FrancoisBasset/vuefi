<script setup>
const props = defineProps({ step: Number })
</script>

<template>
  <article>
    <slot :current="props.step">The log is empty.</slot>
  </article>
</template>
