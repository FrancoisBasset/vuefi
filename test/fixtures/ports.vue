<script setup>
const panel = ref(null)
const x = ref(0)
const y = ref(0)
const selected = ref(0)
const banner = ref(false)
const rows = ref(8)
const width = ref(720)
const extent = ref(0)
onMounted(() => { extent.value = panel.value.scrollWidth })
function last() {
  panel.value.scrollTo(panel.value.scrollWidth, panel.value.scrollHeight)
}
function home() {
  panel.value.scrollLeft = 0
  panel.value.scrollTop = 0
}
</script>
<template>
  <main>
    <p v-if="banner">Selection {{ selected }}</p>
    <nav>
      <button @click="last">End</button>
      <button @click="home">Home</button>
      <button @click="panel.scrollBy(40, 20)">More</button>
      <button @click="banner = !banner">Banner</button>
      <button @click="rows = 2; width = 360">Fit</button>
    </nav>
    <section ref="panel" id="panel" @scroll="x = $event.target.scrollLeft; y = $event.currentTarget.scrollTop; extent = panel.scrollWidth">
      <table :style="{ width }">
        <thead>
          <tr><th>Disk</th><th>Block</th><th>Capacity</th><th>Inspect</th></tr>
        </thead>
        <tbody>
          <tr v-for="i in rows" :key="i">
            <th>FS{{ i }}</th>
            <td>512 B</td>
            <td>{{ i * 4 }} GiB</td>
            <td><button :id="'disk'+i" @click="selected = i">Open {{ i }}</button></td>
          </tr>
        </tbody>
      </table>
    </section>
    <output>{{ x }} / {{ y }} of {{ extent }} · Disk {{ selected }}</output>
    <a href="#disk8" v-if="rows === 8">Last disk</a>
  </main>
</template>
<style>
main { padding: 16px; gap: 16px; background: #e8eef4; color: #142638; }
nav { display: flex; gap: 8px; }
button { padding: 6px 8px; background: white; border-radius: 6px; border: 0; }
nav button { border-bottom: 2px solid #aec4d7; }
nav button:focus { border-bottom: 3px double #226356; }
section { width: 360px; height: 180px; overflow: auto; }
table { background: white; border-spacing: 0; }
td, th { height: 40px; padding: 0; text-align: center; white-space: nowrap; }
td { background: #f3f6f9; border-bottom: 1px dashed #b6cbd9; }
td button { height: 40px; width: 100%; background: #cee3ef; border-left: 2px dotted #668ca2; }
thead { position: sticky; top: 0; background: #203850; color: white; }
th:first-child { position: sticky; left: 0; background: #c3ded8; color: #153129; }
thead th:first-child { background: #226356; color: white; }
</style>
