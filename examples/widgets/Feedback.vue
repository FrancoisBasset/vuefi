<script setup>
const charge = ref(52)
const confirm = ref(null)
const status = ref('Adjust the slider or try the dialog.')
</script>
<template>
  <article>
    <label for="charge">Charge · {{ charge }}%</label>
    <input type="range" id="charge" v-model="charge" />
    <div><p>Progress</p><progress :value="charge" max="100"/></div>
    <div><p>Gauge</p><meter min="0" max="100" low="25" high="80" optimum="90" :value="charge"/></div>
    <details>
      <summary>Show activity</summary>
      <progress />
    </details>
    <div>
      <button @click="confirm.showModal()">Set to full</button>
      <output>{{ status }}</output>
    </div>
    <dialog ref="confirm">
      <h2>Fill the gauge?</h2>
      <div>
        <button @click="charge = 100; status = 'Full'; confirm.close()">Fill</button>
        <button @click="confirm.close()">Cancel</button>
      </div>
    </dialog>
  </article>
</template>
<style>
article, dialog { gap: 21px; }
div { flex-direction: row; align-items: center; gap: 18px; }
label { font-weight: bold; }
input { width: 100%; }
progress, meter { width: 70%; }
p { width: 96px; }
button { background: #115b4e; color: white; border-width: 0; border-radius: 7px; padding: 12px; }
dialog { background: white; border-width: 0; border-radius: 10px; padding: 26px; }
details { gap: 12px; }
</style>
