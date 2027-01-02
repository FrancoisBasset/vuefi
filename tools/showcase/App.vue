<script setup>
// This is an ordinary VueFI launcher. The bundled gallery keeps app
// choices explicit so the firmware decides whether it can start each EFI.
const page = ref(0)
const tabs = ['Play', 'Tools', 'Basics', 'Devices', 'Online', 'Tailwind', 'Labs']
const first = computed(() => (page.value === 6 ? 44 : page.value === 5 ? 37 : page.value * 8))
const shown = computed(() => (page.value === 4 ? 5 : page.value === 5 ? 7 : page.value === 6 ? 2 : 8))
const apps = [
  { name: 'Field kit', note: 'Forms, graphics and tables', tint: '#90e3c4' },
  { name: 'First light', note: 'Video, sound and captions', tint: '#9ac6ef' },
  { name: 'Field radio', note: 'Stereo ambience and levels', tint: '#e9c688' },
  { name: 'Media library', note: 'Films, photos and sound', tint: '#c4b8ff' },
  { name: 'Landscapes', note: 'Zoom, rotate and pan', tint: '#e8a299' },
  { name: 'Ink & paper', note: 'Brushes and shapes', tint: '#90e3c4' },
  { name: 'Firefly ferry', note: 'A game on a Canvas', tint: '#e9c688' },
  { name: 'Departures', note: 'An opening film and two tools', tint: '#9ac6ef' },
  { name: 'Frame monitor', note: 'Live callback intervals', tint: '#90e3c4' },
  { name: 'Form and time', note: 'Transitions and keyframes', tint: '#e9c688' },
  { name: 'Orbit lab', note: 'SVG and orbital paths', tint: '#c4b8ff' },
  { name: 'Daybook', note: 'Text editing and clipboard', tint: '#9ac6ef' },
  { name: 'Flight plan', note: 'Validation and dialogs', tint: '#e8a299' },
  { name: 'Shoreline trail', note: 'Tables and named slots', tint: '#90e3c4' },
  { name: 'Axis', note: 'Graphics and pointer tuning', tint: '#c4b8ff' },
  { name: 'Minimal', note: 'A form with no CSS', tint: '#9ac6ef' },
  { name: 'Hello UEFI', note: 'Welcome and typing', tint: '#90e3c4' },
  { name: 'Counter', note: 'Reactive state', tint: '#9ac6ef' },
  { name: 'Dashboard', note: 'Clock and memory', tint: '#e8a299' },
  { name: 'Calculator', note: 'An integer keypad', tint: '#e9c688' },
  { name: 'File explorer', note: 'Directories and volumes', tint: '#c4b8ff' },
  { name: 'Diagnostics', note: 'Firmware and display', tint: '#90e3c4' },
  { name: 'Night Shift', note: 'A logic puzzle', tint: '#e9c688' },
  { name: 'Boot menu', note: 'Launch other EFI tools', tint: '#9ac6ef' },
  { name: 'Hardware report', note: 'PCI devices and audio', tint: '#90e3c4' },
  { name: 'Sound check', note: 'Outputs and volume', tint: '#f5bc8d' },
  { name: 'Long distance', note: 'Multi-part movie player', tint: '#8ce5c8' },
  { name: 'Network', note: 'DHCP, IPv6 and DNS', tint: '#92cafd' },
  { name: 'Wi-Fi', note: 'Networks and Wi-Fi profile', tint: '#92cafd' },
  { name: 'HTTP client', note: 'Requests & JSON', tint: '#92cafd' },
  { name: 'Weather', note: 'Live HTTPS or demo', tint: '#92cafd' },
  { name: 'Photo journal', note: 'Remote PNG collection', tint: '#92cafd' },
  { name: 'Screening room', note: 'MP4 over HTTP', tint: '#92cafd' },
  { name: 'Wideband', note: 'Internet radio', tint: '#92cafd' },
  { name: 'Downloads', note: 'Save a copy', tint: '#92cafd' },
  { name: 'Link monitor', note: 'HTTP · network activity', tint: '#92cafd' },
  { name: 'USB Ethernet', note: 'RNDIS and HTTPS test', tint: '#92cafd' },
  { name: 'Overview', note: 'Light and dark dashboard', tint: '#90e3c4' },
  { name: 'Wi-Fi panel', note: 'Scan and connect', tint: '#92cafd' },
  { name: 'Integer', note: 'Calculator and keyboard', tint: '#c4b8ff' },
  { name: 'Files', note: 'Volume browser', tint: '#92cafd' },
  { name: 'Launcher', note: 'Two native boot tools', tint: '#c4b8ff' },
  { name: 'Field notes', note: 'Landscapes and filters', tint: '#f5bc8d' },
  { name: 'Short film', note: 'Player and captions', tint: '#e9c688' },
  { name: 'Waypost', note: 'Pages and route history', tint: '#90e3c4' },
  { name: 'Facet', note: 'Native 3D scenes and glTF', tint: '#80ebc9' }
]

