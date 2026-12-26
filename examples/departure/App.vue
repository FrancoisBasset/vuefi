<script setup>
// Launches stay explicit. Completing or skipping the film just opens a menu.
const intro = ref(true)
const muted = ref(true)
const player = ref(null)

function board() {
  intro.value = false
}
</script>

<template>
  <main @keydown.f4="intro = !intro" @keydown.m="muted = !muted">
    <article>
      <header>
        <p class="label">DEPARTURES    /    01</p>
        <p>{{ uefi.clock }}</p>
      </header>
      <section v-if="intro" class="opening">
        <video ref="player" src="./flight.mp4" autoplay :muted="muted" @ended="board" />
        <footer>
          <button class="primary" @click="board">Skip intro</button>
          <div class="space"/>
          <button :disabled="!uefi.audio" @click="muted = !muted">
            {{ !uefi.audio ? 'Audio unavailable' : muted ? 'M  Sound off' : 'M  Sound on' }}
          </button>
          <p>0:0{{ player.currentTime }} / 0:0{{ player.duration }}</p>
        </footer>
      </section>
      <section v-else class="menu">
        <img src="./dawn.png" width="640" height="154" alt="Airplane in flight over a bay" />
        <h1>Choose a destination</h1>
        <button id="cabin" class="entry" @click="uefi.launch('/EFI/Cabin.efi')">01    Flight computer    →</button>
        <button id="display" class="entry" @click="uefi.launch('/EFI/Display.efi')">02    Display check    →</button>
        <footer>
          <button @click="intro = true">F4  Replay</button>
          <div class="space"/>
          <button @click="uefi.exit()">Return to firmware</button>
        </footer>
        <p>{{ uefi.status }}</p>
      </section>
    </article>
  </main>
</template>

<style>
main {
  background: #101b32; color: #f1f6ff; align-items: center;
  justify-content: center; padding: 18px;
}
article { width: 640px; gap: 16px; }
header, footer { flex-direction: row; align-items: center; justify-content: space-between; gap: 16px; }
header { height: 24px; }
.label { color: #ffd292; font-weight: bold; letter-spacing: 3px; }
.space { flex: 1; }
p { color: #adc5e0; font-size: 15px; }
h1 { font-size: 30px; }
section { gap: 14px; }
video { width: 640px; height: 360px; }
img { object-fit: cover; border-radius: 12px; }
button {
  background: #223b5a; color: #f1f6ff; padding: 12px 18px;
  border-radius: 9px; border-width: 0; font-weight: bold; outline-color: #83f8ec;
}
button:hover { background: #34516e; }
button:disabled { color: #adc5e0; }
.entry { width: 100%; padding: 17px 22px; text-align: left; font-size: 19px; }
.primary, .entry:focus { background: #ffd292; color: #101b32; }
.primary:hover { background: #ffe3b8; }
</style>
