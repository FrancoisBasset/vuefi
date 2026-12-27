<script setup>
const link = useNetwork()
const preview = computed(() => link.interface === 'preview')
const target = ref('https://example.com/')
const busy = ref(false)
const message = ref('')
const ok = ref(false)

onMounted(() => {
  if (preview.value) target.value = 'http://127.0.0.1:8181/status'
})
onOffline(() => {
  message.value = ''
  ok.value = false
})

function start() {
  if (link.connecting || link.connected) return
  link.connect()
}

async function check() {
  if (!link.connected || busy.value) return
  ok.value = false
  busy.value = true
  message.value = 'Waiting for a response…'
  try {
    const response = await fetch(target.value, { timeout: 15000, redirect: 'error' })
    ok.value = response.ok
    message.value = 'HTTP ' + response.status + '  ' + response.statusText
  } catch (e) {
    message.value = link.connected ? e.message : ''
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <main @keydown.c="start" @keydown.t="check" @keydown.d="link.disconnect()">
    <article>
      <header>
        <svg width="48" height="48" viewBox="0 0 48 48">
          <circle cx="24" cy="24" r="23" fill="#d2eae5" />
          <path d="M24 37 V11 M24 28 L15 22 V18 M24 24 L32 19 V16" stroke="#146658" stroke-width="2.5" fill="none" />
          <path d="M20 14 L24 8 L28 14 Z M29 13 H35 V19 H29 Z" fill="#146658" />
          <circle cx="15" cy="18" r="3" fill="#146658" />
          <circle cx="24" cy="35" r="4" fill="#146658" />
        </svg>
        <h1>USB Ethernet</h1>
        <div class="space"/>
        <strong class="status">{{ preview ? 'Preview' : link.status }}</strong>
      </header>
      <p v-if="preview">Preview only · start vuefi network --demo for a local test.</p>
      <p v-else>Plug in a USB RNDIS adapter or enable tethering on your phone.</p>
      <section>
        <div class="row"><p>Address</p><strong id="address">{{ link.ip ? link.ip : '—' }}</strong></div>
        <div class="row"><p>DNS</p><strong>{{ link.dns ? link.dns : '—' }}</strong></div>
        <div class="row"><p>Test URL</p><strong>{{ target }}</strong></div>
        <div class="row"><p>Received</p><strong>{{ link.receivedBytes }} bytes</strong></div>
      </section>
      <p class="error" v-if="link.error">{{ link.error }}</p>
      <p v-else-if="link.connecting">Waiting for the USB adapter and an IP address…</p>
      <p id="result" v-else-if="link.connected && message !== ''" :class="{ success: ok }">{{ message }}</p>
      <p v-else-if="link.connected">Address ready. Press T to contact the test URL.</p>
      <p v-else>Press C to request a local address.</p>
      <footer>
        <button id="connect" :disabled="link.connecting || link.connected" @click="start">C   Connect</button>
        <button id="test" :disabled="busy || !link.connected" @click="check">{{ preview ? 'T   Local test' : 'T   Test HTTPS' }}</button>
        <button id="stop" class="secondary" @click="link.disconnect()">D   Disconnect</button>
      </footer>
    </article>
  </main>
</template>

<style>
main { background: #eef3f6; color: #152e3b; align-items: center; justify-content: center; }
article { width: 560px; gap: 18px; }
header, footer, .row { flex-direction: row; align-items: center; gap: 12px; }
.space { flex: 1; }
.status { color: #146658; }
h1 { margin: 0; font-size: 30px; }
section { padding: 18px 22px; background: white; border-radius: 12px; gap: 12px; }
.row { justify-content: space-between; }
p { color: #43606b; margin: 0; }
.error { color: #a83127; }
.success { color: #127653; font-weight: bold; }
button { border: 0; border-radius: 8px; padding: 12px 16px; background: #146658; color: white; }
.secondary { background: #d3e1e6; color: #152e3b; }
button:disabled { background: #dde6e9; color: #536871; }
</style>
