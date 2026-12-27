<script setup>
// Open only the named applications included with this project.
const mode = ref(0)
const adapters = ['Ethernet', 'Wi-Fi', 'USB']
const notes = [
  'Connect a cable. The firmware needs a Simple Network driver.',
  'Check the radio in 4. Tools 5–7 read EFI/WIFI.CFG on your private drive.',
  'Enable RNDIS tethering on your phone. Mobile data charges may apply.'
]
const tools = [
  { title: 'Hardware', help: 'PCI and firmware drivers' },
  { title: 'Sound check', help: 'Outputs and test tones' },
  { title: 'Video player', help: 'Open a local film' }
]
const online = [
  { title: 'Connection', help: 'Check the interface' },
  { title: 'HTTP client', help: 'Fetch text and JSON' },
  { title: 'Screening room', help: 'Video by URL or catalog' },
  { title: 'Live radio', help: 'Play an MP3 stream' }
]

function open(index) {
  if (index === 1) uefi.launch('/EFI/devices.efi')
  if (index === 2) uefi.launch('/EFI/audio-test.efi')
  if (index === 3) uefi.launch('/EFI/large-video.efi')
  if (mode.value === 0) {
    if (index === 4) uefi.launch('/EFI/network.efi')
    if (index === 5) uefi.launch('/EFI/ethernet-http.efi')
    if (index === 6) uefi.launch('/EFI/ethernet-video.efi')
    if (index === 7) uefi.launch('/EFI/ethernet-radio.efi')
  } else if (mode.value === 1) {
    if (index === 4) uefi.launch('/EFI/wifi.efi')
    if (index === 5) uefi.launch('/EFI/wifi-http.efi')
    if (index === 6) uefi.launch('/EFI/wifi-video.efi')
    if (index === 7) uefi.launch('/EFI/wifi-radio.efi')
  } else {
    if (index === 4) uefi.launch('/EFI/usb-network.efi')
    if (index === 5) uefi.launch('/EFI/usb-http.efi')
    if (index === 6) uefi.launch('/EFI/usb-video.efi')
    if (index === 7) uefi.launch('/EFI/usb-radio.efi')
  }
}
function shortcut(key) {
  if (key >= 49 && key <= 55) open(key - 48)
}
</script>

<template>
  <main
    @keydown="shortcut($event.keyCode)"
    @keydown.f1="mode = 0"
    @keydown.f2="mode = 1"
    @keydown.f3="mode = 2"
    @keydown.left.prevent="mode = (mode + 2) % 3"
    @keydown.right.prevent="mode = (mode + 1) % 3"
  >
    <article>
      <header>
        <svg width="44" height="40" viewBox="0 0 48 44">
          <path d="M1 4 H12 L24 25 L36 4 H47 L24 43 Z" fill="#85e5c4" />
          <path d="M14 4 H21 L24 10 L27 4 H34 L24 21 Z" fill="#f3f6fa" />
        </svg>
        <h1>VueFI</h1>
        <h1 class="muted">PC Kit</h1>
        <div class="space" />
        <p>UEFI {{ uefi.version }} / {{ uefi.width }} × {{ uefi.height }}</p>
      </header>
      <section>
        <strong>ON THIS PC</strong>
        <div class="local">
          <button
            v-for="(app, i) in tools"
            :key="app.title"
            class="tile"
            :id="'local' + i"
            @click="open(i + 1)"
          >
            <div class="row">
              <p class="num">{{ i + 1 }}</p>
              <h2>{{ app.title }}</h2>
            </div>
            <p>{{ app.help }}</p>
          </button>
        </div>
      </section>
      <section>
        <nav>
          <strong>NETWORK</strong>
          <div class="space" />
          <button
            v-for="(name, i) in adapters"
            :key="name"
            :id="'mode' + i"
            :class="{ active: mode === i }"
            @click="mode = i"
          >
            F{{ i + 1 }} {{ name }}
          </button>
        </nav>
        <p id="note">{{ notes[mode] }}</p>
        <div class="online">
          <button
            v-for="(app, i) in online"
            :key="app.title"
            class="row tool"
            :id="'net' + i"
            @click="open(i + 4)"
          >
            <p class="num">{{ i + 4 }}</p>
            <div class="info">
              <h2>{{ app.title }}</h2>
              <p>{{ i === 0 ? adapters[mode] + ' setup' : app.help }}</p>
            </div>
            <p>→</p>
          </button>
        </div>
      </section>
      <footer>
        <p>1–7 Open / ← → Interface / Esc Back</p>
        <p class="status">{{ uefi.status }}</p>
      </footer>
    </article>
  </main>
</template>

<style>
main {
  background: #101923;
  color: #f3f6fa;
  align-items: center;
  justify-content: center;
  padding: 18px;
}
article {
  width: 738px;
  gap: 24px;
}
header,
nav,
.row,
footer {
  flex-direction: row;
  align-items: center;
  gap: 10px;
}
h1 {
  font-size: 32px;
}
h2 {
  font-size: 18px;
}
p {
  color: #b7c9d6;
  font-size: 15px;
}
.muted {
  color: #8ba4b8;
}
.space,
.info {
  flex: 1;
}
.info {
  gap: 3px;
  align-items: flex-start;
}
section {
  gap: 12px;
}
strong {
  color: #85e5c4;
  font-size: 14px;
}
.local,
.online {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 12px;
}
.online {
  grid-template-columns: repeat(2, 1fr);
}
button {
  background: #1e3040;
  color: #f3f6fa;
  border-width: 0;
  border-radius: 9px;
  padding: 10px 18px;
  outline-color: #ffce82;
}
button:hover {
  background: #30495c;
}
.active,
.active:hover {
  background: #85e5c4;
  color: #10232c;
}
.tile {
  flex-direction: column;
  align-items: flex-start;
  gap: 9px;
  padding: 16px;
}
.tool {
  padding: 14px 18px;
  gap: 14px;
}
.num {
  background: #30495c;
  color: #f3f6fa;
  padding: 4px 9px;
  border-radius: 6px;
  font-weight: bold;
}
footer {
  justify-content: space-between;
}
.status {
  color: #f6cc92;
  white-space: nowrap;
  text-overflow: ellipsis;
  overflow: hidden;
  max-width: 395px;
}
</style>
