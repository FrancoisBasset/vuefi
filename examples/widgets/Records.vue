<script setup>
const list = reactive([
  { id: 1, title: 'Review', done: true },
  { id: 2, title: 'Compile', done: false },
  { id: 3, title: 'Boot', done: false }
])
const next = ref(4)
const checked = ref(0)

watchEffect(() => {
  let total = 0
  for (const row of list) {
    if (row.done) total++
  }
  checked.value = total
})

function add() {
  if (list.length >= 5) return
  list.push({ id: next.value, title: 'Task ' + next.value, done: false })
  next.value++
}
</script>
<template>
  <section @keydown.f10="list.reverse()">
    <header>
      <button id="add" @click="add" :disabled="list.length >= 5">Add row</button>
      <button @click="list.reverse()">Reverse · F10</button>
      <output>{{checked}} / {{list.length}} complete</output>
    </header>
    <table>
      <colgroup><col width="90" /><col/><col width="120"/></colgroup>
      <thead><tr><th>Done</th><th>Task</th><th>Action</th></tr></thead>
      <tbody>
        <tr v-for="(row, i) in list" :key="row.id">
          <td><input type="checkbox" v-model="row.done" :id="'done'+row.id" /></td>
          <td><input v-model="row.title" :id="'task'+row.id" maxlength="24"/></td>
          <td><button class="remove" @click="list.splice(i, 1)">Remove</button></td>
        </tr>
      </tbody>
    </table>
  </section>
</template>
<style>
section { gap: 14px; }
header { flex-direction: row; gap: 10px; align-items: center; }
output { margin-left: auto; }
button { background: #115b4e; color: white; border-width: 0; border-radius: 6px; padding: 8px 12px; }
.remove { padding: 6px 12px; background: #f9eeea; color: #983e25; }
table { width: 100%; border-spacing: 3px; }
th, td { padding: 5px 10px; background: #f0f5f3; }
th { background: #dceae4; }
input[type=text] { width: 100%; }
</style>
