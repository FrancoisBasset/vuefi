<script setup>
const draft = reactive({ name: 'Ada', city: '', memo: '' })
</script>
<template>
  <section>
    <div>
      <label for="name">Name</label>
      <input id="name" type="text" v-model="draft.name" maxlength="24"/>
      <label for="city">Search with suggestions</label>
      <input type="search" id="city" list="cities" placeholder="Find a city" v-model="draft.city"/>
      <datalist id="cities"><option>London</option><option>Paris</option><option>Tokyo</option></datalist>
      <label for="email">Email</label>
      <input type="email" placeholder="mail@example.net" id="email"/>
      <label for="url">Website</label>
      <input type="url" placeholder="https://" id="url"/>
    </div>
    <div>
      <label for="pass">Password</label>
      <input type="password" id="pass" placeholder="Enter a sample"/>
      <label for="tel">Phone</label>
      <input type="tel" placeholder="+33" id="tel"/>
      <label for="age">Number</label>
      <input type="number" id="age" value="12" min="1" max="25"/>
      <label for="note">Note · {{ draft.memo.length }} / 80</label>
      <textarea id="note" v-model="draft.memo" maxlength="80" rows="2" placeholder="Write something"/>
    </div>
  </section>
</template>
<style>
section { display: grid; grid-template-columns: 1fr 1fr; gap: 22px; }
div { gap: 9px; }
label { font-weight: bold; font-size: 14px; margin-top: 3px; }
input, textarea { width: 100%; border-color: #9ab5ad; border-radius: 6px; padding: 8px; outline-color: #247658; }
input:invalid { border-color: #ce4848; }
</style>