function open(index) {
  if (index === 0) uefi.launch('/EFI/widgets.efi')
  if (index === 1) uefi.launch('/EFI/cinema.efi')
  if (index === 2) uefi.launch('/EFI/audio.efi')
  if (index === 3) uefi.launch('/EFI/library.efi')
  if (index === 4) uefi.launch('/EFI/viewer.efi')
  if (index === 5) uefi.launch('/EFI/sketch.efi')
  if (index === 6) uefi.launch('/EFI/lantern.efi')
  if (index === 7) uefi.launch('/EFI/departure.efi')
  if (index === 8) uefi.launch('/EFI/pulse.efi')
  if (index === 9) uefi.launch('/EFI/motion.efi')
  if (index === 10) uefi.launch('/EFI/orbits.efi')
  if (index === 11) uefi.launch('/EFI/editor.efi')
  if (index === 12) uefi.launch('/EFI/forms.efi')
  if (index === 13) uefi.launch('/EFI/fieldbook.efi')
  if (index === 14) uefi.launch('/EFI/setup.efi')
  if (index === 15) uefi.launch('/EFI/minimal.efi')
  if (index === 16) uefi.launch('/EFI/hello.efi')
  if (index === 17) uefi.launch('/EFI/counter.efi')
  if (index === 18) uefi.launch('/EFI/dashboard.efi')
  if (index === 19) uefi.launch('/EFI/calculator.efi')
  if (index === 20) uefi.launch('/EFI/explorer.efi')
  if (index === 21) uefi.launch('/EFI/diagnostics.efi')
  if (index === 22) uefi.launch('/EFI/game.efi')
  if (index === 23) uefi.launch('/EFI/boot.efi')
  if (index === 24) uefi.launch('/EFI/devices.efi')
  if (index === 25) uefi.launch('/EFI/audio-test.efi')
  if (index === 26) uefi.launch('/EFI/large-video.efi')
  if (index === 27) uefi.launch('/EFI/network.efi')
  if (index === 28) uefi.launch('/EFI/wifi.efi')
  if (index === 29) uefi.launch('/EFI/http-client.efi')
  if (index === 30) uefi.launch('/EFI/weather.efi')
  if (index === 31) uefi.launch('/EFI/remote-gallery.efi')
  if (index === 32) uefi.launch('/EFI/streaming.efi')
  if (index === 33) uefi.launch('/EFI/radio.efi')
  if (index === 34) uefi.launch('/EFI/downloads.efi')
  if (index === 35) uefi.launch('/EFI/connected-dashboard.efi')
  if (index === 36) uefi.launch('/EFI/usb-network.efi')
  if (index === 37) uefi.launch('/EFI/tailwind.efi')
  if (index === 38) uefi.launch('/EFI/tw-wifi.efi')
  if (index === 39) uefi.launch('/EFI/tw-calculator.efi')
  if (index === 40) uefi.launch('/EFI/tw-explorer.efi')
  if (index === 41) uefi.launch('/EFI/tw-boot.efi')
  if (index === 42) uefi.launch('/EFI/tw-gallery.efi')
  if (index === 43) uefi.launch('/EFI/tw-player.efi')
  if (index === 45) uefi.launch('/EFI/three.efi')
  if (index === 44) uefi.launch('/EFI/router.efi')
}

function shortcut(key) {
  if (key >= 49 && key < 49 + shown.value) open(first.value + key - 49)
}
</script>

