<script setup>
import Landscape from '../../Landscape.vue'
definePageMeta({ title: 'Trail details' })

const route = useRoute()
const router = useRouter()
const id = computed(() => route.params.id)
const ridge = computed(() => id.value === 'ridge')
const lake = computed(() => id.value === 'lake')
const profile = computed(() => route.query.view === 'profile')

function nextTrail() {
  const next = ridge.value ? 'lake' : lake.value ? 'pines' : 'ridge'
  router.push({ name: 'trails-id', params: { id: next }, query: { view: 'notes' } })
}
</script>

<template>
  <section class="gap-5">
    <div class="gap-1">
      <p class="text-[#985124] text-xs font-bold tracking-widest">TRAIL   /   {{ ridge ? '01' : lake ? '02' : '03' }}</p>
      <h1 class="text-4xl tracking-tight">{{ ridge ? 'Copper Ridge' : lake ? 'Mirror Lake' : 'Tall Pines' }}</h1>
    </div>
    <article class="flex items-center gap-6 bg-white rounded-2xl p-4">
      <Landscape :kind="id" />
      <div class="gap-4 flex-1">
        <div class="flex items-center gap-2">
          <button id="notes" class="tab" :class="{ selected: !profile }" @click="router.replace({ query: { view: 'notes' } })">Field notes</button>
          <button id="profile" class="tab" :class="{ selected: profile }" @click="router.replace({ query: { view: 'profile' } })">Elevation</button>
        </div>
        <p v-if="profile" class="text-2xl font-bold">{{ ridge ? '+ 420 m' : lake ? '+ 65 m' : '+ 120 m' }}</p>
        <p v-else-if="ridge">The western face glows copper at sunset. Look for kestrels above the red cliffs.</p>
        <p v-else-if="lake">Arrive before the wind picks up to see the mountains reflected in the water.</p>
        <p v-else>Listen for woodpeckers where the trail crosses the old stone bridge.</p>
      </div>
    </article>
    <div class="flex items-center justify-between">
      <RouterLink to="/" class="text-[#215e4e]">All trails</RouterLink>
      <button id="next" class="rounded-full bg-[#184a40] text-white px-5 py-3 border-0 font-bold hover:bg-[#216953]" @click="nextTrail()">Next trail   →</button>
    </div>
  </section>
</template>

<style>
.tab { @apply px-4 py-2 rounded-full bg-[#eef1e8] border-0 text-sm font-bold text-[#425d52]; }
.selected { @apply bg-[#184a40] text-white; }
</style>
