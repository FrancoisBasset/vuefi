<script setup>
const wide = ref(false)
const count = ref(3)
</script>
<template>
  <main :class="{ wide }">
    <h3>Route planner</h3>
    <aside>
      <button @click="wide = !wide">Swap sides</button>
      <button @click="count = count === 3 ? 5 : 3">Stops</button>
    </aside>
    <section>
      <p v-for="i in count" :key="i">Stop {{ i }}</p>
    </section>
    <footer>{{ count }} stops</footer>
  </main>
</template>
<style>
main {
  display: grid;
  padding: 16px;
  gap: 12px;
  grid-template-areas: "title title" "actions map" "actions note";
  grid-template-rows: 40px 1fr 44px;
  grid-template-columns: minmax(160px, 1fr) 3fr;
  background: #e8eef4;
  color: #142638;
}
.wide {
  grid-template-areas: "title title" "map actions" "note actions";
  grid-template-columns: 3fr minmax(160px, 1fr);
}
h3 { grid-area: title; font-size: 24px; }
aside { grid-area: actions; background: #203850; padding: 12px; gap: 12px; }
button { width: 100%; padding: 10px; background: white; border: 0; border-radius: 6px; }
button:focus { outline-color: #54ceb8; }
section {
  grid-area: map;
  display: grid;
  gap: 8px;
  grid-template: repeat(3, 1fr) / repeat(2, 1fr);
  grid-auto-flow: dense;
}
p { background: white; font-size: 20px; text-align: center; }
p:first-child { grid-row: span 2; background: #47bc9c; }
p:last-child { background: #ffd980; }
footer { grid-area: note; background: #cbd9e7; padding: 0 16px; }
</style>
