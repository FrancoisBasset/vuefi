<script setup>
const path = ref('\\EFI\\CARD.MP4')
const film = ref(null)

function back() {
  film.value.seekMs(film.value.currentTimeMs - 10000)
}
function forward() {
  film.value.seekMs(film.value.currentTimeMs + 10000)
}
function middle() {
  film.value.seekMs(film.value.durationMs / 2)
}
</script>

<template>
  <main @keydown.j="back" @keydown.l="forward" @keydown.k="film.value.toggle()" @keydown.m="middle">
    <link rel="attachment" href="./card.mp4" />
    <article>
      <header>
        <div>
          <p class="label">MEDIA / FROM DISK</p>
          <h1>Long distance</h1>
        </div>
        <div class="space" />
        <input id="open" type="file" accept=".mp4,.mov,.m4v,.vfs" v-model="path" />
      </header>
      <video id="film" ref="film" :file="path" formats="mp4,mov,m4v,vfs" controls />
      <nav>
        <button id="back" @click="back">J −10 s</button>
        <button class="primary" id="toggle" @click="film.value.toggle()">
          {{ film.playing ? 'K   Pause' : 'K   Play' }}
        </button>
        <button id="forward" @click="forward">L +10 s</button>
        <div class="space" />
        <button id="mid" @click="middle">M Halfway</button>
      </nav>
      <p v-if="film.error" id="error">{{ film.error }}</p>
      <footer v-else>
        <p id="frame">Frame {{ film.currentFrame + 1 }} / {{ film.frameCount }}</p>
        <p>
          {{ film.sizeMiB ? film.sizeMiB + ' MiB' : 'Under 1 MiB' }} · {{ film.videoWidth }} ×
          {{ film.videoHeight }}
        </p>
      </footer>
    </article>
  </main>
</template>

<style>
main {
  background: #121c24;
  color: white;
  align-items: center;
  justify-content: center;
  padding: 12px;
}
article {
  width: 640px;
  gap: 12px;
}
header,
footer,
nav {
  flex-direction: row;
  align-items: center;
  gap: 12px;
}
footer {
  justify-content: space-between;
}
input {
  width: 290px;
  padding: 10px;
  border-radius: 6px;
  color: white;
  background: #2c414f;
  border-width: 0;
}
.space {
  flex: 1;
}
h1 {
  font-size: 30px;
}
.label {
  font-size: 13px;
  font-weight: bold;
  color: #8ce5c8;
}
p {
  font-size: 15px;
  color: #cadbe5;
}
#error {
  color: #ffd69e;
}
video {
  width: 640px;
  height: 360px;
  object-fit: contain;
  background: #000000;
  accent-color: #83d9bb;
}
button {
  border-width: 0;
  background: #2c414f;
  color: white;
  outline-color: #ffc781;
  padding: 10px 18px;
  border-radius: 7px;
}
button:hover {
  background: #426576;
}
.primary {
  color: #112e29;
  background: #8ce5c8;
}
</style>
