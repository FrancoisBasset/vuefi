<script setup>
const sound = uefi.audio
const ports = sound.devices
const volume = ref(35)
const channel = ref(0)
watch(volume, () => sound.setVolume(volume.value), { immediate: true })

function test(side) {
  channel.value = side
  sound.test(side)
}
function next() {
  if (ports.length > 1) sound.select((sound.selected + 1) % ports.length)
}
function mute() {
  sound.setMuted(!sound.muted)
}
</script>

<template>
  <main
    @keydown.l.prevent="test(1)"
    @keydown.r.prevent="test(2)"
    @keydown.b.prevent="test(0)"
    @keydown.m.prevent="mute"
    @keydown.n.prevent="next"
    @keydown.f5="sound.refresh()"
  >
    <article>
      <header>
        <div>
          <p class="label">AUDIO / OUTPUT</p>
          <h1>Sound check</h1>
        </div>
        <div class="space" />
        <button id="refresh" @click="sound.refresh()">F5 Scan</button>
      </header>
      <section>
        <nav>
          <div class="space">
            <h2 id="port">{{ sound.available ? ports[sound.selected].name : 'No audio output' }}</h2>
            <p v-if="sound.available">
              {{ uefi.audioDevice }} · {{ ports[sound.selected].rate }} Hz · Pin
              {{ ports[sound.selected].pin }}
            </p>
            <p v-else class="problem" id="reason">{{ sound.status }}</p>
          </div>
          <p>{{ sound.selected + 1 }} / {{ ports.length }}</p>
          <button id="next" @click="next" :disabled="ports.length < 2">N Next</button>
        </nav>
        <nav>
          <button id="mute" @click="mute">{{ sound.muted ? 'M  Unmute' : 'M  Mute' }}</button>
          <input type="range" min="0" max="100" step="5" v-model="volume" aria-label="Master volume" />
          <h2 class="level" id="gain">{{ sound.volume }}%</h2>
        </nav>
      </section>
      <section>
        <nav>
          <button
            class="channel"
            :class="{ active: sound.testing && !sound.muted && channel !== 2 }"
            :disabled="!sound.available"
            id="left"
            @click="test(1)"
          >
            L Left
          </button>
          <button
            class="channel"
            :class="{ active: sound.testing && !sound.muted && channel !== 1 }"
            :disabled="!sound.available"
            id="right"
            @click="test(2)"
          >
            R Right
          </button>
        </nav>
        <nav>
          <button id="both" class="primary" :disabled="!sound.available" @click="test(0)">
            B Both channels
          </button>
          <div class="space" />
          <p id="state">
            {{
              !sound.available
                ? 'Unavailable'
                : sound.muted || !sound.volume
                  ? 'Muted'
                  : sound.testing
                    ? 'Testing…'
                    : 'Ready'
            }}
          </p>
        </nav>
      </section>
      <footer>
        <p v-if="!sound.available" id="usb">{{ sound.usbStatus }} · F5 to rescan</p>
        <p v-else-if="!sound.testing && sound.testTransferMs > 0" id="progress" class="progress">
          Controller advanced {{ sound.testTransferMs }} ms during the test
        </p>
        <p v-else>600 Hz · 0.6 s · Start at low volume</p>
        <p>Esc Exit</p>
      </footer>
    </article>
  </main>
</template>

<style>
main {
  background: #131d25;
  color: #f7f9fa;
  align-items: center;
  justify-content: center;
  padding: 18px;
}
article {
  width: 650px;
  gap: 16px;
}
header,
footer,
nav {
  flex-direction: row;
  align-items: center;
  gap: 16px;
}
footer {
  justify-content: space-between;
}
.space,
.channel,
input {
  flex: 1;
}
input {
  accent-color: #9de5d1;
}
section {
  padding: 18px;
  gap: 20px;
  background: #20313c;
  border-radius: 12px;
}
h1 {
  font-size: 34px;
}
h2 {
  font-size: 22px;
}
p {
  color: #bbd0d5;
  font-size: 15px;
}
.label {
  color: #9de5d1;
  font-weight: bold;
}
.problem {
  color: #ffba82;
}
.progress {
  color: #7ee0c1;
}
.level {
  width: 68px;
  text-align: right;
}
button {
  padding: 10px 16px;
  border-width: 0;
  border-radius: 7px;
  background: #344d5c;
  color: white;
  outline-color: #ffd291;
}
.channel {
  height: 90px;
  font-size: 24px;
}
button:hover {
  background: #426476;
}
.primary,
.active {
  background: #9de5d1;
  color: #132732;
}
button:disabled {
  background: #263d4b;
  color: #abc0c8;
}
</style>
