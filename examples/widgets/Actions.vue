<script setup>
const person = ref('')
const result = ref('Enter a name and submit the form.')
</script>
<template>
  <form @submit.prevent="result = 'Welcome, ' + person + '!'" @reset="result = 'Form reset'">
    <fieldset>
      <legend>Form with validation</legend>
      <input type="hidden" name="screen" value="actions" />
      <label for="person">Your name</label>
      <input id="person" v-model.trim="person" required maxlength="20" placeholder="Required"
        @invalid="result = 'A name is required'" />
      <div>
        <input type="submit" class="primary" value="Save"/>
        <input type="reset" value="Reset"/>
        <input type="button" value="Fill example" @click="person = 'Ada'" />
        <button type="button" disabled>Disabled</button>
      </div>
    </fieldset>
    <div>
      <input type="image" src="./dawn.png" alt="Submit" width="100" height="56"/>
      <p>Click the image to submit.</p>
    </div>
    <output for="person">{{ result }}</output>
  </form>
</template>
<style>
form { gap: 20px; }
div { flex-direction: row; align-items: center; gap: 10px; }
fieldset { gap: 12px; border-color: #9ab5ad; padding: 18px; border-radius: 8px; }
input, button { border-radius: 5px; padding: 8px 12px; }
legend { font-weight: bold; }
input[type=image] { padding: 0; border-width: 0; }
input:invalid { border-color: #b73a21; }
.primary { background: #115b4e; color: white; border-width: 0; }
output { background: #e6f4ec; border-radius: 7px; padding: 14px; }
</style>
