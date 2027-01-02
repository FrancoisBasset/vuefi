# Three.js sur un écran UEFI

Lancez une première scène sans installer de bibliothèque supplémentaire.

```sh
npx vuefi new facet -t three -y
cd facet
npx vuefi dev
```

Passez du cube au système solaire ou au cristal avec **F1**, **F2** et **F3**. Appuyez sur **P** pour suspendre la rotation, puis sur **←** ou **→** pour examiner la géométrie. Les mêmes actions sont disponibles à la souris. Avec QEMU et OVMF, `npx vuefi run` démarre le projet dans une machine virtuelle. `npx vuefi build --offline` produit `dist/facet.iso`.

![Cube de 27 pièces éclairé dans Facet, démarré sous OVMF](images/facet.png)

## Choisir un import

Ces trois formes accèdent au sous-ensemble décrit ici. Gardez-en une seule dans votre application.

| Origine | Import |
| --- | --- |
| Incluse dans VueFI, sans téléchargement | `import * as THREE from 'vuefi/three'` |
| Après `npm install --save-exact three@0.180.0` | `import * as THREE from 'three'` |
| [CDN avec verrou](modules.md#charger-depuis-un-cdn-à-la-compilation) | `import * as THREE from 'https://esm.sh/three@0.180.0'` |

L’adaptateur conserve la syntaxe des opérations compatibles. Le [WebGLRenderer de Three.js](https://threejs.org/docs/pages/WebGLRenderer.html) s’appuie sur WebGL. Dans VueFI, le constructeur du même nom sélectionne un moteur logiciel écrit en C. Le processeur projette et rasterise les triangles dans la surface RGBA d’un [canvas](canvas.md). Aucun navigateur, contexte WebGL, pilote GPU ou moteur JavaScript n’est chargé par l’application EFI. `vuefi deps` indique explicitement les adaptations partielles.

## Un cube dans App.vue

Déclarez les objets une fois. Le canvas possède une définition interne fixe. Adaptez sa taille à l’écran avec du CSS. Dans la boucle, modifiez les objets existants et demandez une seule nouvelle image.

```vue
<script setup>
import * as THREE from 'vuefi/three'

const screen = ref(null)
const scene = new THREE.Scene()
const camera = new THREE.PerspectiveCamera(54, 480 / 320, 0.1, 100)
const renderer = new THREE.WebGLRenderer({ canvas: screen.value, antialias: true })
const material = new THREE.MeshBasicMaterial({ color: 0x42b883 })
const cube = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), material)
const running = ref(true)

onMounted(() => {
  camera.position.z = 3
  scene.add(cube)
  renderer.setClearColor(0x101822)
  renderer.render(scene, camera)
})

onFrame(ms => {
  if (running.value) {
    cube.rotation.x += ms * 0.0006
    cube.rotation.y += ms * 0.001
    renderer.render(scene, camera)
  }
})

onUnmounted(() => renderer.dispose())
</script>

<template>
  <main class="items-center justify-center gap-4">
    <canvas id="cube" ref="screen" width="480" height="320" />
    <button id="pause" @click="running = !running">{{ running ? 'Pause' : 'Reprendre' }}</button>
  </main>
</template>
```

`onFrame(ms)` reçoit le temps écoulé depuis l’image précédente. Vous pouvez aussi remplacer ce bloc par [`renderer.setAnimationLoop`](https://threejs.org/docs/pages/WebGLRenderer.html#setAnimationLoop). Son rappel reçoit le temps depuis le début de l’application en millisecondes. Chaque renderer conserve un seul rappel. Un nouvel appel remplace le précédent, `renderer.setAnimationLoop(null)` arrête l’animation et `dispose()` libère le rappel.

```js
renderer.setAnimationLoop((now) => {
  if (running.value) {
    cube.rotation.y = now / 1000
    renderer.render(scene, camera)
  }
})
```

Pour une demande ponctuelle, `requestAnimationFrame` reçoit le même horodatage. Voici une boucle qui renouvelle la demande à chaque image.

```js
const token = ref(0)
function draw(now) {
  cube.rotation.y = now / 1000
  renderer.render(scene, camera)
  token.value = requestAnimationFrame(draw)
}
onMounted(() => { token.value = requestAnimationFrame(draw) })
onUnmounted(() => cancelAnimationFrame(token.value))
```

Chaque demande s’exécute une fois. Les demandes émises pendant un rappel attendent l’image suivante. La sortie d’une page annule ses demandes en attente. Choisissez un seul mécanisme d’animation pour une scène. Créez les objets en dehors de la boucle, chaque emplacement de constructeur est réutilisé à l’exécution.

## Afficher une texture ou un modèle

Pour une image, remplacez la déclaration du matériau par les lignes suivantes et placez `face.png` à côté du composant.

```js
const map = new THREE.TextureLoader().load('./face.png')
const material = new THREE.MeshBasicMaterial({ map })
```

Pour une scène, copiez le [cristal de Facet](../examples/three/crystal.gltf), importez `GLTFLoader` depuis `vuefi/three` et placez les opérations dans `onMounted`. Avec le paquet npm, l’import correspondant est `import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'`.

```js
const loader = new GLTFLoader()
scene.add(new THREE.AmbientLight(0xffffff, 0.7))
const key = new THREE.DirectionalLight(0xffffff, 0.8)
key.position.set(1, 2, 3)
scene.add(key)
loader.load('./crystal.gltf', model => scene.add(model.scene))
renderer.render(scene, camera)
```

Lisez [le composant complet](../examples/three/App.vue) pour voir la caméra, l’éclairage et la rotation. Le compilateur ouvre ces ressources locales, vérifie les plages et transforme les données en tableaux indexés. Le rappel s’exécute de manière synchrone avec le modèle embarqué. Aucun chargeur réseau n’est nécessaire.

Le sous-ensemble [glTF 2.0](https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html) accepte un GLB ou un JSON avec un seul tampon base64, les primitives triangulées, les positions flottantes, les normales ou UV facultatives, les indices non signés, la translation, la rotation par quaternion et l’échelle. Exportez des objets statiques avec des couleurs unies. Évitez les fichiers externes, textures PBR, animations, squelettes, morphing, compression, matrices de nœuds et extensions requises. Les matériaux utilisent `baseColorFactor` et un éclairage diffus.

## Fonctions et limites

| Famille | Sous-ensemble |
| --- | --- |
| Scène | `Scene`, `Object3D`, `Group`, `Mesh`, `add`, `remove`, `clear`, `visible`, `position`, `scale`, `rotation` XYZ, `quaternion`, `rotateX/Y/Z`, `lookAt` et fond uni. |
| Caméras | `PerspectiveCamera`, `OrthographicCamera`, paramètres de projection, plans proche et lointain, `zoom`. Les matrices de projection sont actualisées à chaque rendu. |
| Géométries | `BoxGeometry`, `PlaneGeometry`, `SphereGeometry`, `RingGeometry`, `CircleGeometry`, cône, cylindre à rayons égaux, `TorusGeometry` et `TorusKnotGeometry`. Les segments sont constants. |
| Géométrie personnalisée | `BufferGeometry` statique, `setAttribute` avec `Float32BufferAttribute` ou `BufferAttribute` d’un `Float32Array` littéral, `position`, `normal`, `uv`, `setIndex`, `computeVertexNormals`. Définissez chaque attribut une fois avant le premier maillage. |
| Matériaux | `MeshBasicMaterial`, `MeshNormalMaterial`, `MeshLambertMaterial`. `MeshStandardMaterial` utilise ici la même approximation diffuse que Lambert. Couleur, texture locale, opacité avec `transparent`, faces, profondeur, fil de fer. Pas de rendu physique PBR, d’ombres portées ni de shaders programmables. |
| Lumières | `AmbientLight`, `DirectionalLight` et `PointLight`. Éclairage par sommet. La transparence est triée par maillage, les objets transparents imbriqués peuvent présenter des défauts. |
| Maths | Opérations usuelles sur `Vector2`, `Vector3`, `Euler`, `Quaternion` et `Matrix4`. `Color` RGB, `MathUtils.clamp`, `lerp`, `degToRad` et `radToDeg`. Les [calculs](../test/three.test.js) sont comparés à la bibliothèque installée. |
| Rendu | `WebGLRenderer` ou `SoftwareRenderer`, `alpha`, `antialias`, `setSize` aux dimensions du canvas, `setClearColor`, `clear`, `setAnimationLoop`, `render`, `dispose`, `info.render.calls` et `info.render.triangles` après découpage et élimination des faces. |

Le budget total des surfaces de dessin, données géométriques et tampons de profondeur est de **32 Mio**. Un canvas est limité à 2 048 pixels par côté. Avec `antialias: true`, le moteur calcule quatre échantillons par pixel et les combine en tenant compte de la transparence. Comptez environ 36 octets par pixel pour la surface et les tampons, contre 8 sans anticrénelage. Sur une machine lente, commencez à 480 × 320.

Un maillage accepte 4 096 sommets et 8 192 triangles. Une image accepte 128 maillages visibles, 65 536 triangles en entrée, huit lumières directionnelles ou ponctuelles, 512 nœuds parcourus et 32 niveaux. Jusqu’à 64 rappels d’animation peuvent attendre simultanément. Les performances dépendent du processeur et de la définition.

Pour essayer un import distant, utilisez [Knot studio](../samples/cdn/App.vue). Dans un clone du dépôt, lancez `node bin/vuefi.js deps samples/cdn --frozen-lockfile` puis `node bin/vuefi.js build samples/cdn --offline`. Passez du rendu plein au filaire avec le bouton ou en cliquant sur l’objet.
