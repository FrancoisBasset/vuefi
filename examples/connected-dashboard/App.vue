<script setup>
const link = useNetwork()
const url = ref('http://10.0.2.2:8181/status')
const busy = ref(false)
const note = ref('Start vuefi network --demo or enter a URL for a small response.')
const success = ref(false)

onMounted(() => {
  if (link.interface === 'preview') url.value = 'http://127.0.0.1:8181/status'
})

async function check() {
  if (busy.value) return
  success.value = false
  busy.value = true
  note.value = 'Sending request…'
  try {
    const response = await fetch(url.value, { timeout: 12000 })
    note.value = 'HTTP ' + response.status + '  ' + response.statusText
    success.value = response.ok
  } catch (e) {
    note.value = e.message
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <main>
    <article>
      <header>
        <div>
          <p class="label">VUEFI   /   NETWORK</p>
          <h1>Link monitor</h1>
        </div>
        <button id="restart" class="reset" :disabled="busy" @click="link.reconnect()">Reconnect</button>
      </header>
      <section>
        <div class="summary">
          <div class="row">
            <div v-if="link.connected" class="lamp green"/>
            <div v-else class="lamp"/>
            <strong>{{ link.status }}</strong>
          </div>
          <p>{{ link.interface }} · {{ link.uptime }} s</p>
        </div>
        <div class="detail">
          <p>IPv4</p>
          <strong>{{ link.ip ? link.ip : '—' }}</strong>
        </div>
        <div class="detail">
          <p>Volumes</p>
          <strong>{{ uefi.volumes.length }}</strong>
        </div>
        <div class="detail">
          <p>Audio</p>
          <strong>{{ uefi.audio.available ? 'Ready' : 'Unavailable' }}</strong>
        </div>
      </section>
      <div class="cards">
        <aside>
          <p>Requests</p>
          <h2 id="requests">{{ link.requests }}</h2>
          <p>{{ link.pendingRequests }} in progress</p>
        </aside>
        <aside>
          <p>Received</p>
          <h2 id="received">{{ link.receivedKiB }} KiB</h2>
          <p>{{ link.receivedBytes }} bytes</p>
        </aside>
        <aside>
          <p>Last request</p>
          <h2 id="time">{{ link.lastDurationMs }} ms</h2>
          <p>{{ link.failedRequests }} failed</p>
        </aside>
      </div>
      <div class="form">
        <div class="row">
          <label for="url">GET</label>
          <input id="url" v-model="url" @keydown.enter="check"/>
          <button id="send" :disabled="busy" @click="check">{{ busy ? 'Wait' : 'Check' }}</button>
        </div>
        <p v-if="link.error" class="error">{{ link.error }}</p>
        <div v-else class="row">
          <div v-if="success" class="lamp done"/>
          <p id="result">{{ note }}</p>
        </div>
      </div>
    </article>
  </main>
</template>

<style>
main { background: #f3f4ed; color: #172e2e; align-items: center; justify-content: center; }
article { width: 650px; gap: 16px; }
header, section, .row, .cards { flex-direction: row; align-items: center; }
header { justify-content: space-between; margin-bottom: 4px; }
.label, label { color: #236357; font-size: 13px; font-weight: bold; }
h1 { margin: 3px 0 0; font-size: 38px; }
h2 { margin: 5px 0; font-size: 26px; }
p { margin: 0; color: #526565; font-size: 14px; }
.row, .cards { gap: 11px; }
section { justify-content: space-between; padding: 21px; background: #173d3a; color: #ffffff; border-radius: 10px; }
section p { color: #bdd9cd; }
.summary, .detail { gap: 5px; }
.lamp { width: 10px; height: 10px; border-radius: 5px; background: #ffba7d; }
.green { background: #a1e99e; }
.done { background: #198669; }
aside { flex: 1; background: #ffffff; padding: 19px; border-radius: 10px; }
.form { gap: 12px; margin-top: 6px; }
input { flex: 1; padding: 11px; border-radius: 6px; background: #ffffff; color: #173d3a; border: 1px solid #879e95; }
button { padding: 12px 22px; background: #173d3a; color: #ffffff; border-radius: 6px; border: 0; }
.reset { padding: 10px 16px; background: #dce8dd; color: #173d3a; }
.error { color: #9c3e11; }
</style>
