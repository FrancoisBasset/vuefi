<script setup>
const started = ref(false)
const paused = ref(false)
const finished = ref(false)

function toggle() {
  if (finished.value) {
    reset()
    return
  }
  if (started.value) paused.value = !paused.value
  else started.value = true
}

function reset() {
  started.value = false
  finished.value = false
  paused.value = false
}
</script>

<template>
  <main @keydown.r="reset">
    <article :class="{ run: started, hold: paused }">
      <header>
        <div class="brand">
          <div class="swatch" /><p>FORM AND TIME</p>
        </div>
        <p>01    /    EASING</p>
      </header>
      <h1>Same distance. Different pace.</h1>
      <p class="note">Watch three shapes cross the finish line in exactly three seconds.</p>
      <section>
        <div class="lane">
          <p>Linear</p>
          <div class="rail">
            <div class="token ball" id="ball" @animationend="finished = true"><div class="dot"/></div>
          </div>
        </div>
        <div class="lane">
          <p>Ease in</p>
          <div class="rail">
            <div class="token tile" id="tile"><div class="slot"/></div>
          </div>
        </div>
        <div class="lane">
          <p>Ease out</p>
          <div class="rail">
            <div class="token petal">
              <svg width="48" height="48" viewBox="0 0 48 48">
                <path d="M24 24 Q-6 14 8 4 Q18 -4 24 24 Q34 -6 44 8 Q52 18 24 24 Q54 34 40 44 Q30 52 24 24 Q14 54 4 40 Q-4 30 24 24 Z" fill="#7951c4"/>
                <circle cx="24" cy="24" r="6" fill="#f1ecff"/>
              </svg>
            </div>
          </div>
        </div>
        <div class="finish" :class="{ complete: finished }" />
      </section>
      <footer>
        <button id="start" @click="toggle">{{ finished ? 'Rewind' : !started ? 'Start' : paused ? 'Resume' : 'Pause' }}</button>
        <button class="quiet" @click="reset">R   Reset</button>
        <Transition name="fade" duration="260">
          <p v-if="finished" class="arrival">Together at 3.00 s</p>
        </Transition>
      </footer>
    </article>
  </main>
</template>

<style>
main {
  background: #e6e8ed;
  color: #1c2736;
  align-items: center;
  justify-content: center;
  padding: 18px;
}
article {
  width: 750px;
  max-width: 100%;
  gap: 12px;
  padding: 30px 36px;
  background: white;
  border-radius: 22px;
  box-shadow: 0 9px 22px #17233818;
}
header, footer, .brand, .lane {
  flex-direction: row;
  align-items: center;
  gap: 14px;
}
header {
  justify-content: space-between;
  color: #48566f;
  font-size: 13px;
  font-weight: bold;
  letter-spacing: 2px;
  margin-bottom: 4px;
}
.swatch { width: 15px; height: 15px; background: #f66a41; border-radius: 50%; }
h1 { font-size: 34px; }
.note { color: #586379; }
section {
  position: relative;
  padding: 17px 24px;
  margin: 10px 0;
  background: #f4f6fa;
  gap: 14px;
  border-radius: 14px;
}
.lane { height: 56px; gap: 20px; }
.lane p { width: 96px; font-size: 16px; font-weight: bold; }
.rail { width: 496px; height: 2px; position: relative; background: #cdd4e0; }
.token {
  position: absolute;
  top: -23px;
  width: 48px;
  height: 48px;
  align-items: center;
  justify-content: center;
  z-index: 2;
}
.ball { background: #ec5829; border-radius: 50%; }
.dot { height: 12px; width: 12px; border-radius: 50%; margin-top: -20px; background: #ffd5c1; }
.tile { background: #087c78; border-radius: 12px; }
.slot { width: 10px; height: 30px; background: #b6f9e3; border-radius: 6px; }
.finish {
  position: absolute;
  width: 4px;
  top: 16px;
  bottom: 16px;
  left: 648px;
  border-radius: 2px;
  background: #c1cbd9;
  transition: background-color 200ms linear;
}
.finish.complete { background: #17a779; }
.run .ball { animation: roll 3s linear forwards; }
.run .tile { animation: roll 3s ease-in forwards; }
.run .petal { animation: roll 3s ease-out forwards; }
.hold .token { animation-play-state: paused; }
@keyframes roll {
  from { transform: translateX(0px) rotate(0deg); }
  to { transform: translateX(448px) rotate(540deg); }
}
button {
  background: #18293f;
  color: white;
  padding: 13px 20px;
  min-width: 118px;
  border: 0;
  font-weight: bold;
  outline-color: #6984ca;
  border-radius: 12px;
  transition: background-color 200ms ease, transform 180ms ease-out;
}
button:hover { background: #2f4d70; transform: translateY(-2px); }
button:active { transform: scale(0.95); }
.quiet { background: #e6ebf4; color: #264469; }
.quiet:hover { background: #dae3ef; }
.arrival { color: #087c78; font-weight: bold; margin-left: auto; }
.fade-enter-active, .fade-leave-active { transition: opacity 200ms ease; }
.fade-enter-from, .fade-leave-to { opacity: 0; }
</style>
