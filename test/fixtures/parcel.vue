<script setup>
const parcel = ref(null)
const code = ref(null)
const message = ref('Ready')
const submitted = ref(0)
const notices = ref(0)
function explain(event) {
  notices.value++
  message.value = event.target.validationMessage
}
function reserve() {
  code.value.setCustomValidity('Reserved code.')
  parcel.value.reportValidity()
}
function submit() {
  submitted.value++
  message.value = 'Sent'
}
</script>

<template>
  <main>
    <h2>Dispatch</h2>
    <form ref="parcel" @submit.prevent="submit">
      <label for="code">Parcel number</label>
      <input id="code" ref="code" required pattern="(?:ab|cd)\d{2}"
        title="Try ab17 or cd42" @invalid="explain"
        @input="code.setCustomValidity('')" />
      <section>
        <button type="submit">Ship</button>
        <button type="button" @click="reserve">Reserve</button>
        <button type="reset">Reset</button>
        <button formnovalidate>Draft</button>
      </section>
      <output>{{ message }} / {{ notices }} / {{ submitted }}</output>
      <p>{{ code.validity.valueMissing ? 'Missing' : code.validity.patternMismatch ? 'Format' :
        code.validity.customError ? 'Reserved' : 'OK' }}</p>
      <p>{{ parcel.checkValidity() ? 'Ready to ship' : 'Waiting' }}</p>
    </form>
  </main>
</template>

<style>
main { padding: 28px }
form { gap: 12px }
input { width: 250px }
section { display: flex; gap: 10px; margin-top: 48px }
input:invalid { border: 1px solid #99432a }
</style>
