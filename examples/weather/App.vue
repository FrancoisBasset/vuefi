<script setup>
const link = useNetwork()
const city = ref('Paris')
const temperature = ref('—')
const wind = ref('—')
const humidity = ref('—')
const measured = ref('')
const error = ref('')
const busy = ref(false)
const source = ref('Choose a city or load the local sample.')

async function forecast(place, query) {
  if (busy.value) return
  city.value = place
  busy.value = true
  error.value = ''
  measured.value = ''
  temperature.value = '—'
  wind.value = '—'
  humidity.value = '—'
  const sample = query === ''
  const local = link.interface === 'preview' ? 'http://127.0.0.1:8181' : 'http://10.0.2.2:8181'
  const endpoint = 'https://api.open-meteo.com/v1/forecast?' + query
  const fields = '&current=temperature_2m,wind_speed_10m,relative_humidity_2m'
  source.value = sample ? 'Local sample · vuefi network --demo' : 'Open-Meteo · CC BY 4.0'
  try {
    const response = await fetch(sample ? local + '/weather' : endpoint + fields)
    if (!response.ok) throw new Error('Weather service returned HTTP ' + response.status)
    const data = await response.json()
    const current = data.current
    if (current.time === '') throw new Error('Missing current observations')
    measured.value = current.time
    temperature.value = current.temperature_2m
    humidity.value = current.relative_humidity_2m
    wind.value = current.wind_speed_10m
  } catch (e) {
    error.value = e.message
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <main>
    <article>
      <header>
        <strong>VUEFI  /  WEATHER</strong>
        <p>{{ link.status }}</p>
      </header>
      <section>
        <h1>{{ city }}</h1>
        <h2>{{ temperature }} °C</h2>
        <p v-if="busy">Requesting observations…</p>
        <p v-else-if="error" class="error">{{ error }}</p>
        <p v-else-if="measured">{{ measured }} · UTC</p>
        <p v-else>Current conditions</p>
        <div class="readings">
          <p>Wind   {{ wind }} km/h</p>
          <p>Humidity   {{ humidity }} %</p>
        </div>
      </section>
      <footer>
        <button id="paris" :disabled="busy" @click="forecast('Paris','latitude=48.86&amp;longitude=2.35')">Paris</button>
        <button id="nice" :disabled="busy" @click="forecast('Nice','latitude=43.70&amp;longitude=7.27')">Nice</button>
        <button id="montreal" :disabled="busy" @click="forecast('Montréal','latitude=45.51&amp;longitude=-73.57')">Montréal</button>
        <button id="sample" :disabled="busy" @click="forecast('Sample','')">Local sample</button>
      </footer>
      <p class="source">{{ source }}</p>
    </article>
  </main>
</template>

<style>
main { background: #10233d; color: #ffffff; align-items: center; justify-content: center; }
article { width: 548px; gap: 20px; }
header, footer, .readings { flex-direction: row; align-items: center; gap: 10px; }
header, .readings { justify-content: space-between; }
strong { color: #92dbfa; font-size: 13px; }
p { color: #d3e6fb; font-size: 16px; margin: 0; }
section { padding: 28px; background: #1b3d63; border-radius: 16px; gap: 9px; }
h1 { margin: 0; font-size: 26px; }
h2 { margin: 0; font-size: 58px; color: #ffffff; }
.readings { margin-top: 16px; border-top: 1px solid #5882aa; padding-top: 16px; }
button { flex: 1; background: #244b74; color: #ffffff; padding: 12px 4px; border: 0; border-radius: 8px; }
button:hover { background: #31729c; }
.source { font-size: 14px; color: #aac3e0; }
.error { color: #ffcfb8; }
</style>