<template>
  <main
    @keydown="shortcut($event.keyCode)"
    @keydown.f1="page = 0"
    @keydown.f2="page = 1"
    @keydown.f3="page = 2"
    @keydown.f4="uefi.launch('/EFI/studio.efi')"
    @keydown.f5="uefi.launch('/EFI/testcard.efi')"
    @keydown.f6="page = 3"
    @keydown.f7="page = 4"
    @keydown.f8="page = 5"
    @keydown.f9="page = 6"
    @keydown.left.prevent="page = (page + tabs.length - 1) % tabs.length"
    @keydown.right.prevent="page = (page + 1) % tabs.length"
  >
    <article>
      <header>
        <svg width="48" height="44" viewBox="0 0 48 44">
          <path d="M1 4 H12 L24 25 L36 4 H47 L24 43 Z" fill="#90e3c4" />
          <path d="M14 4 H21 L24 10 L27 4 H34 L24 21 Z" fill="#f1f6ff" />
        </svg>
        <h1>VueFI</h1>
        <p>App gallery</p>
        <div class="space" />
        <p class="badge">{{ apps.length + 2 }} APPS / UEFI x64</p>
        <button class="studio" @click="uefi.launch('/EFI/studio.efi')">F4 · Cue Studio</button>
        <button class="check" @click="uefi.launch('/EFI/testcard.efi')">F5 · Signal</button>
      </header>
      <nav>
        <button
          v-for="(tab, i) in tabs"
          :key="tab"
          :id="'page' + i"
          :class="{ active: page === i }"
          @click="page = i"
        >
          F{{ i < 3 ? i + 1 : i + 3 }} · {{ tab }}
        </button>
      </nav>
      <section>
        <button
          class="entry"
          v-for="i in shown"
          :key="first + i"
          :id="'app' + i"
          @click="open(first + i - 1)"
        >
          <p class="index" :style="{ backgroundColor: apps[first + i - 1].tint }">{{ i }}</p>
          <div class="info">
            <h2>{{ apps[first + i - 1].name }}</h2>
            <p>{{ apps[first + i - 1].note }}</p>
          </div>
          <p>→</p>
        </button>
      </section>
      <footer>
        <p>1–8 Open / ← → Pages / Esc Back</p>
        <p>{{ uefi.status }}</p>
      </footer>
    </article>
  </main>
</template>

<style>
main {
  background: #0e1420;
  color: #f1f6ff;
  align-items: center;
  justify-content: center;
  padding: 18px;
}
article {
  width: 716px;
  gap: 20px;
}
header,
footer,
nav {
  flex-direction: row;
  align-items: center;
  gap: 12px;
}
.space,
.info {
  flex: 1;
}
h1 {
  font-size: 34px;
}
h2 {
  font-size: 19px;
}
p {
  color: #acbbcd;
  font-size: 15px;
  font-weight: normal;
}
.badge {
  color: #90e3c4;
  font-weight: bold;
  font-size: 14px;
  letter-spacing: 1px;
}
nav {
  gap: 8px;
}
button {
  background: #1f2a3a;
  color: #f1f6ff;
  border-width: 0;
  border-radius: 9px;
  padding: 11px 16px;
  outline-color: #9ac6ef;
}
nav button {
  flex: 1;
  padding: 11px 4px;
  font-size: 13px;
  font-weight: bold;
}
.studio {
  font-weight: bold;
  background: #373133;
  color: #ffba89;
}
.check {
  font-weight: bold;
  color: #90e3c4;
  background: #193530;
}
button:hover {
  background: #314059;
}
.active {
  background: #90e3c4;
  color: #111d27;
}
.active:hover {
  background: #b7f4df;
}
section {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
}
.entry {
  height: 74px;
  flex-direction: row;
  align-items: center;
  gap: 14px;
  text-align: left;
}
.info {
  gap: 4px;
}
.info p {
  font-size: 14px;
}
.index {
  width: 36px;
  height: 38px;
  border-radius: 7px;
  color: #101520;
  padding: 8px 0;
  text-align: center;
  font-size: 18px;
  font-weight: bold;
}
footer {
  justify-content: space-between;
}
footer p {
  font-size: 14px;
}
</style>
