<script setup>
const network = useNetwork()
const photos = ref([])
const title = ref('On the horizon')
const selected = ref('')
const error = ref('')
const busy = ref(false)
const loaded = ref(0)

async function browse() {
  if (busy.value) return
  const base = network.interface === 'preview' ? 'http://127.0.0.1:8181' : 'http://10.0.2.2:8181'
  busy.value = true
  error.value = ''
  try {
    const response = await fetch(base + '/photos')
    if (!response.ok) throw new Error('Photo server returned HTTP ' + response.status)
    const data = await response.json()
    photos.value = data.photos
    if (photos.value.length !== 3) throw new Error('Expected three photos')
    selected.value = photos.value[0].url
    title.value = photos.value[0].title
  } catch (e) {
    error.value = e.message
  } finally {
    busy.value = false
  }
}

function choose(item, url) {
  title.value = item
  selected.value = url
}
</script>

<template>
  <main>
    <article>
      <header>
        <strong>HORIZON  /  PHOTO JOURNAL</strong>
        <p>{{ network.status }}</p>
      </header>
      <section v-if="!selected">
        <svg width="104" height="74" viewBox="0 0 104 74">
          <circle cx="71" cy="21" r="13" fill="#ffb28e" />
          <path d="M2 57 L31 19 L60 57 Z" fill="#8ad9ce" />
          <path d="M43 57 L68 34 L102 57 Z" fill="#467483" />
          <path d="M2 66 H102" stroke="#90d5d0" stroke-width="2" />
        </svg>
        <h1>On the horizon</h1>
        <p>Run vuefi network --demo on your computer.</p>
        <button id="load" :disabled="busy" @click="browse">{{ busy ? 'Loading…' : 'Open collection' }}</button>
      </section>
      <div v-else class="collection">
        <img :src="selected" width="544" height="302" @error="error=$event.error" />
        <h1>{{ title }}</h1>
        <nav>
          <button v-for="(photo, i) in photos" :key="photo.url" :id="'photo'+i"
            :class="{active: selected === photo.url}" @click="choose(photo.title, photo.url)">
            <img :src="photo.url" width="62" height="34" @load="loaded++" @error="error=$event.error" />
            <span>{{ photo.title }}</span>
          </button>
        </nav>
      </div>
      <p v-if="error" class="error">{{ error }}</p>
      <p v-else-if="selected">{{ loaded }} of 3 previews received · Select an image</p>
    </article>
  </main>
</template>

<style>
main { background: #101e23; color: #ffffff; align-items: center; justify-content: center; }
article { width: 544px; gap: 14px; }
header, nav, nav button { flex-direction: row; align-items: center; }
header { justify-content: space-between; }
strong { color: #94ded2; font-size: 13px; }
p { color: #afd0d0; font-size: 14px; margin: 0; }
section { align-items: center; padding: 46px; gap: 18px; border-radius: 12px; background: #1b323a; }
h1 { margin: 0; font-size: 28px; }
button { padding: 12px 20px; border: 0; border-radius: 6px; background: #94ded2; color: #142527; }
button:hover { background: #c3ede3; }
.collection { gap: 12px; }
nav { gap: 8px; }
nav button { flex: 1; background: #203841; padding: 6px; color: #f0f8f6; font-size: 14px; gap: 9px; }
nav button:hover { background: #355360; }
nav button.active { color: #142527; background: #94ded2; }
img { object-fit: cover; border-radius: 6px; }
.error { color: #ffb28e; }
</style>
