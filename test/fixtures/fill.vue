<script setup>
const right = ref(false)
const source = ref('None')
</script>
<template>
  <main :class="{right}">
    <h1>Framing</h1>
    <div>
      <img id="photo" src="./strip.png" usemap="#areas"/>
      <map name="areas">
        <area shape="rect" coords="0,0,4,4" @click="source='Sky'"/>
        <area shape="rect" coords="4,0,8,4" @click="source='Sea'"/>
      </map>
      <section id="wall" />
      <video id="film" src="./clip.mp4" muted />
    </div>
    <button id="swap" @click="right=!right">Switch focus</button>
    <output>Map {{source}}</output>
  </main>
</template>
<style>
main{padding:16px;gap:14px}
div{display:flex;width:420px;gap:12px}
img, section, video {box-sizing:content-box;width:112px;aspect-ratio:1;padding:4px;
  border:3px solid #14357d;object-fit:cover;object-position:left}
section{background-image:url('./strip.png');background-size:cover;background-position:top left}
video{object-fit:contain;object-position:top}
.right img{object-position:right center}
.right video{object-position:50% 100%}
.right section{background-position:right}
</style>
