<script setup>
const router = useRouter()

router.beforeEach((to) => {
  if (to.name === 'trails-id') {
    const id = to.params.id
    if (id !== 'ridge' && id !== 'lake' && id !== 'pines') return '/missing'
  }
})
</script>

<template>
  <main class="bg-[#f5f4ec] text-[#183f38] flex flex-col items-center justify-center p-5"
    @keydown.f1="router.push('/')" @keydown.f2="router.go('/guide')">
    <article class="w-full max-w-[712px] gap-3 md:gap-5">
      <RouterView />
      <footer class="flex items-center justify-between text-sm text-[#526962]">
        <p>F1   All trails     /     F2   Guide</p>
        <p v-if="router.error">{{ router.error }}</p>
        <div class="flex items-center gap-2">
          <button id="back" class="step" :disabled="!router.canGoBack" @click="router.back()">←   Back</button>
          <button id="forward" class="step" :disabled="!router.canGoForward" @click="router.forward()">Forward   →</button>
        </div>
      </footer>
    </article>
  </main>
</template>

<style>
.step { @apply rounded-full bg-[#dbe8dd] text-[#183f38] text-sm font-bold border-0 px-4 py-2 hover:bg-[#c1dbc9] disabled:bg-[#ecece4] disabled:text-[#76817c]; }
</style>
