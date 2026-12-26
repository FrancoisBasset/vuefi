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
  <main @keydown="typeKey($event.key)" @keydown.backspace="reset">
    <section>
      <header>
        <p>INTEGER</p>
        <p v-if="op !== ''">{{ saved }} {{ op }}</p>
        <p v-else>09 DIGITS</p>
      </header>
      <h1 v-if="error === ''">{{ current }}</h1>
      <h2 v-else>{{ error }}</h2>
      <div class="row">
        <div class="keys">
          <div v-for="row in 3" :key="row" class="row">
            <button v-for="col in 3" :key="col" @click="digit(digits[(row-1)*3 + col-1])">
              {{ digits[(row-1)*3 + col-1] }}
            </button>
          </div>
          <div class="row">
            <button class="clear" @click="reset">AC</button>
            <button @click="digit(0)">0</button>
            <button class="equals" @click="solve">=</button>
          </div>
        </div>
        <div class="ops">
          <button v-for="symbol in operators" :key="symbol" class="operator" @click="choose(symbol)">{{ symbol }}</button>
        </div>
      </div>
    </section>
    <p class="hint">0–9   +   -   *   /   =     ·     C to clear</p>
  </main>
</template>

<style>
main {
  align-items: center;
  justify-content: center;
  background: #171922;
  color: #f1f6ff;
  padding: 0;
  gap: 18px;
}
section { width: 424px; background: #262937; padding: 26px; border-radius: 24px; gap: 16px; }
header { flex-direction: row; justify-content: space-between; color: #b6c1dc; font-size: 15px; }
h1, h2 { height: 70px; text-align: right; font-weight: bold; }
h1 { font-size: 50px; }
h2 { color: #ffa8ad; font-size: 24px; }
.row { flex-direction: row; gap: 12px; }
.keys { flex: 3; gap: 12px; }
.ops { width: 84px; gap: 12px; }
button {
  width: 84px;
  height: 62px;
  font-size: 23px;
  font-weight: bold;
  color: white;
  background: #383d52;
  padding: 11px 18px;
  border-width: 0;
  outline-color: #8dbdff;
  border-radius: 16px;
}
.operator { background: #6759bb; }
.clear { background: #663849; color: #ffc1c8; font-size: 18px; }
.equals { background: #72e6c1; color: #15332a; }
.hint { color: #a4acc7; font-size: 14px; }
</style>
