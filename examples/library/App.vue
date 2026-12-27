<script setup>
const file = ref('')
const title = ref('First light')
const note = ref('')
const page = ref(0)
const soundOnly = ref(false)
const photo = ref(null)
const movie = ref(null)
const song = ref(null)
const image = computed(() => isPhoto(file.value.toLowerCase()))
const sound = computed(() => soundOnly.value || isSound(file.value.toLowerCase()))

function isSound(name) {
  return name.endsWith('.wav') || name.endsWith('.mp3') || name.endsWith('.aac') || name.endsWith('.m4a')
    || name.endsWith('.ogg') || name.endsWith('.oga')
}

function isMovie(name) {
  return name.endsWith('.mov') || name.endsWith('.mp4') || name.endsWith('.m4v')
}

function isPhoto(name) {
  return name.endsWith('.bmp') || name.endsWith('.png') || name.endsWith('.jpg') || name.endsWith('.jpeg') || name.endsWith('.gif')
}

function open(path, name) {
  const lower = path.toLowerCase()
  if (path !== '' && !lower.endsWith('.vfm') && !lower.endsWith('.avi') && !isMovie(lower) && !isSound(lower) && !isPhoto(lower)) {
    note.value = 'Unsupported file. Choose an image, a movie or an audio track.'
    return
  }
  file.value = path
  title.value = name
  soundOnly.value = false
  note.value = ''
}

function visit(i) {
  if (uefi.files[i].directory) {
    uefi.open(i)
    page.value = 0
    note.value = ''
  } else open(uefi.files[i].path, uefi.files[i].name)
}

function next() {
  if ((page.value + 1) * 6 < uefi.files.length) page.value++
  else if (uefi.moreFiles) {
    uefi.nextFiles()
    page.value = 0
  }
}

function previous() {
  if (page.value > 0) page.value--
  else if (uefi.filePage > 0) {
    uefi.previousFiles()
    page.value = Math.max(0, (uefi.files.length - 1) / 6)
  }
}

function refresh() {
  uefi.refresh()
  page.value = 0
  note.value = ''
}

function volume() {
  refresh()
  if (uefi.volumes.length > 0) uefi.selectVolume((uefi.volume + 1) % uefi.volumes.length)
}

onMounted(() => {
  for (let i = 0; i < uefi.files.length; i++) {
    if (uefi.files[i].directory && uefi.files[i].name.toUpperCase() === 'EFI') {
      visit(i)
      break
    }
  }
})
</script>

