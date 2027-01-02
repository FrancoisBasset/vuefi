<script setup>
// These URLs are read by the compiler. The ISO runs with no network.
import * as THREE from 'https://esm.sh/three@0.180.0'
import clsx from 'https://esm.sh/clsx@2.1.1'
import clamp from 'https://cdn.jsdelivr.net/npm/lodash-es@4.18.1/clamp.js'
import { dot } from 'https://unpkg.com/gl-matrix@3.4.4/esm/vec3.js'

const screen = ref(null)
const speed = ref(2)
const outline = ref(false)
const camera = new THREE.PerspectiveCamera(42, 1.5, 0.1, 100)
const scene = new THREE.Scene()
const material = new THREE.MeshNormalMaterial()
const knot = new THREE.Mesh(new THREE.TorusKnotGeometry(1, 0.31, 120, 18), material)
const renderer = new THREE.WebGLRenderer({ canvas: screen.value, antialias: true })

onMounted(() => {
  camera.position.z = 5.1
  renderer.setClearColor(0x12111c)
  scene.add(knot)
  knot.rotation.set(0.45, 0.41, 0.36)
  renderer.render(scene, camera)
})
const previous = ref(0)
renderer.setAnimationLoop((time) => {
  const ms = time - previous.value
  previous.value = time
  if (speed.value > 0) {
    knot.rotation.y += (ms * speed.value) / 4600
    knot.rotation.z += (ms * speed.value) / 8200
    renderer.render(scene, camera)
  }
})
function wire() {
  outline.value = !outline.value
  material.wireframe = outline.value
  renderer.render(scene, camera)
}
onUnmounted(() => renderer.dispose())
</script>

<template>
  <main class="bg-[#12111c] text-[#eeeaf7] items-center justify-center p-4">
    <article class="max-w-[600px] w-full gap-3">
      <header class="flex justify-between items-center">
        <h1 class="text-3xl tracking-tight">Knot studio</h1>
        <p class="text-[#adaac9] text-sm">VueFI / CDN edition</p>
      </header>
      <canvas ref="screen" width="600" height="400" style="width: 100%" @click="wire" />
      <footer class="flex justify-between items-center">
        <button id="wire" @click="wire" :class="clsx('mode', { active: outline })">
          {{ outline ? 'Wireframe' : 'Solid' }}
        </button>
        <div class="flex items-center gap-4">
          <button id="slower" @click="speed = clamp(speed - 1, 0, 6)">−</button>
          <p>Speed {{ dot([speed, 0, 0], [50, 0, 0]) }}%</p>
          <button id="faster" @click="speed = clamp(speed + 1, 0, 6)">+</button>
        </div>
      </footer>
    </article>
  </main>
</template>

<style>
button {
  padding: 12px 18px;
  font-size: 16px;
  background: #28273a;
  border: 0;
  border-radius: 12px;
  color: #eeeaf7;
}
button:hover {
  background: #413c60;
}
.mode {
  width: 156px;
  color: #efc6ff;
}
.active {
  background: #d7b6fc;
  color: #21172f;
}
</style>
