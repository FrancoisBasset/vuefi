<script setup>
const network = useNetwork()
const url = ref('http://10.0.2.2:8181/status')
const status = ref('Ready')
const reply = ref('Start vuefi network --demo on your computer, then send a request.')
const error = ref('')
const bytes = ref(0)
const busy = ref(false)

onMounted(() => {
  if (network.interface === 'preview') url.value = 'http://127.0.0.1:8181/status'
})

async function request() {
  if (busy.value) return
  busy.value = true
  status.value = 'Waiting'
  error.value = ''
  reply.value = ''
  bytes.value = 0
  try {
    const response = await fetch(url.value, {
      headers: { Accept: 'application/json' },
      onProgress: event => bytes.value = event.loaded
    })
    status.value = response.status + ' ' + response.statusText
    if (!response.ok) throw new Error('The server returned ' + status.value)
    const data = await response.json()
    reply.value = data.message
    if (!reply.value) reply.value = 'This JSON document has no message field.'
  } catch (e) {
    error.value = e.message
    if (status.value === 'Waiting') status.value = 'Request failed'
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <main>
    <article>
      <header>
        <p class="brand">VUEFI  /  HTTP</p>
        <p>{{ network.interface }} · {{ network.status }}</p>
      </header>
      <h1>Send a request</h1>
      <p>Enter the URL of a JSON document with a message field.</p>
      <div class="row">
        <label for="url">GET</label>
        <input id="url" v-model="url" @keydown.enter="request" />
        <button id="send" :disabled="busy" @click="request">{{ busy ? 'Wait' : 'Send' }}</button>
      </div>
      <section>
        <header>
          <strong id="status">{{ status }}</strong>
          <p>{{ bytes }} bytes</p>
        </header>
        <p v-if="error" class="error">{{ error }}</p>
        <p v-else id="message">{{ reply }}</p>
      </section>
      <p class="hint">Use a trusted server. Plain HTTP is visible on the network.</p>
    </article>
  </main>
</template>

<style>
main { background: #101927; color: #ffffff; align-items: center; justify-content: center; }
article { width: 608px; gap: 12px; }
header, .row { flex-direction: row; align-items: center; gap: 12px; }
header { justify-content: space-between; }
.brand, label { color: #66efbc; font-weight: bold; }
h1 { margin: 12px 0 0; font-size: 34px; }
p { margin: 0; font-size: 15px; color: #bccce1; }
.row { margin: 14px 0 6px; }
input { flex: 1; background: #0c1421; color: #e3ecf7; border: 1px solid #526882; border-radius: 6px; padding: 11px; }
button { padding: 12px 22px; background: #66efbc; color: #0d2330; border-radius: 6px; border: 0; }
section { padding: 20px; gap: 14px; background: #1c2a3e; border-radius: 10px; min-height: 116px; }
.error { color: #ffaba2; }
.hint { color: #95a9c5; font-size: 13px; }
</style>
