<script setup>
const from = ref('N')
const open = ref(true)
const stops = ref(['Delta','Ridge','Port'])
const selected = ref(1)
</script>
<template>
  <main>
    <h1>Transit</h1>
    <label for="zone">Origin</label>
    <select id="zone" v-model="from">
      <button><small class="prefix">From</small><selectedcontent class="destination"/></button>
      <optgroup label="Main line">
        <option value="N" class="platform">
          <svg width="26" height="26"><circle cx="13" cy="13" r="11" fill="#148362"/></svg>
          <strong>North</strong> <small>1 min</small>
        </option>
        <option value="C" disabled>Central</option>
        <option value="S" class="platform" v-if="open">
          <svg width="26" height="26"><rect x="3" y="3" width="20" height="20" rx="4" fill="#db5926"/></svg>
          <strong>South</strong> <small>4 min</small>
        </option>
      </optgroup>
    </select>
    <label for="stop">Destination</label>
    <select id="stop" v-model="selected">
      <button><selectedcontent/></button>
      <option v-for="(stop,index) in stops" :key="stop" :value="index">
        <b :class="{ highlight: index === selected }">{{ index + 1 }}</b> {{ stop }}
      </option>
    </select>
    <p>Ticket {{ from }} to {{ selected + 1 }}</p>
    <button @click="open=!open">Toggle South</button>
    <button @click="stops.reverse()">Reverse</button>
  </main>
</template>
<style>
main {padding: 20px;gap:12px}
select {width: 310px;height: 46px; padding: 8px; border-radius: 6px;}
.platform, .destination { display: flex; align-items: center; gap: 7px; }
.highlight { color:#3266ff }
.prefix { margin-right: 8px; }
small {color:#687989}
</style>
