<script setup>
const network = useNetwork()
const title = computed(() => network.connected ? 'Connected' : network.connecting ? 'Connecting' : 'Offline')
</script>

<template>
  <main @keydown.r="network.reconnect()" @keydown.d="network.disconnect()">
    <article>
      <header>
        <div class="brand">VUEFI  /  NETWORK</div>
        <p>{{ network.interface }} · attempt {{ network.attempts }}</p>
      </header>
      <div class="status">
        <div v-if="network.connected" class="lamp green"/>
        <div v-else-if="network.connecting" class="lamp amber"/>
        <div v-else class="lamp red"/>
        <h1 id="state">{{ title }}</h1>
      </div>
      <p v-if="network.error" class="error" id="error">{{ network.error }}</p>
      <p v-else-if="network.interface === 'preview'">Preview uses your browser. Boot with --network nat to test DHCP.</p>
      <p v-else-if="network.connected">Local address assigned. Remote sites may still be unreachable.</p>
      <p v-else>Reconnect to request a local address and a DNS resolver.</p>
      <section>
        <div class="row"><label>IPv4</label><p id="ip">{{ network.ip ? network.ip : '—' }}</p></div>
        <div class="row"><label>Netmask</label><p>{{ network.netmask ? network.netmask : '—' }}</p></div>
        <div class="row"><label>Gateway</label><p>{{ network.gateway ? network.gateway : '—' }}</p></div>
        <div class="row"><label>IPv6</label><p>{{ network.ipv6 ? network.ipv6 : '—' }}</p></div>
        <div class="row"><label>DNS</label><p>{{ network.dns ? network.dns : '—' }}</p></div>
      </section>
      <footer>
        <button id="restart" @click="network.reconnect()">R   Reconnect</button>
        <button id="stop" class="secondary" @click="network.disconnect()">D   Disconnect</button>
      </footer>
    </article>
  </main>
</template>

<style>
main { background: #101e29; color: #e5f1f8; align-items: center; justify-content: center; }
article { width: 580px; gap: 12px; }
header, footer, .status, .row { flex-direction: row; align-items: center; gap: 14px; }
header { justify-content: space-between; margin-bottom: 12px; }
.brand { color: #6bdfbe; font-size: 13px; font-weight: bold; }
h1 { color: #ffffff; margin: 0; font-size: 36px; }
p { margin: 0; color: #afc4d4; font-size: 15px; }
.lamp { width: 16px; height: 16px; border-radius: 8px; }
.green { background: #3ce4a6; } .amber { background: #f3bb49; } .red { background: #ff887d; }
.error { color: #ffa795; }
section { padding: 20px; border-radius: 12px; gap: 13px; background: #1b3040; margin: 10px 0; }
label { width: 94px; color: #a4bbcb; font-size: 15px; }
.row p { color: #f0f7fc; font-size: 16px; }
button { padding: 12px 20px; background: #6bdfbe; color: #102434; border-radius: 8px; border: 0; }
.secondary { background: #233d50; color: #f0f7fc; }
</style>
