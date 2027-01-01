<script setup>
const net = useNetwork()
const query = ref('')
const error = ref('')
const phase = ref('starting')
const picture = ref('')

async function retry() {
  await fetch('https://fixture.invalid/retry')
}

async function reject(url, reason) {
  try {
    await fetch(url, { timeout: 1800 })
  } catch (e) {
    if (!e.message.includes(reason)) throw e
    return
  }
  throw new Error('Untrusted request accepted')
}
async function load(id) {
  const response = await fetch('https://fixture.invalid/' + id)
  const data = await response.json()
  if (!net.connected || net.ip === '' || net.interface !== 'wifi') throw new Error('No Wi-Fi lease')
  if (!response.ok || data.id !== id) throw new Error('Unexpected JSON')
  if (id === '25') picture.value = data.image
}
onMounted(async () => {
  try {
    if (net.connected || net.ip !== '') throw new Error('Unexpected lease at startup')
    await reject('https://wrong.invalid/private', 'hostname mismatch')
    await reject('https://unknown.invalid/private', 'Untrusted HTTPS')
    await load('25')
  } catch (e) {
    if (!net.connected && !net.connecting && net.status === 'error' && net.error !== '' && e.message !== '') {
      phase.value = 'offline'
    } else {
      error.value = e.message
    }
  }
})
async function submit() {
  if (query.value === '150' && phase.value === 'ready') {
    phase.value = 'waiting'
    try {
      await fetch('https://fixture.invalid/hold', { method: 'POST', body: 'once' })
      error.value = 'Unexpected completion'
    } catch (e) {
      if (!e.message.includes('disconnected')) error.value = e.message
      phase.value = 'closed'
    }
  } else if (query.value === '42' && phase.value === 'closed') {
    try {
      await load(query.value)
      phase.value = 'resumed'
    } catch (e) {
      error.value = e.message
    }
  } else {
    error.value = 'Unexpected input'
  }
}
</script>
<template>
  <main @keydown.f1="retry" @keydown.f2="phase = 'f2'" @keydown.f4="phase = 'f4'" @keydown.f8="phase = 'f8'">
    <h1>VueFI · ACPI · HTTPS</h1>
    <p>{{ net.status }} · {{ net.interface }} · {{ net.ip }} · {{ phase }}</p>
    <form @submit.prevent="submit">
      <input autofocus v-model="query" />
      <button type="submit">Send</button>
    </form>
    <img
      v-if="picture"
      :src="picture"
      width="64"
      height="64"
      @error="error = $event.error"
      @load="phase = 'ready'"
    />
    <div v-if="error" class="bad">{{ error }}</div>
    <div v-else-if="net.connecting && query === '9'" class="typing" />
    <div v-else-if="net.connecting" class="mounted" />
    <div v-else-if="phase === 'closed' && net.connected" class="closed" />
    <div v-else-if="phase === 'resumed'" class="resumed" />
    <div v-else-if="phase === 'clicked'" class="clicked" />
    <div v-else-if="phase === 'offline'" class="offline" />
    <div v-else-if="phase === 'f2'" class="f2" />
    <div v-else-if="phase === 'f4'" class="f4" />
    <div v-else-if="phase === 'f8'" class="f8" />
    <div v-if="phase === 'ready' || phase === 'clicked'" class="spacer" />
    <button class="target" @click="phase = 'clicked'" />
  </main>
</template>
<style>
main {
  background: #101e29;
  color: white;
  padding: 40px;
}
div {
  width: 450px;
  height: 80px;
}
.bad {
  background: #b62062;
}
.mounted {
  background: #2a9974;
}
.typing {
  background: #208bca;
}
.closed {
  background: #21b7fd;
}
.resumed {
  background: #f9cc33;
}
.clicked {
  background: #bd63fa;
}
.offline {
  background: #84512c;
}
.f2 {
  background: #445522;
}
.f4 {
  background: #226677;
}
.f8 {
  background: #882255;
}
.spacer {
  height: 1200px;
}
.target {
  position: fixed;
  left: 56%;
  top: 50%;
  width: 20%;
  height: 20%;
  background: #254653;
}
</style>
