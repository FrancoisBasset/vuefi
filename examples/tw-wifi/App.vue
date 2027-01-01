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
  <main class="bg-[#0d1928] text-white flex flex-col items-center justify-center p-6"
    @keydown.f4="wifi.scan()" @keydown.f5="wifi.reconnect()" @keydown.f6="checkInternet">
    <article class="w-full max-w-[800px] flex flex-col gap-4">
      <header class="flex items-center justify-between">
        <div class="flex gap-4 items-center">
          <svg width="46" height="46" viewBox="0 0 46 46">
            <rect width="46" height="46" rx="14" fill="#18384c"/>
            <path d="M8 19 Q23 5 38 19 M13 24 Q23 14 33 24 M18 29 Q23 24 28 29" fill="none" stroke="#83e9e2" stroke-width="3" stroke-linecap="round"/>
            <circle cx="23" cy="33" r="2" fill="#83e9e2"/>
          </svg>
          <div class="flex flex-col gap-1">
            <p class="text-xs tracking-widest font-semibold text-cyan-300">{{ wifi.wifiDriver === 'intel9560' ? 'INTEL 9560' : 'NETWORK' }}</p>
            <h1 class="text-2xl">Wi-Fi</h1>
          </div>
        </div>
        <p class="px-4 py-2 rounded-full text-sm" :class="wifi.connected ? 'bg-emerald-950 text-emerald-300' : 'bg-slate-800 text-slate-200'">{{ wifi.status }}</p>
      </header>
      <div class="h-10 justify-center text-sm">
        <p v-if="wifi.wifiError" class="text-amber-300">{{ wifi.wifiError }}</p>
        <p v-else-if="wifi.connected">{{ wifi.ssid }}  /  {{ wifi.security }}  /  {{ wifi.signal }}%  /  {{ wifi.ip }}</p>
        <p v-else-if="wifi.scanning">Scanning nearby networks…</p>
        <p v-else-if="wifi.error" class="text-amber-300">{{ wifi.error }}</p>
        <p v-else>{{ wifi.networks.length }} networks in range</p>
      </div>
      <section class="bg-[#17283c] rounded-2xl px-4 py-4 overflow-y-auto flex flex-col gap-2"
        :class="wifi.connected ? 'h-40' : 'h-56'">
        <div v-if="!wifi.wifiAvailable" class="flex flex-col gap-2 p-4">
          <h2 class="text-lg">No wireless adapter available</h2>
          <p class="text-sm text-slate-300">Boot on a PC with Wi-Fi 2 or a supported Intel driver to scan for networks.</p>
        </div>
        <p v-else-if="!wifi.networks.length && !wifi.scanning" class="p-4">No networks found. Check the radio and scan again.</p>
        <button v-for="(ap, i) in wifi.networks" :key="i" :disabled="!ap.supported"
          class="text-left px-4 py-3 rounded-lg border-0 hover:ring-2 hover:ring-cyan-300 disabled:opacity-50"
          :class="choice === i ? 'bg-cyan-200 text-slate-950' : 'bg-[#203750] text-slate-100'"
          @click="selectNetwork(i)">{{ ap.ssid }}    /    {{ ap.security }}    /    {{ ap.signal }}%</button>
      </section>
      <div class="flex items-center gap-4" v-if="wifi.connected">
        <button class="action" :disabled="testing" @click="checkInternet">F6   Test HTTPS</button>
        <p class="text-sm">{{ result ? result : 'Send a request to example.com' }}</p>
      </div>
      <div class="flex flex-col gap-2">
        <label for="key" class="text-sm text-slate-300">Password · leave empty for an open network</label>
        <input id="key" v-model="password" maxlength="63" type="password" class="w-full py-3 px-4 rounded-lg border border-slate-600 bg-[#0f2030] text-white outline-none focus:ring-2 focus:ring-cyan-300"/>
      </div>
      <footer class="flex gap-3">
        <button id="join" :disabled="choice < 0" class="px-6 py-3 border-0 rounded-xl bg-cyan-200 text-slate-950 text-sm font-bold hover:bg-cyan-100 disabled:opacity-50 disabled:cursor-not-allowed" @click="wifi.connect(choice, password)">Join</button>
        <button id="scan" class="action" :disabled="wifi.scanning" @click="wifi.scan()">F4   Scan</button>
        <button id="profile" class="action" @click="wifi.reconnect()">F5   Use profile</button>
        <div class="flex-1"/>
        <button class="action" @click="wifi.disconnect()">Disconnect</button>
      </footer>
    </article>
  </main>
</template>

<style>
.action { @apply bg-[#203750] px-5 py-3 text-white font-semibold text-sm rounded-xl border-0 hover:bg-[#2f4a65] outline-cyan-300; }
</style>
