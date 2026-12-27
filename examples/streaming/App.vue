<script setup>
const network = useNetwork()
const videos = ref([])
const film = ref(null)
const url = ref('')
const title = ref('Choose a film')
const catalog = ref('http://10.0.2.2:8181/videos')
const error = ref('')
const busy = ref(false)

onMounted(() => {
  if (network.interface === 'preview') catalog.value = 'http://127.0.0.1:8181/videos'
})

async function browse() {
  if (busy.value) return
  busy.value = true
  error.value = ''
  try {
    const response = await fetch(catalog.value)
    if (!response.ok) throw new Error('HTTP ' + response.status)
    const data = await response.json()
    if (data.videos.length < 1 || data.videos.length > 4)
      throw new Error('Provide a catalog with one to four films')
    videos.value = data.videos
  } catch (e) {
    error.value = e.message
  } finally {
    busy.value = false
  }
}

function selectFilm(name, source) {
  if (!source || busy.value) return
  error.value = ''
  title.value = name
  if (url.value === source) {
    film.value.seekMs(0)
    film.value.play()
  } else {
    url.value = source
  }
}

function close() {
  url.value = ''
  title.value = 'Choose a film'
}
</script>

<template>
  <main>
    <article>
      <header>
        <strong>SCREENING ROOM</strong>
        <p>{{ network.interface }} · {{ network.status }}</p>
      </header>
      <h1>{{ title }}</h1>
      <section v-if="!url">
        <p>Enter a JSON catalog or a direct MP4, M4V or MOV address.</p>
        <div class="line">
          <input id="address" v-model="catalog" aria-label="Catalog or video URL" />
          <button id="load" :disabled="busy || !catalog" @click="browse">{{ busy ? 'Loading…' : 'Get films' }}</button>
          <button id="play" class="direct" :disabled="busy || !catalog" @click="selectFilm('Direct playback', catalog)">Play URL</button>
        </div>
        <p v-if="error" class="error">{{ error }}</p>
      </section>
      <section v-else class="screen">
        <video id="film" ref="film" :src="url" formats="mp4,mov,m4v" width="544" height="306" controls autoplay />
        <footer>
          <div>
            <p v-if="film.error" class="error">{{ film.error }}</p>
            <p v-else-if="film.buffering">Buffering…</p>
            <p v-else>{{ film.ended ? 'Finished' : film.playing ? 'Playing' : 'Paused' }} · {{ film.currentTime }} / {{ film.duration }} s</p>
            <p>{{ film.bufferedBytes / 1024 }} KiB in memory</p>
          </div>
          <button id="back" @click="close">Catalog</button>
        </footer>
      </section>
      <nav v-if="!url && videos.length > 0">
        <button v-for="(video, i) in videos" :key="video.url" :id="'item'+i"
          @click="selectFilm(video.title, video.url)">
          <img :src="video.thumbnail" width="112" height="64" @error="error=$event.error" />
          <span>{{ video.title }}</span>
          <strong>PLAY</strong>
        </button>
      </nav>
    </article>
  </main>
</template>

<style>
main { background: #161623; color: #ffffff; align-items: center; justify-content: center; }
article { width: 544px; gap: 14px; }
header, footer, .line, nav button { flex-direction: row; align-items: center; justify-content: space-between; gap: 12px; }
section, nav { gap: 10px; }
strong { color: #bfb3ff; font-size: 13px; letter-spacing: 1px; }
h1 { margin: 0; font-size: 32px; }
p { color: #cdcee2; font-size: 14px; margin: 0; }
input { flex: 1; background: #26283b; padding: 11px; border: 1px solid #54586c; color: white; border-radius: 6px; }
button { padding: 12px 18px; border: 0; border-radius: 6px; background: #bfb3ff; color: #171728; }
.direct { background: #39405c; color: white; }
button:hover { background: #d7cdff; }
nav button { width: 100%; background: #292a40; padding: 8px 18px 8px 8px; color: #f1f1ff; gap: 18px; }
.direct:hover, nav button:hover { background: #3a3b55; }
nav span { flex: 1; font-weight: bold; }
img { object-fit: cover; border-radius: 6px; }
.error { color: #ffb09f; }
</style>
