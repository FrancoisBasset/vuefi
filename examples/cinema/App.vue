<script setup>
const film = ref(null)
const sound = ref(null)
const repeat = ref(true)
const playing = ref(false)

function replay() {
  sound.value.stop()
  sound.value.play()
  film.value.currentTimeMs = 0
  film.value.play()
}
</script>

<template>
  <main>
    <section>
      <header>
        <p class="badge">VUEFI   /   SCREENING ROOM</p>
        <p class="clock">00:0{{ film.currentTime }}  /  00:0{{ film.duration }}</p>
      </header>
      <h1>First light</h1>
      <video ref="film" controls poster="./dawn.png" :loop="repeat"
        @play="playing = true" @pause="playing = false" @ended="playing = false">
        <source src="./flight.mp4" type="video/mp4" />
        <track kind="captions" src="./sky.vtt" srclang="en" label="English" default />
        <track kind="captions" src="./ciel.vtt" srclang="fr" label="Français" />
      </video>
      <nav>
        <button class="primary" @click="film.value.toggle()">{{ playing ? 'Pause' : 'Play film' }}</button>
        <button @click="replay">Replay</button>
        <button @click="repeat = !repeat">{{ repeat ? 'Loop on' : 'Loop off' }}</button>
        <button @click="film.value.requestFullscreen()">Full screen</button>
      </nav>
      <footer>
        <p class="note">{{ uefi.audio ? uefi.audioDevice : 'No audio device' }}   /   Stereo</p>
        <p class="note">F  Full screen    M  Mute    C  {{ film.captionTrack >= 0 ? film.captionLabel : 'Off' }}</p>
      </footer>
      <audio ref="sound" src="./switch.wav" volume="65" />
    </section>
  </main>
</template>

<style>
main {
  background: #0e1625;
  color: #f5f8ff;
  align-items: center;
  justify-content: center;
  padding: 18px;
}
section { width: 608px; gap: 12px; }
header, footer, nav { flex-direction: row; align-items: center; justify-content: space-between; }
.badge { color: #86eace; font-size: 13px; font-weight: bold; letter-spacing: 2px; }
.clock, .note { color: #b1c2dc; font-size: 15px; }
h1 { font-size: 36px; }
video { width: 608px; height: 342px; outline-color: #9dcce8; }
nav { gap: 10px; }
button {
  background: #223249;
  color: white;
  padding: 12px 4px;
  flex: 1;
  border-width: 0;
  border-radius: 6px;
  outline-color: #86eace;
}
.primary { background: #86eace; color: #102338; font-weight: bold; }
</style>
