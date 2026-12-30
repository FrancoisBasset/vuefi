<script setup>
const wifi = useNetwork()
const choice = ref(-1)
const password = ref('')
const result = ref('')
const testing = ref(false)
onOffline(() => {
  result.value = ''
})

async function checkInternet() {
  if (!wifi.connected || testing.value) return
  testing.value = true
  result.value = 'Checking example.com…'
  try {
    const response = await fetch('https://example.com/', { timeout: 15000, redirect: 'error' })
    result.value = 'HTTPS · HTTP ' + response.status + '  ' + response.statusText
  } catch (e) {
    result.value = wifi.connected ? e.message : ''
  } finally {
    testing.value = false
  }
}
onMounted(() => wifi.scan())
onWifiScan(() => {
  choice.value = -1
  password.value = ''
})
function selectNetwork(i) {
  choice.value = i
  password.value = ''
}
</script>

<template>
  <main @keydown.f4="wifi.scan()" @keydown.f5="wifi.reconnect()" @keydown.f6="checkInternet">
    <article>
      <header><h1>{{ wifi.wifiDriver === 'intel9560' ? 'Wi-Fi · Intel 9560' : 'Wi-Fi' }}</h1><p class="label">{{ wifi.status }}</p></header>
      <p v-if="wifi.wifiError" class="warn" id="diagnostic">{{ wifi.wifiError }}</p>
      <p v-else-if="wifi.connected" id="link">{{ wifi.ssid }} · {{ wifi.security }} · {{ wifi.signal }}% · {{ wifi.ip }}</p>
      <p v-else-if="wifi.scanning">Scanning nearby networks…</p>
      <p v-else-if="wifi.error" class="warn">{{ wifi.error }}</p>
      <p v-else>{{ wifi.networks.length }} networks · choose one below or use your Wi-Fi profile.</p>

      <section :class="{ compact: wifi.connected }">
        <p v-if="!wifi.wifiAvailable">No compatible Wi-Fi driver. Check the controller and boot files.</p>
        <p v-else-if="!wifi.networks.length && wifi.wifiError !== ''">Check the message above, then press F4 to retry the scan.</p>
        <p v-else-if="!wifi.networks.length && !wifi.scanning">No networks found. Check your radio and scan again.</p>
        <button v-for="(ap, i) in wifi.networks" :key="i" :disabled="!ap.supported"
          :class="{ active: choice === i }" @click="selectNetwork(i)">
          {{ ap.ssid }} · {{ ap.security }} · {{ ap.signal }}%
        </button>
      </section>

      <footer v-if="wifi.connected">
        <button id="internet" :disabled="testing" @click="checkInternet">F6   Test HTTPS</button>
        <p id="result">{{ result ? result : 'Send a request to example.com' }}</p>
      </footer>

      <label for="key">Passphrase · leave empty for an open network</label>
      <input id="key" type="password" maxlength="63" v-model="password" />
      <footer>
        <button id="join" :disabled="choice < 0" @click="wifi.connect(choice, password)">Join</button>
        <button id="scan" :disabled="wifi.scanning" @click="wifi.scan()">F4   Scan</button>
        <button id="saved" @click="wifi.reconnect()">F5   Wi-Fi profile</button>
        <button class="stop" @click="wifi.disconnect()">Disconnect</button>
      </footer>
    </article>
  </main>
</template>

<style>
main { background: #101f26; color: #e6f4f4; align-items: center; justify-content: center; }
article { width: 568px; gap: 12px; }
header, footer { flex-direction: row; align-items: center; gap: 10px; }
header { justify-content: space-between; }
h1 { margin: 0; color: white; font-size: 34px; }
.label { color: #77dfcb; }
p, label { margin: 0; font-size: 15px; color: #afc8ca; }
.warn { color: #ffba89; }
section { padding: 14px; background: #1b323a; height: 190px; overflow: auto; gap: 6px; border-radius: 12px; }
.compact { height: 128px; }
input { background: #e0f0f3; color: #16242c; border-radius: 6px; padding: 10px; }
button { border: 0; border-radius: 7px; color: #15252f; padding: 11px 16px; background: #7de8c8; }
section button, .stop { background: #25414e; color: #edf8fa; }
.active { background: #7de8c8; color: #15252f; }
button:disabled { background: #25373e; color: #83989f; }
</style>
