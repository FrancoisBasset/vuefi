# Dessiner et animer une interface

Créez le modèle [Orbit lab](../examples/orbits/App.vue) avec `npx vuefi new orbite -t orbits`. Dans le projet, lancez `npx vuefi dev`. Espace démarre ou arrête le mouvement, la flèche droite avance de 30° et **R** réinitialise la scène. Les deux zones « Inner » et « Outer » sont des groupes SVG cliquables. Le curseur modifie la vitesse et la fraction recalcule la période.

## Canvas 2D

[Manipuler les pixels et les découpes](canvas.md) · [Dessin à main levée](../examples/sketch/App.vue)

```vue
<script setup>
const pad = ref(null)
function mark(e) {
  const c = pad.value.getContext('2d')
  c.fillStyle = '#23745b'
  c.beginPath()
  c.arc(e.offsetX, e.offsetY, 8, 0, Math.PI * 2)
  c.fill()
}
function clear() {
  const c = pad.value.getContext('2d')
  c.clearRect(0, 0, pad.value.width, pad.value.height)
}
</script>
<template>
  <main>
    <p>Cliquez sur le papier.</p>
    <canvas ref="pad" width="360" height="180" @click="mark"/>
    <button @click="clear">Effacer</button>
  </main>
</template>
<style>
canvas { background: #e4f2ee; }
</style>
```

Le canevas possède sa propre mémoire RGBA. Chaque dessin effectué par un gestionnaire persiste jusqu’à son effacement. Pour une scène pilotée par l’état, utilisez `<canvas @draw="paint" />` et `function paint(c) { … }`. Cette forme recommence sur une surface transparente à chaque rendu. Limitez la fonction à des commandes de dessin. Les coordonnées du pointeur sont en pixels de mise en page. Sans redimensionnement CSS ni bordure, elles correspondent à celles du canevas.

| Besoin | Méthodes ou propriétés du contexte 2D |
| --- | --- |
| Rectangles | `fillRect`, `strokeRect` et `clearRect` avec `x, y, largeur, hauteur` |
| Chemins | `beginPath()`, `closePath()`, `moveTo`, `lineTo`, `rect`, `roundRect` avec un à quatre rayons, `arc`, `arcTo`, `ellipse`, `quadraticCurveTo`, `bezierCurveTo` |
| Tracé | `fill()`, `fill('evenodd')`, `stroke()`, `clip()` ou `clip('evenodd')` après un chemin |
| Pinceau | `fillStyle`, `strokeStyle`, `globalAlpha` de 0 à 1, `lineWidth`, `lineCap` parmi `butt round square`, `lineJoin` parmi `round bevel miter`, `miterLimit`, `setLineDash` et `lineDashOffset` |
| Transformation | `translate`, `scale`, `rotate` en radians, `transform` et `setTransform` à six nombres, `resetTransform()`, `save()`, `restore()`, `reset()` |
| Dégradés | `createLinearGradient(x1,y1,x2,y2)`, `createRadialGradient(x1,y1,r1,x2,y2,r2)`, puis `addColorStop(position, couleur)`. 16 points de couleur au maximum. |
| Texte | `fillText(text,x,y)`, `strokeText(text,x,y)`, `measureText(text).width`, `font` comme `'bold 18px Inter'`, `textAlign`, `textBaseline` |
| Images | `drawImage('./photo.png', x, y)`, variante avec largeur et hauteur ou avec rectangle source et rectangle cible. Accepte aussi une référence vers une image chargée, une vidéo ou un autre canevas. |
| Pixels | `createImageData`, `getImageData`, `putImageData`, `globalCompositeOperation`. [Détails](canvas.md). |

Les couleurs littérales acceptent les notations hexadécimales à 3, 4, 6 ou 8 chiffres, les fonctions `rgb`, `rgba`, `hsl`, `hsla` et une [liste de noms](../src/compiler/colors.js). Une valeur réactive de type chaîne doit contenir `#rrggbb`. Les expressions dans les coordonnées de dessin acceptent les décimales, `Math.PI`, `Math.sin`, `Math.cos`, `Math.tan`, `Math.atan2`, `Math.sqrt` et `Math.hypot` à deux arguments. Dans un gestionnaire avec contexte 2D, conservez un résultat décimal intermédiaire dans une constante locale. Les références numériques applicatives restent entières.

La résolution du canevas est statique, de 1 à 2048 pixels par axe, 300 × 150 par défaut. Les surfaces Canvas et SVG partagent un budget de 32 Mio incluant leurs buffers. Un chemin est limité à 2048 sommets après subdivision, avec 16 niveaux de sauvegarde du contexte. Réutilisez un canevas pour plusieurs objets. Il n’existe pas de contexte WebGL.

## SVG

[Masques, découpes et géométrie réactive](svg.md)

```vue
<script setup>
const active = ref(false)
</script>
<template>
  <main>
    <p>Choisissez le disque.</p>
    <svg viewBox="0 0 160 60" width="320" height="120">
      <rect width="160" height="60" rx="8" fill="#192943"/>
      <circle cx="35" cy="30" :r="active ? 22 : 14"
        fill="#75deca" @click="active = !active"/>
      <text x="74" y="35" fill="white" font-size="13">
        {{ active ? 'Actif' : 'Repos' }}
      </text>
    </svg>
  </main>
</template>
```

