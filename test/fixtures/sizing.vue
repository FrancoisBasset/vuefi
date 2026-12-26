<script setup>
const extra = ref(false)
const count = ref(0)
const draft = ref('Dock')
</script>
<template>
  <main>
    <h1>Box lab</h1>
    <section id="pair" :class="{small:extra}">
      <div id="outside"><span id="one">Outer</span></div>
      <div id="inside"><span id="two">Inner</span></div>
    </section>
    <section id="row">
      <button id="a" @click="count++">Tap A</button>
      <button id="b" @click="count=count+2">Tap B</button>
      <button id="c" @click="count=count+4">Tap C</button>
    </section>
    <nav>
      <svg id="icon" width="56" height="32"><rect width="56" height="32" fill="#209067"/></svg>
      <textarea id="draft" rows="2" cols="10" v-model="draft"/>
    </nav>
    <footer><span v-for="i in 3" :key="i">{{i}}</span></footer>
    <button id="swap" @click="extra=!extra">Change sizing</button>
    <output>{{draft}} / {{count}}</output>
  </main>
</template>
<style>
main{padding:16px;gap:12px}
section, nav {display:flex;align-items:flex-start;width:400px}
#pair{gap:10px}
#pair div{
width:calc(50% - 32px); height:34px;
flex-shrink:0;
border-style:solid;border-color:#1b3d60;border-width:2px 6px 4px 3px;
padding:6px 14px 5px 9px;
background-color:#e4edf5
}
span{width:100%;height:100%;background:#c2d8e9}
#outside, .small #inside{box-sizing:border-box}
#inside, .small #outside{box-sizing:content-box}
#row button{flex:1;box-sizing:content-box;padding:10px 8px;border-width:2px;height:20px}
#row #b{padding-left:28px;max-width:90px}
#c{min-width:120px}
nav {gap:12px}
#icon, #draft{box-sizing:content-box;border:3px solid #185291;padding:4px 8px}
#draft{line-height:24px}
footer{--space:8px;display:flex;width:400px;gap:var(--space)}
footer span{flex:0 0 calc((100% - var(--space) * 2) / 3);height:22px;text-align:center}
</style>
