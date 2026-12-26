<script setup>
const state = reactive({ color: '#269878', level: 35, day: '2026-03-14' })
</script>
<template>
  <section>
    <div>
      <label for="day">Date</label>
      <input id="day" type="date" v-model="state.day"/>
      <label for="month">Month</label>
      <input id="month" type="month" value="2026-03"/>
      <label for="moment">Local date and time</label>
      <input id="moment" type="datetime-local" value="2026-03-14T11:25"/>
      <label for="path">File on a local volume</label>
      <input id="path" type="file"/>
    </div>
    <div>
      <label for="clock">Time</label>
      <input id="clock" type="time" value="11:25"/>
      <label for="week">Week</label>
      <input id="week" type="week" value="2026-W11"/>
      <label for="ink">Color</label>
      <input id="ink" type="color" v-model="state.color"/>
      <label for="level">Level · {{ state.level }}%</label>
      <input id="level" type="range" min="0" max="100" v-model="state.level"/>
    </div>
  </section>
</template>
<style>
section { display: grid; grid-template-columns: 1fr 1fr; gap: 22px; }
div { gap: 10px; }
label { font-weight: bold; font-size: 14px; }
input { width: 100%; border-color: #9ab5ad; border-radius: 6px; padding: 8px; }
</style>
