<script setup>
const choices = ref(['A'])
const changes = ref(0)
const trails = ref(['Birch','Coral','Dawn','Estuary','Fjord','Glade'])
</script>

<template>
  <main>
    <h1>Waypoints</h1>
    <form>
      <label for="routes">Trails</label>
      <select id="routes" size="4" v-model="choices" multiple @change="changes++">
        <option value="A"><b>Atlas</b> <small>Base camp</small></option>
        <optgroup label="Upland">
          <option v-for="name in trails" :key="name" :value="name" :disabled="name === 'Coral'">
            <span class="code">{{name}}</span>
          </option>
        </optgroup>
      </select>
      <output>{{choices.length}} selected / {{changes}} edits</output>
      <button type="reset">Reset</button>
    </form>
  </main>
</template>
<style>
main{padding:20px;gap:12px}
form{gap:10px}
select{width:280px;padding:4px}
small{color:#5f677a}
.code{font-weight:bold}
</style>