Les formes sont des surfaces natives tracées par le moteur 2D. Le compilateur transforme les données `d` des chemins en sommets. La [conversion des arcs](https://www.w3.org/TR/SVG2/implnote.html#ArcConversionEndpointToCenter) est effectuée à la compilation. Les clics suivent les pixels couverts, y compris les trous d’une forme. Un contrôle SVG focalisé possède un contour rectangulaire.

- Utilisez `svg`, `g`, `line`, `rect`, `circle`, `ellipse`, `polyline`, `polygon`, `path`, `image` et `text`. Placez les définitions dans `defs`. `use href="#id"` réutilise une forme, un `g` ou un `symbol`. `title` et `desc` sur la racine fournissent l’infobulle et la description.
- `viewBox` et `preserveAspectRatio` règlent la projection. Utilisez `none`, `xMidYMid meet`, `xMidYMid slice` ou `xMinYMin meet`. Les transformations littérales acceptent `translate`, `scale`, `rotate` en degrés, `skewX`, `skewY` et `matrix`.
- `fill`, `stroke`, `stroke-width`, `stroke-linecap`, `fill-opacity`, `stroke-opacity`, `opacity`, `currentColor` et les règles de remplissage `nonzero` et `evenodd` agissent sur les tracés. `stroke-linejoin`, `stroke-miterlimit`, `stroke-dasharray` et `stroke-dashoffset` personnalisent les contours. Les dégradés `linearGradient` et `radialGradient` acceptent les balises `stop`, `gradientTransform` et `spreadMethod`. Voir [les contours et les dégradés](svg.md#contours-et-dégradés).
- Les attributs géométriques simples acceptent les liaisons numériques. Les chemins fixes acceptent `M L H V C S Q T A Z`. Les liaisons de points, tracés et transformations acceptent des gabarits à coordonnées variables, y compris les arcs `A` et `a`. Utilisez `v-if` et `v-for` sur les formes, `clipPath` et `mask` pour limiter les zones visibles. Les filtres SVG et animations SMIL restent indisponibles.
- `<img src="./logo.svg" />` compile un fichier SVG statique autonome. Exportez un SVG simple sans scripts, directives, feuilles de style, déclaration de type de document ni référence à un autre fichier.

## MathML de présentation

Essayez cette [fraction réactive](math.md). Le moteur affiche des formules avec `math`, `mrow`, `mi`, `mn`, `mo`, `ms`, `mtext`, `mfrac`, `msqrt`, `mroot`, `msup`, `msub`, `msubsup`, `mover`, `munder` et `munderover`. Les groupes `mstyle` et les matrices simples `mtable mtr mtd` réutilisent la mise en page native. Les indices et exposants ont un corps réduit. Placez un élément `mrow` autour de plusieurs termes formant un même opérande.

```html
<math>
  <mi>x</mi><mo>=</mo>
  <mfrac><msqrt><mn>{{ n }}</mn></msqrt><mn>2</mn></mfrac>
</math>
```

Les formules présentent des valeurs calculées dans le composant. Le moteur ne résout pas d’équations. Les signes courants et les lettres grecques de base sont fournis, sans composition typographique scientifique complète.

## Cycle de vie

Les gestionnaires peuvent être des fonctions nommées ou des fonctions synchrones en ligne.

| Appel | Quand le gestionnaire s’exécute |
| --- | --- |
| `onMounted(fn)` | Au démarrage, après création de l’arbre et des références. |
| `onUnmounted(fn)` | À la sortie normale du programme ou lors du remplacement de l’instance de prévisualisation. |
| `onFrame((delta, elapsed) => …)` | À chaque image programmée. Les arguments sont des millisecondes. `uefi.elapsedMs` fournit le temps écoulé. |
| `onTick(fn)` | Environ une fois par seconde avec l’horloge du firmware. |
| `setTimeout(fn, 500)` / `setInterval(fn, 500)` | Une fois ou régulièrement. Le délai littéral va de 1 à 86 400 000 ms. Les retards sont regroupés pour laisser la main aux périphériques. |
| `requestAnimationFrame(fn)` | Une fois à la prochaine image. Le rappel reçoit le temps écoulé depuis le début de l’application en millisecondes. |
| `watch(ref, (value, old) => …)` | Sur changement d’une référence, d’un calcul ou d’un getter scalaire. L’option `{ immediate: true }` appelle aussi le gestionnaire à l’initialisation. |

Déclarez les hooks et les minuteries au premier niveau du script. Conservez l’identifiant renvoyé par `setInterval` ou `setTimeout` puis utilisez `clearInterval(timer)` ou `clearTimeout(timer)` selon le cas.

Une demande `requestAnimationFrame` peut aussi partir d’un gestionnaire ou du rappel lui-même. Pour l’annuler, passez son identifiant à `cancelAnimationFrame`. La sortie de la vue annule ses demandes en attente. Consultez les [exemples de boucles de rendu](three.md#un-cube-dans-appvue).

La cadence dépend des temps de calcul et du transfert de l’écran. Un composant masqué demeure instancié. L’exécution signale les cycles réactifs persistants.
