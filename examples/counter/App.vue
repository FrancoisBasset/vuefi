<script setup>
const count = ref(0)
const level = computed(() => count % 10)

function lower() {
  if (count.value > 0) count.value--
}
</script>

<template>
  <main @keydown.right="count++" @keydown.left="lower">
    <section>
      <header>
        <p class="badge">VUEFI   /   01</p>
        <p class="muted">COUNTER</p>
      </header>
      <h1>{{ count }}</h1>
      <div class="meter">
        <div v-for="i in 10" :key="i" :class="i <= level ? 'on' : 'off'" />
      </div>
      <p v-if="count === 0" class="caption">Start your first count.</p>
      <p v-else-if="level === 0" class="caption">Another ten in the bank!</p>
      <p v-else class="caption">{{ 10 - level }} to the next ten</p>
      <div class="actions">
        <button @click="count++">+ Add one</button>
        <button class="secondary" @click="lower">− Subtract</button>
        <button class="secondary" @click="count = 0">Reset</button>
      </div>
    </section>
    <p class="hint">←  Decrease     /     Increase  →</p>
  </main>
</template>

<style>
main {
  background: #0c101a;
  color: #f1f6ff;
  font-size: 18px;
  align-items: center;
  justify-content: center;
  padding: 24px;
  gap: 24px;
}
section {
  width: 100%;
  max-width: 520px;
  background: #191f30;
  border-color: #30384c;
  border-width: 1px;
  border-radius: 28px;
  padding: 36px;
  gap: 24px;
}
header, .meter, .actions { flex-direction: row; gap: 12px; }
header { justify-content: space-between; align-items: center; }
.badge, .muted { font-size: 13px; font-weight: bold; letter-spacing: 2px; }
.badge { color: #68edba; }
.muted, .hint { color: #9daac5; }
h1 { font-size: 84px; font-weight: bold; text-align: center; }
.meter { gap: 6px; }
.on, .off { flex: 1; height: 10px; border-radius: 5px; }
.on { background: #68edba; }
.off { background: #323c55; }
.caption { color: #c6d1ed; text-align: center; }
button {
  flex: 1;
  padding: 14px 6px;
  font-size: 16px;
  font-weight: bold;
  background: #5be5b0;
  color: #092922;
  border-width: 0;
  outline-color: #8dbdff;
  border-radius: 10px;
}
.secondary { background: #303954; color: white; }
.hint { font-size: 14px; }
</style>
