<script setup>
const enabled = ref(false)
const active = ref('2')
const show = ref(true)
function choose(event) {
  active.value = event.currentTarget.dataset.unitCode
}
</script>
<template>
  <main :class="{ night: enabled }">
    <header>
      <button id="theme" @click="enabled = !enabled">Theme</button>
      <button @click="show = !show">Hint</button>
    </header>
    <p v-if="show">Choose a display</p>
    <article>
      <button v-for="i in 5" :key="i" :data-unit-code="i" :class="{ selected: active === String(i) }" @click="choose">
        Display {{ i }}
      </button>
    </article>
    <output>Selected {{ active }}</output>
  </main>
</template>
<style>
:root { --page: #e8eef4; --panel: white; --ink: #203850; --line: #e09b39; }
.night { --page: #162635; --panel: #2b4257; --ink: #f3fcff; --line: #42bf9f; }
main { background: var(--page); color: var(--ink); padding: 18px; gap: 12px; }
header { display: flex; gap: 10px; }
:where(button) { background: var(--panel); color: var(--ink); padding: 10px 24px; border: 0; border-radius: 6px; }
button:focus { outline-color: var(--line); }
article { display: grid; grid-template-columns: repeat(3, 140px); gap: 10px; }
header + article { padding-top: 40px; }
button[data-unit-code]:nth-of-type(2n+1) { border-bottom: 3px solid var(--ink); }
button.selected { --panel: var(--line); color: #101623; }
.selected ~ button:not(:last-child) { border-right: 4px solid var(--line); }
article > button:hover { --panel: #d3ecf2; color: #203850; }
output { font-size: 19px; }
</style>
