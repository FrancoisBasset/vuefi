<script setup>
const wide = ref(false)
const count = ref(0)
</script>
<template>
  <main>
    <h1>Expedition log</h1>
    <article :class="{ wide }">
      <p id="entry">From <b>the station</b> we can see <mark id="ridge">a high ridge and the old road</mark> above the bay.</p>
      <p id="legend">Open <a id="notes" @click="count++">field notes for <em>the trail</em> and the coast</a>, then continue.</p>
      <p class="post" id="post"><small>DAY 01</small> &nbsp; / &nbsp; <strong>North coast</strong><br />Camp <kbd>F1</kbd> near the water</p>
    </article>
    <button id="mode" @click="wide=!wide">Change width</button>
    <output>Notes {{count}}</output>
  </main>
</template>
<style>
main{padding:24px;gap:14px}
article{width:205px;gap:12px}
.wide{width:365px}
p{line-height:24px}
mark{background:#ffdf80}
.post{text-align:center;background:#edf2f7;padding:8px;}
a{color:#185291}
</style>
