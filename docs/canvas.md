# Dessiner sur un Canvas

Créez un projet avec `npx vuefi new carnet -t sketch`. [Ink & paper](../examples/sketch/App.vue) propose un pinceau, des traits, des rectangles, des ellipses, une gomme, une palette et un mélangeur de couleur. Gardez le bouton gauche enfoncé en déplaçant la souris. **B** revient au pinceau, **E** choisit la gomme et **Ctrl Z** échange le dernier dessin avec sa sauvegarde. Tout reste dans la session.

## Modifier les couleurs d’une image

Copiez ce composant dans `App.vue`. Le disque résulte d’une découpe. Chaque pression sur **Inverser** lit les pixels, modifie le rouge et le bleu et réécrit la zone.

```vue
<script setup>
const pad = ref(null)
const c = pad.value.getContext('2d')

onMounted(() => {
  c.save()
  c.beginPath()
  c.arc(60, 60, 54, 0, Math.PI * 2)
  c.clip()
  c.fillStyle = '#2c9890'
  c.fillRect(0, 0, 120, 120)
  c.fillStyle = '#ffdb69'
  c.fillRect(0, 70, 120, 32)
  c.restore()
})

function invert() {
  const block = c.getImageData(0, 0, 120, 120)
  const rgba = block.data
  for (let i = 0; i < rgba.length; i += 4) {
    rgba[i] = 255 - rgba[i]
    rgba[i + 2] = 255 - rgba[i + 2]
  }
  c.putImageData(block, 0, 0)
}
</script>
<template>
  <main>
    <canvas ref="pad" width="120" height="120" />
    <button @click="invert">Inverser</button>
  </main>
</template>
<style>
main { padding: 18px; gap: 12px; }
</style>
```

## Deux façons de dessiner

Pour conserver les traits, utilisez une référence et `getContext('2d')`. Pour recalculer une scène à partir des données, utilisez `<canvas @draw="paint" />` et `function paint(c)`. La seconde forme repart d’une surface transparente à chaque rendu. Placez les mutations d’état dans les événements et les [minuteries](graphics.md#cycle-de-vie).

La surface possède des dimensions fixes. Pour suivre un geste, utilisez `@pointerdown`, `@pointermove`, `@pointerup` et `@pointercancel`. Les coordonnées `$event.offsetX` et `$event.offsetY` sont exprimées par rapport à la boîte affichée. Pour un dessin précis, évitez les bordures, le padding et le redimensionnement CSS sur le canevas lui-même.

## Pixels et composition

- `createImageData(w,h)` crée une zone transparente. `getImageData(x,y,w,h)` lit des pixels du canevas et remplit la partie hors limites de noir transparent. La largeur et la hauteur sont des entiers littéraux de 1 à 2 048 ou les dimensions de la surface. Les positions peuvent dépendre de l’état.
- Déclarez une poignée par `const`. `block.width`, `block.height` et `block.data.length` sont en lecture seule. Les octets de `block.data` se suivent ligne par ligne dans l’ordre rouge, vert, bleu, alpha. Toute écriture reste comprise entre 0 et 255. Un indice hors limites provoque un diagnostic.
- `putImageData(block,x,y)` copie les octets, sans tenir compte de la matrice, du masque ni de l’opacité. La variante `putImageData(block,x,y,dx,dy,dw,dh)` limite la copie à un rectangle du bloc. Ces opérations suivent le principe de [manipulation directe des pixels](https://html.spec.whatwg.org/multipage/canvas.html#pixel-manipulation). Les blocs ont une taille statique et les boucles applicatives sont [bornées](reactivity.md#fonctions-et-chaînes).
- `drawImage` accepte un chemin local, une référence vers une image chargée, une vidéo ou un autre canevas. Avec `c.drawImage(player.value,0,0,160,90)`, vous obtenez l’image décodée à l’instant courant, sans commandes ni sous-titres. La vidéo doit déjà être montée. La copie de la surface dans elle-même se fait par `getImageData` puis `putImageData`.
- `clip()` utilise la règle de remplissage non nulle. `clip('evenodd')` garde les zones où le nombre de contours est impair. Les découpes se cumulent jusqu’à `restore()`. Une surface utilisant `clip` réserve cinq octets supplémentaires par pixel et peut conserver quatre niveaux de découpe complexe. La pile générale de `save()` accepte seize niveaux.
- `globalCompositeOperation` accepte `source-over` pour peindre au premier plan, `destination-out` pour effacer et `destination-over` pour peindre derrière les pixels déjà présents.

La limite globale de dessin est de 32 Mio pour les surfaces, blocs, zones de clic et masques déclarés. Consultez la [référence des tracés, dégradés, textes et transformations](graphics.md#canvas-2d) ou [les formes SVG](svg.md) pour le dessin déclaratif.

## Contours et lumière

Le [modèle de dessin 2D](https://html.spec.whatwg.org/multipage/canvas.html) exprime les coordonnées dans l’espace courant. Les [orbites](../examples/orbits/App.vue) combinent une lumière décentrée et un décalage animé des pointillés.

- `arcTo(x1, y1, x2, y2, rayon)` rejoint deux segments avec un arc tangent. Commencez par `moveTo`. Un rayon nul ou des points alignés produisent un raccord droit jusqu’au premier point de contrôle. Le second point fixe la direction de sortie.
- `roundRect(x, y, largeur, hauteur, rayons)` accepte un nombre, une paire `{ x: 12, y: 8 }` ou un tableau de une à quatre valeurs. Avec quatre entrées, partez du coin supérieur gauche et suivez le sens horaire. Une largeur négative inverse l’axe horizontal. Le moteur réduit les rayons qui se chevaucheraient.
- `setLineDash([12, 6])` alterne douze unités visibles et six vides. `lineDashOffset` décale le motif. `setLineDash([])` restaure le trait continu. Les valeurs sont enregistrées par `save()`. Les longueurs et les rayons doivent être positifs ou nuls.
- `lineJoin` accepte `round`, `bevel` et `miter`. `miterLimit` limite les pointes des angles aigus. Les portions qui se chevauchent pendant un même `stroke()` reçoivent une seule couche de couleur.
- `createRadialGradient(x0, y0, r0, x1, y1, r1)` interpole entre deux cercles. Un point atteint par plusieurs cercles prend la dernière couleur dans le sens du dégradé. Les points hors du cône restent transparents. Des cercles identiques ne peignent aucun pixel.
- Pour conserver une fraction dans un calcul de dessin, utilisez une constante locale telle que `const phase = angle.value * Math.PI / 180` après avoir obtenu le contexte. Les coordonnées peuvent employer `Math.sin(phase)`, `Math.cos(phase)`, `Math.tan(phase)`, `Math.atan2(y, x)`, `Math.hypot(x, y)` et `Math.sqrt(n)`. Un résultat fractionnaire reste réservé au dessin. L’arithmétique habituelle du script, notamment une division entre deux entiers stockée dans une variable, reste entière.
