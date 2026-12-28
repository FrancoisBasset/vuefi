<script setup>
function start() {
  uefi.launchWifiStation('acer9560')
}
</script>

<template>
  <main @keydown.f2="start">
    <section>
      <header>
        <p class="brand">VueFI / Intel 9560</p>
        <p>{{ uefi.clock }}</p>
      </header>
      <h1>Station Wi-Fi</h1>
      <p>Acer Predator PH317-52 / BIOS Insyde V1.26</p>
      <p class="note">
        La station vérifie ce PC avant de proposer le passage en mode ACPI. Une fois confirmé, le PC
        s'éteindra en quittant la station.
      </p>
      <button id="station" @click="start">F2 Ouvrir la station</button>
      <button class="exit" @click="uefi.exit()">Quitter</button>
      <p v-if="uefi.status === 'Ready'" class="hint">Échap Quitter avant le passage en mode ACPI</p>
      <p v-else-if="uefi.status === 'Application finished'" class="hint">Retour au lanceur</p>
      <p v-else class="status">{{ uefi.status }}</p>
    </section>
  </main>
</template>

<style>
main {
  background: #0d1b20;
  color: #b6ccd1;
  font-size: 18px;
  padding: 22px;
  align-items: center;
  justify-content: center;
}
section {
  width: 100%;
  max-width: 640px;
  gap: 16px;
}
header {
  flex-direction: row;
  justify-content: space-between;
  font-size: 16px;
}
.brand {
  color: #66e0c3;
  font-weight: bold;
}
h1 {
  color: #ecf5f6;
  font-size: 40px;
}
.note {
  color: #ecf5f6;
  line-height: 26px;
}
button {
  background: #66e0c3;
  color: #0d1b20;
  font-weight: bold;
  border-width: 0;
  border-radius: 8px;
  outline-color: white;
  padding: 14px;
}
.exit {
  background: #152b33;
  color: #ecf5f6;
}
.hint {
  font-size: 16px;
}
.status {
  color: #ffbc84;
  font-size: 16px;
}
</style>
