import fs from 'node:fs/promises'
import path from 'node:path'
import { makeFilm } from './film.js'

export async function makePlaylist(dir) {
  await makeFilm(dir)
  await fs.writeFile(
    path.join(dir, 'App.vue'),
    `<script setup>
  const loads = ref(0)
  const decks = ref([])
  const tracks = reactive([
    {name:'North', status:'Ready', position:0, level:80},
    {name:'South', status:'Ready', position:0, level:25}
  ])
  function replace(){
    tracks.splice(0, 1, {name:'East',status:'Ready',position:0,level:50})
  }
  </script>
  <template><main @keydown.f1="decks.value[0].seekMs(1300)" @keydown.f2="tracks.reverse()" @keydown.f3="replace" @keydown.f4="tracks.pop()">
    <h1>Mix · {{loads}} loaded · {{decks.length}} decks</h1>
    <div v-for="row in tracks" :key="row.name" class="track">
      <video ref="decks" :id="row.name" src="./clip.mp4" controls storage="external" :volume="row.level"
        @loadedmetadata="loads++" @play="row.status='Playing'" @pause="row.status='Paused'"
        @seeked="row.position=$event.currentTimeMs" @timeupdate="row.position=$event.currentTimeMs"
        @ended="row.status='Done'" @volumechange="row.level=$event.volume" />
      <p>{{row.name}} · {{row.status}} {{row.position}} ms · {{row.level}}</p>
    </div>
    <p v-if="decks.length">First · {{decks[0].volume}} · {{decks[0].currentFrame}}</p>
    <button @click="tracks.reverse()">F2 · Reverse</button>
    <button @click="replace">F3 · New take</button>
  </main></template>
  <style>
  main { padding:12px;gap:8px }
  .track { display:flex;align-items:center;gap:12px }
  video { width:384px;height:216px;border:2px solid #335577;box-sizing:border-box }
  </style>`
  )
}