<template>
  <main @keydown.f7="open('\\EFI\\COVE.MP4', 'Cove')" @keydown.f6="volume" @keydown.f5="refresh"
    @keydown.f2="open('', 'First light')" @keydown.f3="open('\\EFI\\ISLE.BMP', 'ISLE.BMP')"
    @keydown.f4="open('\\EFI\\TIDE.WAV', 'TIDE.WAV')">
    <link rel="attachment" href="./isle.bmp" />
    <link rel="attachment" href="./tide.wav" />
    <link rel="attachment" href="./cove.mp4" />
    <article>
      <header>
        <h1>Media library</h1>
        <div class="space"/>
        <button @click="refresh">F5  Refresh</button>
        <button class="accent" @click="volume">F6  Switch volume</button>
      </header>
      <section>
        <aside>
          <p class="label" v-if="uefi.volumes.length">{{ uefi.volumes[uefi.volume].name }}</p>
          <p class="single">{{ uefi.path }}</p>
          <div class="list">
            <p v-if="!uefi.files.length">No entries here</p>
            <button v-for="i in Math.min(6, uefi.files.length - page * 6)" :key="i"
              class="entry" :class="{ folder: uefi.files[page * 6 + i - 1].directory,
               current: file === uefi.files[page * 6 + i - 1].path }" @click="visit(page * 6 + i - 1)">
              {{ uefi.files[page * 6 + i - 1].directory ? '→ ' : '' }}{{ uefi.files[page * 6 + i - 1].name }}
            </button>
          </div>
          <nav>
            <button @click="uefi.up(); page = 0">Up</button>
            <button @click="previous" :disabled="page === 0 && !uefi.filePage">Prev</button>
            <button @click="next" :disabled="(page + 1) * 6 >= uefi.files.length && !uefi.moreFiles">Next</button>
          </nav>
        </aside>
        <div class="screen">
          <h2 class="single">{{ title }}</h2>
          <figure>
            <video v-if="!file" src="./flight.mp4" storage="external" controls />
            <img v-else-if="image" ref="photo" :file="file" />
            <div v-else-if="sound" class="listen">
              <svg width="230" height="90" viewBox="0 0 230 90">
                <rect v-for="i in 23" :key="i" :x="(i - 1) * 10" width="6" rx="3"
                  :y="41 - (song.peakLeft * (i * 13 % 40) / 100)"
                  :height="8 + (song.peakLeft * (i * 13 % 40) / 100) * 2" fill="#80dfd3" />
              </svg>
              <p>{{ song.currentTime }} / {{ song.duration }} seconds</p>
              <audio ref="song" :file="file" autoplay controls loop/>
            </div>
            <video v-else id="direct" ref="movie" :file="file" autoplay controls />
          </figure>
          <footer>
            <p v-if="image">{{ photo.error ? photo.error : (photo.naturalWidth + ' × ' + photo.naturalHeight) }}</p>
            <p v-else-if="sound">{{ song.error ? song.error : uefi.audioDevice }}</p>
            <p v-else-if="file">{{ movie.error ? movie.error : uefi.audioDevice }}</p>
            <p v-else>{{ uefi.audio ? uefi.audioDevice : 'No audio device' }}</p>
            <button v-if="file.toLowerCase().endsWith('.vfm') || isMovie(file.toLowerCase())" @click="soundOnly = !soundOnly">
              {{ soundOnly ? 'Video' : 'Audio only' }}
            </button>
            <button v-if="image && photo.animated" @click="photo.value.toggle()">{{ photo.playing ? 'Pause GIF' : 'Play GIF' }}</button>
          </footer>
        </div>
      </section>
      <nav>
        <button @click="open('', 'First light')">F2  Film</button>
        <button @click="open('\\EFI\\ISLE.BMP', 'ISLE.BMP')">F3  Photo</button>
        <button @click="open('\\EFI\\TIDE.WAV', 'TIDE.WAV')">F4  Audio</button>
        <button @click="open('\\EFI\\COVE.MP4', 'Cove')">F7  MP4</button>
        <div class="space"/>
        <p v-if="note">{{ note }}</p>
        <p v-else>VFM AVI MP4 MOV · WAV MP3 AAC M4A Ogg · BMP PNG GIF JPEG</p>
      </nav>
    </article>
  </main>
</template>

<style>
main {
  background: #10191f; color: #f1f6ff;
  padding: 18px; align-items: center; justify-content: center;
}
article { width: 742px; gap: 18px; }
header, section, nav, footer { flex-direction: row; align-items: center; gap: 10px; }
.space { flex: 1; }
h1 { font-size: 32px; }
h2 { font-size: 19px; }
aside, .screen { height: 372px; padding: 14px; gap: 9px; background: #1b2b35; border-radius: 12px; }
aside { width: 244px; }
.screen { flex: 1; }
p { color: #afc1cb; font-size: 15px; }
.label { color: #80dfd3; font-weight: bold; }
.single, .entry, .label { white-space: nowrap; text-overflow: ellipsis; overflow: hidden; }
.list { gap: 5px; flex: 1; }
button {
  background: #2e4653; color: white; font-size: 15px; padding: 10px 15px;
  border-radius: 6px; border-width: 0; outline-color: #93e8ff;
}
article > nav p { width: 280px; text-align: right; }
aside nav button { flex: 1; padding: 10px 0; }
button:disabled { color: #99acb5; background: #253842; }
.entry { padding: 7px; background: #243a47; text-align: left; }
.folder { color: #9cdeef; }
button:hover { background: #416376; }
.accent, .current { background: #80dfd3; color: #0a2429; font-weight: bold; }
figure { width: 460px; height: 258px; background: #0f1419; align-items: center; justify-content: center; }
img, video { width: 460px; height: 258px; object-fit: contain; }
.listen { gap: 18px; align-items: center; }
audio { width: 416px; }
footer { justify-content: space-between; }
footer button { padding: 6px 12px; }
</style>
