<script setup>
// Nine digits, integer arithmetic, immediate execution.
const digits = [7, 8, 9, 4, 5, 6, 1, 2, 3]
const operators = ['+', '−', '×', '÷']
const current = ref(0)
const saved = ref(0)
const op = ref('')
const fresh = ref(true)
const error = ref('')

function reset() {
  current.value = 0
  saved.value = 0
  fresh.value = true
  op.value = ''
  error.value = ''
}

function digit(n) {
  if (error.value !== '') reset()
  if (fresh.value) current.value = 0
  fresh.value = false
  if (current.value < 100000000) current.value = current.value * 10 + n
}

function solve() {
  if (error.value !== '' || op.value === '') return
  const a = saved.value
  const b = current.value
  if (op.value === '÷' && b === 0) {
    error.value = 'Cannot divide by zero'
    return
  }
  const magnitude = Math.max(b, -b)
  if (op.value === '×' && magnitude !== 0 && (a > 999999999 / magnitude || a < -999999999 / magnitude)) {
    error.value = 'Result too large'
    return
  }
  if (op.value === '+') current.value = a + b
  if (op.value === '−') current.value = a - b
  if (op.value === '×') current.value = a * b
  if (op.value === '÷') current.value = a / b
  if (current.value > 999999999 || current.value < -999999999) error.value = 'Result too large'
  fresh.value = true
  op.value = ''
}

function choose(symbol) {
  if (!fresh.value) solve()
  if (error.value !== '') return
  op.value = symbol
  saved.value = current.value
  fresh.value = true
}

function typeKey(key) {
  if (key === '0') digit(0)
  if (key === '1') digit(1)
  if (key === '2') digit(2)
  if (key === '3') digit(3)
  if (key === '4') digit(4)
  if (key === '5') digit(5)
  if (key === '6') digit(6)
  if (key === '7') digit(7)
  if (key === '8') digit(8)
  if (key === '9') digit(9)
  if (key === '+') choose('+')
  if (key === '-') choose('−')
  if (key === '*') choose('×')
  if (key === '/') choose('÷')
  if (key === '=') solve()
  if (key === 'c' || key === 'C') reset()
}
</script>

<template>
  <main class="flex flex-col items-center justify-center bg-[#191629] text-white gap-5" @keydown="typeKey($event.key)" @keydown.backspace="reset">
    <section class="w-[392px] p-6 rounded-3xl bg-[#2b2741] shadow-2xl ring-1 ring-white/10 flex flex-col gap-5">
      <header class="flex items-center justify-between">
        <p class="text-xs tracking-widest font-semibold text-violet-200">INTEGER</p>
        <p class="text-sm text-violet-200">{{ op !== '' ? saved + ' ' + op : '9 digits' }}</p>
      </header>
      <div class="rounded-2xl bg-[#1f1b30] px-5 py-5 h-24 justify-center">
        <h1 id="answer" class="text-right text-4xl" v-if="error === ''">{{ current }}</h1>
        <p class="text-right text-xl font-bold text-rose-300" v-else>{{ error }}</p>
      </div>
      <div class="flex gap-3">
        <div class="grid grid-cols-3 gap-3 flex-1">
          <button v-for="n in digits" :key="n" class="key bg-[#423c5c] hover:bg-[#584f7b]" @click="digit(n)">{{ n }}</button>
          <button class="key bg-[#5b344c] text-rose-200 hover:bg-[#743e5d]" @click="reset">AC</button>
          <button class="key bg-[#423c5c] hover:bg-[#584f7b]" @click="digit(0)">0</button>
          <button id="equals" class="key bg-[#b1f5d6] text-[#1f1b30] hover:bg-white" @click="solve">=</button>
        </div>
        <aside class="flex flex-col gap-3 w-[77px]">
          <button v-for="symbol in operators" :key="symbol" class="key hover:ring-2 hover:ring-violet-300"
            :class="op === symbol ? 'bg-violet-300 text-[#201832]' : 'bg-[#514174]'"
            @click="choose(symbol)">{{ symbol }}</button>
        </aside>
      </div>
    </section>
    <p class="text-sm text-violet-200">0–9    +   −   ×   ÷    =       /       C to clear</p>
  </main>
</template>

<style>
@utility key {
  @apply w-full h-14 border-0 rounded-2xl text-white text-xl font-semibold
    active:scale-95 transition-transform duration-100 outline-violet-200;
}
</style>
