<script setup>
// Facet uses the offline Three adapter included in VueFI.
// With npm install three@0.180.0, you can import the core classes from 'three'.
import * as THREE from 'vuefi/three'
import { GLTFLoader } from 'vuefi/three'

const viewport = ref(null)
const mode = ref(0)
const running = ref(true)
const angle = ref(580)
const zoom = ref(100)
const triangles = ref(0)
const titles = ['Block study', 'Orrery', 'Amethyst']
const captions = ['27 boxes in a rotating group', 'Three independent orbits', 'A local glTF model']
const names = ['Cube', 'Solar', 'Crystal']

const scene = new THREE.Scene()
const camera = new THREE.PerspectiveCamera(43, 624 / 416, 0.1, 100)
const renderer = new THREE.WebGLRenderer({ canvas: viewport.value, alpha: true, antialias: true })
const cube = new THREE.Group()
const crystal = new THREE.Group()
const orrery = new THREE.Group()
const inner = new THREE.Group()
const middle = new THREE.Group()
const outer = new THREE.Group()
const block = new THREE.BoxGeometry(0.71, 0.71, 0.71)
const mint = new THREE.MeshLambertMaterial({ color: 0x66e6be })
const blue = new THREE.MeshLambertMaterial({ color: 0x54aebd })
const pearl = new THREE.MeshLambertMaterial({ color: 0xd7f9ee })

function tile(x, y, z, finish) {
  const part = new THREE.Mesh(block, finish)
  part.position.set(x * 0.81, y * 0.81, z * 0.81)
  cube.add(part)
}

function deck(y) {
  tile(-1, y, -1, blue)
  tile(-1, y, 0, mint)
  tile(-1, y, 1, pearl)
  tile(0, y, -1, pearl)
  tile(0, y, 0, mint)
  tile(0, y, 1, mint)
  tile(1, y, -1, mint)
  tile(1, y, 0, pearl)
  tile(1, y, 1, blue)
}

function planet(group, distance, radius, color) {
  const path = new THREE.Mesh(
    new THREE.RingGeometry(0.986, 1, 128),
    new THREE.MeshBasicMaterial({ color: 0x6286ac, side: THREE.DoubleSide })
  )
  path.scale.setScalar(distance / 100)
  orrery.add(path)
  const body = new THREE.Mesh(
    new THREE.SphereGeometry(radius / 100, 24, 16),
    new THREE.MeshLambertMaterial({ color: color })
  )
  body.position.x = distance / 100
  group.add(body)
  orrery.add(group)
}

function draw() {
  cube.visible = mode.value === 0
  orrery.visible = mode.value === 1
  crystal.visible = mode.value === 2
  cube.rotation.set(0.49, angle.value / 1000, -0.07)
  crystal.rotation.set(0.32, angle.value / 1000, 0.2)
  inner.rotation.z = angle.value / 300 + 1
  middle.rotation.z = angle.value / 600 - 1.4
  outer.rotation.z = angle.value / 1100
  camera.zoom = zoom.value / 100
  renderer.render(scene, camera)
  triangles.value = renderer.info.render.triangles
}

function select(index) {
  mode.value = index
  angle.value = 580
  zoom.value = 100
  draw()
}

function turn(step) {
  angle.value = (angle.value + step + 207345) % 207345
  draw()
}

function resize(step) {
  zoom.value = Math.max(50, Math.min(150, zoom.value + step))
  draw()
}

onMounted(() => {
  camera.position.z = 5.85
  const key = new THREE.DirectionalLight(0xfff3e7, 0.92)
  key.position.set(1, 3, 1.5)
  const rim = new THREE.DirectionalLight(0x74caff, 0.44)
  rim.position.set(1, 0, -1)
  scene.add(key, rim, new THREE.AmbientLight(0xc8ddff, 0.44))
  scene.add(cube, orrery, crystal)
  deck(1)
  deck(0)
  deck(-1)

  orrery.rotation.set(-0.88, 0.16, -0.21)
  const sun = new THREE.Mesh(
    new THREE.SphereGeometry(0.44, 32, 20),
    new THREE.MeshBasicMaterial({ color: 0xffc364 })
  )
  orrery.add(sun)
  planet(inner, 95, 15, 0xff9a62)
  planet(middle, 161, 24, 0x66e6bc)
  planet(outer, 228, 31, 0x8dbbff)

  const loader = new GLTFLoader()
  loader.load('./crystal.gltf', (model) => crystal.add(model.scene))
  draw()
})

