<script setup>
const fruit = ref(['Pear'])
const size = ref(2)
const tags = ref([])
const choices = ['Pear', 'Plum', 'Apple']
</script>
<template>
  <section>
    <label for="multi">Choose one or more</label>
    <select id="multi" multiple v-model="fruit">
      <button><selectedcontent/></button>
      <optgroup label="Fruit">
        <option v-for="name in choices" :key="name" :value="name">{{name}}</option>
      </optgroup>
      <option disabled>Out of season</option>
    </select>
    <fieldset>
      <legend>Size</legend>
      <div v-for="i in 3" :key="i">
        <input type="radio" :id="'s'+i" :value="i" v-model="size" />
        <label :for="'s'+i">{{i}} kg</label>
      </div>
    </fieldset>
    <fieldset>
      <legend>Extras</legend>
      <div><input id="gift" type="checkbox" value="Gift" v-model="tags"/><label for="gift">Gift</label></div>
      <div><input id="box" type="checkbox" value="Box" v-model="tags"/><label for="box">Box</label></div>
      <div><input type="checkbox" disabled/><p>Delivery</p></div>
    </fieldset>
    <output>{{ fruit.join(' / ') }}    ·    {{ size }} kg    {{ tags.join(' + ') }}</output>
  </section>
</template>
<style>
section { gap: 16px; }
label, legend { font-weight: bold; }
fieldset, div { flex-direction: row; align-items: center; gap: 8px; }
fieldset { gap: 20px; padding: 16px; }
fieldset, select { border-color: #9ab5ad; border-radius: 7px; }
select { width: 100%; padding: 8px; }
output { background: #e6f4ec; border-radius: 7px; padding: 14px; }
</style>
