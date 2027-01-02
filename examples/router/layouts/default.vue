<script setup>
const route = useRoute()
</script>

<template>
  <div class="gap-4 md:gap-7">
    <header class="flex items-center justify-between">
      <div class="flex items-center gap-2">
        <svg width="32" height="32" viewBox="0 0 32 32">
          <circle cx="16" cy="16" r="16" fill="#184a40" />
          <path d="M4 23 L14 7 L19 15 L22 11 L29 23 Z" fill="#eff3df" />
          <path d="M14 7 L19 15 L14 12 L10 14 Z" fill="#ec965c" />
        </svg>
        <p class="font-bold tracking-tight text-xl">Waypost</p>
      </div>
      <p class="font-mono text-xs text-[#526962]">{{ route.path === '/' ? 'TRAILS   /   HOME' : route.fullPath }}</p>
    </header>
    <slot />
  </div>
</template>
