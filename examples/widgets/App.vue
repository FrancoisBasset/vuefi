<script setup>
import Inputs from './Inputs.vue'
import Choices from './Choices.vue'
import Pickers from './Pickers.vue'
import Actions from './Actions.vue'
import Feedback from './Feedback.vue'
import Records from './Records.vue'
import Graphics from './Graphics.vue'
import Media from './Media.vue'

const names = ['Inputs', 'Choices', 'Pickers', 'Actions', 'Feedback', 'Records', 'Graphics', 'Media']
const titles = ['Text fields', 'Selections', 'Pickers', 'Form actions', 'Feedback', 'Live table', 'Drawing', 'Sound and film']
const page = ref(0)
const visits = ref(0)
watch(page, () => visits.value++, { immediate: true })

function jump(event) {
  const pos = event.keyCode - 65547
  if (pos >= 0 && pos < names.length) page.value = pos
}
</script>

<template>
  <main @keydown="jump">
    <article>
      <aside>
        <header>
          <div class="tile"><span/><span/><span/><span/></div>
          <p>Field kit</p>
        </header>
        <nav>
          <button v-for="(name, i) in names" :key="name" :id="name" :class="{ active: i === page }"
            @click="page = i">{{ name }}<span>F{{ i+1 }}</span></button>
        </nav>
        <p class="footer">F1 – F8   /   Browse</p>
      </aside>
      <section>
        <div class="top">
          <h1>{{ titles[page] }}</h1>
          <p>0{{ page+1 }}   /   08</p>
        </div>
        <component :is="names[page]" />
        <footer>
          <span>{{ visits }} {{ visits === 1 ? 'view' : 'views' }} opened</span>
          <button id="next" @click="page = (page + 1) % names.length">Next   →</button>
        </footer>
      </section>
    </article>
  </main>
</template>

<style>
main {
  background: #e4e9e9;
  align-items: center;
  justify-content: center;
  padding: 18px;
  color: #102b2b;
  font-size: 15px;
}
article {
  height: 532px;
  width: 100%;
  max-width: 944px;
  background: white;
  border-radius: 18px;
  display: grid;
  grid-template-columns: 175px 1fr;
  box-shadow: 0 12px 25px rgba(40,70,65,0.12);
}
aside, section { height: 532px; }
aside { color: #c9eadf; background: #113d39; padding: 24px 14px; border-radius: 18px 0 0 18px; }
header, .top, footer, button { flex-direction: row; align-items: center; justify-content: space-between; }
header { gap: 12px; justify-content: flex-start; margin: 0 12px 28px; color: white; font-size: 21px; font-weight: bold; }
.tile { display: grid; grid-template-columns: 10px 10px; gap: 3px; width: 23px; }
.tile span { width: 10px; height: 10px; border-radius: 2px; background: #9af4c5; }
.tile span:last-child { background: #4aa18b; }
nav { gap: 8px; }
button { border-width: 0; border-radius: 7px; padding: 10px 14px; color: #c9eadf; background: #113d39; text-align: left; }
nav button { width: 100%; }
nav button:hover { color: white; background: #1c534d; }
nav button.active { background: #acf4cf; color: #153930; font-weight: bold; }
button span { font-size: 12px; opacity: 0.75; }
.footer { font-size: 12px; color: #a0cdbf; margin-top: auto; padding-left: 12px; }
section { padding: 24px 28px; gap: 21px; }
.top { padding-bottom: 14px; }
.top p, footer span { color: #58746d; font-size: 13px; }
h1 { font-size: 27px; }
footer { margin-top: auto; }
footer button { background: #e1f4eb; color: #115b4e; font-weight: bold; }
footer button:hover { background: #c7eadc; }
</style>
