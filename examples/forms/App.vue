<script setup>
const pilot = ref('')
const ship = ref('swift')
const power = ref(65)
const night = ref(false)
const paint = ref('#2465b5')
const notes = ref('')
const review = ref(null)
const status = ref('Ready to configure')

function submit() {
  status.value = 'Plan saved for ' + pilot.value
  review.value.showModal()
}
</script>

<template>
  <main>
    <form @submit.prevent="submit" @reset="status = 'Defaults restored'">
      <header>
        <p class="kicker">AIRFIELD  /  04</p>
        <p class="small">{{ status }}</p>
      </header>
      <h1>Flight plan</h1>
      <fieldset>
        <legend>Crew and airframe</legend>
        <div class="row">
          <label for="pilot">Pilot</label>
          <input id="pilot" v-model="pilot" required maxlength="32" placeholder="Your name"
            @invalid="status = 'Enter a pilot name'" />
          <label for="ship">Aircraft</label>
          <select id="ship" v-model="ship">
            <optgroup label="Propeller">
              <option value="swift">Swift</option>
              <option value="gull">Gull</option>
            </optgroup>
            <option value="kite">Kite</option>
          </select>
        </div>
        <div class="row">
          <label for="power">Power</label>
          <input id="power" type="range" min="0" max="100" step="5" v-model="power" />
          <output for="power">{{ power }}%</output>
          <label for="color">Livery</label>
          <input id="color" type="color" v-model="paint" />
          <input id="night" type="checkbox" v-model="night" />
          <label for="night">Night</label>
        </div>
      </fieldset>
      <details>
        <summary>Flight notes</summary>
        <textarea v-model="notes" rows="2" placeholder="Notes for the crew" />
      </details>
      <nav>
        <button type="submit" class="primary">Review plan</button>
        <button type="reset">Reset</button>
      </nav>
    </form>
    <dialog ref="review">
      <h2>Ready, {{ pilot }}?</h2>
      <p>{{ ship }} / {{ paint }} / {{ night ? 'Night' : 'Day' }}</p>
      <progress :value="power" max="100" />
      <p v-if="notes.length">{{ notes }}</p>
      <button @click="review.value.close()">Return to plan</button>
    </dialog>
  </main>
</template>

<style>
main {
  background: #e9eff3;
  color: #172f49;
  align-items: center;
  justify-content: center;
  padding: 18px;
}
form { background: white; width: 700px; gap: 18px; padding: 28px; border-radius: 12px; }
header, .row, nav { flex-direction: row; align-items: center; gap: 12px; }
header { justify-content: space-between; }
.kicker { font-size: 13px; font-weight: bold; color: #2465b5; letter-spacing: 2px; }
.small { font-size: 14px; color: #496581; }
fieldset { padding: 16px; border-color: #bac9d6; border-radius: 6px; gap: 14px; }
legend { font-weight: bold; }
label, output { font-size: 15px; }
input, select, textarea { border-color: #879aad; outline-color: #2465b5; }
textarea { width: 100%; }
details { gap: 10px; }
button { padding: 10px 18px; border-radius: 5px; background: white; border-color: #879aad; }
.primary { background: #175eb0; color: white; border-color: #175eb0; font-weight: bold; }
dialog { background: white; padding: 28px; border-radius: 12px; border-width: 0; gap: 16px; }
progress { width: 100%; }
</style>
