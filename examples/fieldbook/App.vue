<script setup>
import Log from './Log.vue'
const names = ['North pier', 'Beacon hill', 'West point', 'Harbour']
const calls = ['P01', 'B02', 'W03', 'H04']
const distance = [3, 5, 6, 2]
const times = [45, 80, 95, 30]
const stage = ref(0)
const minutes = ref(0)
const covered = ref(0)
function advance() {
  if (stage.value < names.length) {
    minutes.value += times[stage.value]
    covered.value += distance[stage.value]
    stage.value++
  }
}
function restart() {
  stage.value = 0
  covered.value = 0
  minutes.value = 0
}
</script>

<template>
  <html lang="en" @keydown.n="advance" @keydown.r="restart">
    <head>
      <title>Shoreline trail</title>
      <meta name="author" content="VueFI Field Club"/>
    </head>
    <body>
      <header>
        <strong class="stamp">FIELD BOOK    /    04</strong>
        <small>COASTAL SURVEY     •     16 KM</small>
      </header>
      <hgroup>
        <h1>{{ uefi.document.title }}</h1>
        <p v-if="stage < names.length">Next stop   <strong>{{ names[stage] }}</strong> · {{ distance[stage] }} km from here</p>
        <p v-else><strong>Back at the harbour.</strong> All four stops logged.</p>
      </hgroup>
      <Log :step="stage">
        <template #default="{ current }">
          <table>
            <colgroup><col width="88"/><col/><col width="88"/><col width="98"/><col width="110"/></colgroup>
            <thead>
              <tr><th>ID</th><th>STOP</th><th>LEG</th><th>TIME</th><th>LOG</th></tr>
            </thead>
            <tbody>
              <tr v-for="(name, i) in names" :key="name" :class="i === current ? 'next' : 'regular'">
                <td><code>{{ calls[i] }}</code></td>
                <td><strong>{{ name }}</strong></td>
                <td>{{ distance[i] }} km</td>
                <td>{{ times[i] }} min</td>
                <td>{{ i < current ? 'Logged' : i === current ? '→ Next' : '–' }}</td>
              </tr>
            </tbody>
            <tfoot><tr><td colspan="2">Walked so far</td><td>{{ covered }} km</td><td>{{ minutes }} min</td><td>{{ stage }} / 4</td></tr></tfoot>
          </table>
        </template>
      </Log>
      <footer>
        <button id="next" @click="advance" :disabled="stage === 4">Log this stop  →</button>
        <button class="plain" @click="restart">Start over</button>
        <div class="space"/>
        <p><kbd>N</kbd> Log   <kbd>R</kbd> Reset</p>
      </footer>
    </body>
  </html>
</template>

<style>
html { background: #f5f2e9; color: #233d35; align-items: center; justify-content: center; padding: 18px; }
body { gap: 20px; width: 100%; max-width: 720px; }
header, footer { flex-direction: row; align-items: center; justify-content: space-between; gap: 14px; }
.stamp { font-size: 13px; letter-spacing: 2px; color: #a4401e; }
small { color: #5a685f; font-size: 12px; letter-spacing: 1px; }
hgroup { gap: 6px; }
h1 { font-size: 40px; }
thead { background: #1d4237; color: #ffffff; }
th { font-size: 12px; letter-spacing: 1px; text-align: left; }
th, td { padding: 10px 12px; }
td { font-size: 15px; }
.next { background: #f9d59e; color: #793718; }
.regular { background: #fffef9; }
tfoot { background: #dce5d8; font-weight: bold; }
button { padding: 11px 16px; background: #1d4237; color: white; border-width: 0; border-radius: 5px; font-size: 15px; font-weight: bold; }
.plain { background: transparent; color: #1d4237; border-width: 1px; border-color: #88948b; }
.space { flex: 1; }
kbd { background: #fffef9; color: #233d35; }
</style>
