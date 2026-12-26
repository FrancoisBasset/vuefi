<script setup>
import Metric from './Metric.vue'

const details = ref(false)
const seconds = ref(0)

function tick() {
  seconds.value++
}

onTick(tick)
</script>

<template>
  <main>
    <section class="frame">
      <header>
        <div class="brand">
          <img src="./mark.png" />
          <p>VueFI</p>
        </div>
        <p class="date">{{ uefi.date }}</p>
      </header>
      <div class="hero">
        <div class="time">
          <p class="eyebrow">FIRMWARE CLOCK</p>
          <h1>{{ uefi.clock }}</h1>
          <p class="vendor">{{ uefi.vendor }}   /   UEFI {{ uefi.version }}</p>
        </div>
        <img class="island" src="./island.png" />
      </div>
      <div v-if="!details" class="row">
        <Metric title="Free memory" :value="uefi.memory" unit="MiB" />
        <Metric title="Volume entries" :value="uefi.files.length" unit="" />
        <Metric title="Session" :value="seconds" unit="s" />
      </div>
      <div v-else class="row">
        <Metric title="Display width" :value="uefi.width" unit="px" />
        <Metric title="Display height" :value="uefi.height" unit="px" />
        <Metric title="Pointer interface" :value="uefi.pointer ? 1 : 0" unit="/ 1" />
      </div>
      <footer>
        <p class="note">x86-64   /   {{ details ? 'Devices' : 'Overview' }}</p>
        <button @click="details = !details">{{ details ? '←  Overview' : 'View devices  →' }}</button>
      </footer>
    </section>
  </main>
</template>

<style>
main {
  align-items: center;
  justify-content: center;
  padding: 34px;
  background: #101520;
  color: #f1f6ff;
}
.frame { max-width: 900px; width: 100%; gap: 22px; }
header, footer, .hero, .brand, .row { flex-direction: row; gap: 16px; }
header, footer, .hero { justify-content: space-between; align-items: center; }
.brand { align-items: center; gap: 10px; font-size: 24px; font-weight: 700; }
.date, .note { font-size: 16px; color: #a7b7d2; }
.hero { background: #c1b6ff; border-radius: 24px; padding: 26px 36px; color: #221e43; }
.time { gap: 12px; }
.eyebrow { letter-spacing: 2px; font-weight: bold; font-size: 13px; }
h1 { font-size: 60px; font-weight: bold; }
.vendor { font-size: 17px; color: #463d75; }
.island { width: 36%; }
button {
  font-size: 16px;
  font-weight: bold;
  background: #5be5b0;
  color: #092922;
  padding: 11px 18px;
  border-width: 0;
  outline-color: #8dbdff;
  border-radius: 10px;
}
</style>
