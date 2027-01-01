<script setup>
const film = ref(null)
const loop = ref(true)
const playing = ref(false)
function replay() {
  film.value.currentTimeMs = 0
  film.value.play()
}
</script>

<template>
  <main class="bg-[#10131b] text-white flex flex-col justify-center items-center p-5">
    <article class="flex flex-col gap-4 w-[608px] lg:w-[736px]">
      <header class="flex items-center justify-between">
        <div class="gap-1">
          <p class="text-xs tracking-widest text-amber-300 font-semibold">SHORT FILM</p>
          <h1 class="text-3xl tracking-tight">First light</h1>
        </div>
        <p class="text-slate-300 font-mono">{{ film.currentTime }} s   /   {{ film.duration }} s</p>
      </header>
      <video id="screen" ref="film" controls :loop="loop" poster="./dawn.png"
        class="w-full h-[342px] lg:h-[414px] outline-amber-300"
        @play="playing = true" @pause="playing = false" @ended="playing = false">
        <source src="./flight.mp4" type="video/mp4"/>
        <track kind="captions" src="./sky.vtt" srclang="en" label="English" default/>
        <track kind="captions" src="./ciel.vtt" srclang="fr" label="Français"/>
      </video>
      <nav class="grid grid-cols-4 gap-3">
        <button id="play" class="border-0 bg-amber-300 hover:bg-amber-200 font-semibold rounded-xl py-3 text-slate-950" @click="film.value.toggle()">{{ playing ? 'Pause' : 'Play film' }}</button>
        <button id="replay" class="control" @click="replay">Replay</button>
        <button id="loop" class="control" @click="loop = !loop">{{ loop ? 'Loop on' : 'Loop off' }}</button>
        <button class="control" @click="film.value.requestFullscreen()">Full screen</button>
      </nav>
      <footer class="flex items-center justify-between text-slate-300 text-sm">
        <p>{{ uefi.audio ? uefi.audioDevice : 'No audio device' }}</p>
        <p>F    Full screen     M    Mute     C    {{ film.captionTrack >= 0 ? film.captionLabel : 'Off' }}</p>
      </footer>
    </article>
  </main>
</template>

<style>
.control { @apply rounded-xl border-0 bg-[#252b3a] text-slate-100 hover:bg-[#364055] active:scale-95 outline-amber-300; }
</style>
