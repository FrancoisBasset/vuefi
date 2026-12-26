<template>
  <section>
    <video src="./flight.mp4" poster="./dawn.png" width="388" height="220" controls loop>
      <track src="./sky.vtt" kind="captions" srclang="en" default />
    </video>
    <p>Audio sample</p>
    <audio src="./switch.wav" controls />
  </section>
</template>
<style>
section { gap: 12px; }
audio { width: 388px; }
p { font-weight: bold; }
</style>
