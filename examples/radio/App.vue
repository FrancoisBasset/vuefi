<script setup>
const radio = useRadio()
const network = useNetwork()
const url = ref('http://10.0.2.2:8181/radio')
const level = ref(35)
watch(level, () => radio.setVolume(level.value), { immediate: true })
onMounted(() => {
  if (network.interface === 'preview') url.value = 'http://127.0.0.1:8181/radio'
})
function toggle() {
  if (radio.playing || radio.buffering) radio.stop()
  else radio.play(url.value)
}
</script>

<template>
  <main>
    <article>
      <header>
        <strong>WIDEBAND / RADIO</strong>
        <div class="state">
          <div v-if="radio.playing" class="light live" />
          <div v-else class="light" />
          <p>{{ radio.status }}</p>
        </div>
      </header>
      <section>
        <h1>{{ radio.name ? radio.name : 'Internet radio' }}</h1>
        <p v-if="radio.error" class="problem">{{ radio.error }}</p>
        <p v-else-if="radio.title">{{ radio.title }}</p>
        <p v-else-if="radio.frequency">
          {{ radio.frequency }} Hz · {{ radio.bitrate }} kbps · {{ radio.seconds }} s
        </p>
        <p v-else>Use vuefi network --demo for local rain, or enter an MP3 stream.</p>
        <div class="meter">
          <div v-for="i in 28" :key="i" :class="{ on: i <= radio.peak * 2 }" />
        </div>
        <footer>
          <p>{{ radio.bufferedMs }} ms buffered</p>
          <p>{{ radio.receivedKiB }} KiB received</p>
        </footer>
      </section>
      <div class="line">
        <input aria-label="MP3 stream URL" v-model="url" />
        <button id="listen" @click="toggle">
          {{ radio.playing || radio.buffering ? 'Stop' : 'Listen' }}
        </button>
      </div>
      <footer>
        <p>{{ network.interface }} · {{ network.status }}</p>
        <div class="line">
          <label for="volume">Volume {{ level }}%</label>
          <input id="volume" type="range" min="0" max="100" v-model="level" />
        </div>
      </footer>
    </article>
  </main>
</template>

<style>
main {
  background: #171f23;
  color: #fffaf0;
  align-items: center;
  justify-content: center;
  accent-color: #ffba80;
}
article {
  width: 580px;
  gap: 20px;
}
header,
footer,
.line,
.state,
.meter {
  flex-direction: row;
  align-items: center;
  gap: 12px;
}
header,
footer,
.meter {
  justify-content: space-between;
}
strong {
  font-size: 15px;
  letter-spacing: 2px;
  color: #ffba80;
}
p,
label {
  color: #c2cacc;
  margin: 0;
  font-size: 15px;
}
.light {
  width: 10px;
  height: 10px;
  border-radius: 5px;
  background: #667780;
}
.live {
  background: #82ebbd;
}
section {
  padding: 24px;
  background: #243035;
  border-radius: 12px;
  gap: 13px;
}
h1 {
  margin: 0;
  font-size: 36px;
}
.meter {
  height: 58px;
  gap: 4px;
}
.meter div {
  flex: 1;
  background: #425359;
  height: 30px;
  border-radius: 2px;
}
.meter .on {
  background: #ffba80;
}
input {
  flex: 1;
  background: #243035;
  color: white;
  border: 1px solid #53676d;
  padding: 12px;
  border-radius: 6px;
}
#volume {
  width: 140px;
  flex: none;
}
button {
  width: 112px;
  padding: 13px;
  background: #ffba80;
  color: #1c2327;
  border-radius: 6px;
  border: 0;
}
button:hover {
  background: #ffcca1;
}
.problem {
  color: #ffa58c;
}
</style>
