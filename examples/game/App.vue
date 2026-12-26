<script setup>
// Each bit is a window. A press toggles the chosen window and its neighbours.
const bits = [1, 2, 4, 8, 16, 32, 64, 128, 256]
const masks = [11, 23, 38, 89, 186, 308, 200, 464, 416]
const levels = [273, 325, 140, 56]
const level = ref(0)
const board = ref(levels[0])
const moves = ref(0)
const seconds = ref(0)

function flip(i) {
  board.value = board.value ^ masks[i]
  moves.value++
}

function restart() {
  if (board.value === 0) level.value = (level.value + 1) % levels.length
  board.value = levels[level.value]
  moves.value = 0
  seconds.value = 0
}

function tick() {
  if (moves.value > 0 && board.value !== 0) seconds.value++
}

onTick(tick)
</script>

<template>
  <main>
    <p class="label">VUEFI ARCADE    /    {{ level + 1 }} OF {{ levels.length }}</p>
    <h1>Night Shift</h1>
    <p v-if="board !== 0">Switch off every light. Neighbours flip too!</p>
    <p v-else class="win">Lights out. The city sleeps.</p>
    <section v-if="board !== 0">
      <div v-for="r in 3" :key="r" class="row">
        <button v-for="c in 3" :key="c"
                :class="(board &amp; bits[(r-1)*3+c-1]) !== 0 ? 'on' : 'off'"
                @click="flip((r-1)*3+c-1)">
          {{ (board & bits[(r-1)*3+c-1]) !== 0 ? '•' : '' }}
        </button>
      </div>
    </section>
    <h2 v-else>Perfect darkness!</h2>
    <p class="score">{{ moves }} moves   /   {{ seconds }} s</p>
    <button class="reset" @click="restart">{{ board !== 0 ? 'Reset puzzle' : level === 3 ? 'Play again' : 'Next level' }}</button>
  </main>
</template>

<style>
main {
  background: #19172a;
  color: #f1f6ff;
  align-items: center;
  justify-content: center;
  padding: 18px;
  gap: 14px;
}
.label { color: #b6a2f9; letter-spacing: 3px; font-size: 13px; font-weight: bold; }
h1 { font-size: 44px; font-weight: bold; }
h2 { font-size: 24px; font-weight: bold; }
p { color: #c9c4df; font-size: 16px; }
section { padding: 14px; background: #28233c; border-radius: 20px; gap: 12px; }
.row { flex-direction: row; gap: 12px; }
button { font-weight: bold; border-width: 0; outline-color: #8dbdff; }
.on, .off { width: 76px; height: 76px; border-radius: 12px; font-size: 38px; padding: 0; }
.on { background: #ffce7e; color: #fff9ca; }
.off { background: #403954; color: #403954; }
.score, .win { color: #ffcf82; font-weight: bold; }
.reset { color: white; background: #544774; padding: 11px 22px; font-size: 16px; border-radius: 10px; }
</style>