onFrame((ms) => {
  if (running.value) turn(Math.max(1, Math.min(100, ms) / 2))
})
onUnmounted(() => renderer.dispose())
</script>

<template>
  <main
    class="bg-[#0d131b] text-[#f4f8fc] items-center justify-center p-4 md:p-6"
    @keydown.f1="select(0)"
    @keydown.f2="select(1)"
    @keydown.f3="select(2)"
    @keydown.p="running = !running"
    @keydown.left.prevent="turn(-220)"
    @keydown.right.prevent="turn(220)"
  >
    <article class="w-full max-w-[970px] gap-5">
      <header class="flex items-center justify-between">
        <div class="flex items-center gap-3">
          <svg width="35" height="38" viewBox="0 0 35 38">
            <path d="M17 0 L34 9 L17 18 L0 9Z" fill="#c6ffeb" />
            <path d="M0 12 L16 21 L16 38 L0 29Z" fill="#66e6be" />
            <path d="M19 21 L34 12 L34 21 L19 30Z" fill="#3ba08e" />
          </svg>
          <h1 class="text-3xl tracking-tight">Facet</h1>
          <p class="text-sm text-[#96a9be] ml-2">VueFI / 3D studio</p>
        </div>
        <nav class="flex gap-1 p-1 bg-[#182330] rounded-xl">
          <button
            v-for="(label, i) in names"
            :key="label"
            :id="'scene' + i"
            class="tab"
            :class="{ active: mode === i }"
            @click="select(i)"
          >
            {{ label }}
          </button>
        </nav>
      </header>
      <section class="workbench">
        <div class="stage">
          <canvas ref="viewport" width="624" height="416" @click="turn(330)" />
        </div>
        <aside>
          <div class="gap-2">
            <p class="kicker">SCENE / 0{{ mode + 1 }}</p>
            <h2 class="text-3xl tracking-tight">{{ titles[mode] }}</h2>
            <p class="note">{{ captions[mode] }}</p>
          </div>
          <div class="gap-3">
            <div class="row">
              <p class="note">Triangles</p>
              <p>{{ triangles }}</p>
            </div>
            <div class="row">
              <p class="note">Projection</p>
              <p>Perspective</p>
            </div>
            <div class="row">
              <p class="note">Zoom</p>
              <div class="flex items-center gap-3">
                <button class="step" id="minus" @click="resize(-10)">−</button>
                <p>{{ zoom }}%</p>
                <button class="step" id="plus" @click="resize(10)">+</button>
              </div>
            </div>
          </div>
          <div class="gap-2">
            <button class="play" id="toggle" @click="running = !running">
              {{ running ? 'Pause rotation' : 'Resume rotation' }}
            </button>
            <button id="reset" @click="select(mode)">Reset view</button>
          </div>
        </aside>
      </section>
      <footer class="flex justify-between items-center">
        <p class="note">F1 – F3 Scenes / ← → Rotate / P Pause</p>
        <p class="note">Native software renderer</p>
      </footer>
    </article>
  </main>
</template>

<style>
.workbench {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 276px;
  border: 1px solid #293847;
  border-radius: 20px;
  overflow: hidden;
}
.stage {
  background: radial-gradient(circle at center, #284559, #101b28);
  justify-content: center;
  align-items: center;
}
canvas {
  width: 100%;
  max-width: 624px;
}
aside {
  padding: 26px;
  background: #16212e;
  gap: 27px;
  justify-content: space-between;
}
.row {
  flex-direction: row;
  justify-content: space-between;
  align-items: center;
  font-size: 14px;
}
.note {
  font-size: 14px;
  color: #a6b8cc;
}
.kicker {
  font-size: 12px;
  color: #80ebc9;
  font-weight: bold;
  letter-spacing: 1px;
}
button {
  border: 0;
  border-radius: 9px;
  color: #d7e5f4;
  background: #263547;
  padding: 12px 16px;
  font-size: 14px;
  font-weight: bold;
}
button:hover {
  background: #354c65;
}
.tab {
  background: transparent;
  padding: 10px 18px;
  color: #adbed2;
}
.active {
  background: #34495c;
  color: white;
}
.step {
  padding: 6px 11px;
}
.play {
  color: #092d28;
  background: #80ebc9;
}
.play:hover {
  background: #abfce2;
}
@media (max-width: 760px) {
  .workbench {
    grid-template-columns: minmax(0, 1fr) 217px;
  }
  aside {
    padding: 14px;
    gap: 14px;
  }
  .tab {
    padding: 8px;
  }
}
</style>
