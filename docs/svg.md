# Dessiner des formes SVG

Une balise `svg` suffit pour afficher des formes au démarrage. Aucun lecteur XML ne tourne sur la machine cible. VueFI prépare les sommets et les opérations de dessin pendant la compilation, puis le moteur natif évalue les coordonnées liées à l’état.

## Sélectionner la forme visible

Cliquez dans l’anneau puis au centre. Le centre transparent laisse voir le disque du fond et lui transmet le clic. Le curseur agrandit ou réduit le trou.

```vue
<script setup>
const r = ref(28)
const picked = ref('Cliquez dans la cible')
</script>
<template>
  <main>
    <svg width="240" height="200" viewBox="0 0 240 200">
      <defs>
        <clipPath id="window">
          <circle cx="120" cy="100" r="90" />
        </clipPath>
        <mask id="cut">
          <rect width="240" height="200" fill="white" />
          <circle cx="120" cy="100" :r="r" fill="black" />
        </mask>
      </defs>
      <circle cx="120" cy="100" r="90" fill="#ffbc5a"
        @click="picked = 'Centre'" />
      <g clip-path="url(#window)">
        <rect width="240" height="200" mask="url(#cut)"
          fill="#247a78" @click="picked = 'Anneau'" />
      </g>
    </svg>
    <p>{{ picked }}</p>
    <input type="range" min="10" max="70" v-model="r" />
  </main>
</template>
```

## Références, masques et événements

- Déclarez les formes avec un identifiant unique dans `defs`. `<use href="#id" />` réutilise un symbole ou une forme. Les références restent locales au SVG.
- `clip-path="url(#window)"` utilise la géométrie des formes de `clipPath` indépendamment de leur couleur de remplissage. Les contours ne participent pas au découpage. Utilisez `clip-rule="evenodd"` pour les trous.
- `mask="url(#cut)"` applique la luminance pondérée du masque et son opacité. Une forme blanche révèle la cible, une forme noire la cache. `mask-type="alpha"` utilise uniquement l’opacité. Les principes suivent le [modèle de masquage du W3C](https://www.w3.org/TR/css-masking-1/). VueFI quantifie le résultat sur huit bits et applique la couverture à chaque tracé du groupe.
- `clipPathUnits` et `maskContentUnits` utilisent `userSpaceOnUse`. Sans bornes explicites, la région est celle de la surface. Pour définir `x`, `y`, `width` ou `height`, utilisez `maskUnits="userSpaceOnUse"`. Chaque étage consomme un octet par pixel. Les éléments frères réutilisent leur stockage. La profondeur maximale est de huit étages, région explicite incluse.
- Appliquez des masques successifs à des groupes imbriqués. Un masque ne peut pas appeler un autre masque dans sa définition. Placez les événements sur les formes visibles. La zone active dépend des pixels suffisamment opaques, ce qui facilite la sélection d’un objet situé derrière un trou.

## Géométrie réactive

Les attributs simples acceptent des liaisons numériques. Pour des listes et des tracés, écrivez un gabarit dont seules les coordonnées changent. Vous pouvez aussi sélectionner deux formes littérales par une condition.

```html
<g :transform="`rotate(${angle} 60 60)`">
  <polygon :points="`0,0 ${size},0 0,40`" fill="green" />
  <path :d="`M10 60 h${size} v20 H10 Z`" fill="orange" />
</g>
```

Les tracés réactifs comprennent `M L H V C S Q T A Z` et les variantes relatives. Pour [un arc elliptique](https://www.w3.org/TR/SVG2/implnote.html#ArcConversionEndpointToCenter), utilisez `A rx ry angle grandArc sens x y`. Les rayons et la rotation restent les mêmes en mode relatif, seul le point d’arrivée change. Les deux indicateurs valent 0 ou 1. Les transformations liées acceptent `translate`, `rotate`, `scale`, `skewX`, `skewY` et `matrix`. Une chaîne arbitraire chargée à l’exécution ne peut pas définir de nouvelles commandes.

Pour un dessin provenant d’un fichier, utilisez `<img src="./logo.svg" />` avec une illustration autonome. Son rendu est mis en cache et une référence peut être employée dans [drawImage](canvas.md). Voir les [formes et les attributs reconnus](graphics.md#svg), le [laboratoire orbital](../examples/orbits/App.vue) et [l’application de dessin](../examples/sketch/App.vue).

## Contours et dégradés

Faites glisser le curseur. Le segment circulaire suit le niveau avec un trait dont le motif mesure deux fois la longueur du cercle. Cliquez sur l’arc du centre pour inverser sa courbure.

```vue
<script setup>
const level = ref(65)
const reverse = ref(false)
</script>
<template>
  <main>
    <svg id="gauge" width="200" height="200">
      <defs>
        <radialGradient id="light" fx="35%" fy="30%" fr="8%">
          <stop offset="0" stop-color="#ffe4ad" />
          <stop offset="1" stop-color="#fa7544" />
        </radialGradient>
      </defs>
      <circle cx="100" cy="100" r="80" stroke="#eeeeee" stroke-width="12" fill="none" />
      <circle cx="100" cy="100" r="80" stroke="#098374" stroke-width="12" fill="none"
        pathLength="100" stroke-dasharray="100 100" :stroke-dashoffset="100 - level"
        transform="rotate(-90 100 100)" />
      <path :d="`M44 100 A56 44 0 0 ${reverse ? 0 : 1} 156 100 Z`"
        fill="url(#light)" @click="reverse = !reverse" />
    </svg>
    <input id="dial" type="range" min="0" max="100" v-model="level" />
    <p>Niveau {{ level }} %</p>
  </main>
</template>
```

- `stroke-dasharray` accepte jusqu’à seize longueurs sans unité. Utilisez `:stroke-dasharray="[longueur, 4]"` ou un gabarit numérique. Le motif commence par une zone visible. Une liste impaire se répète deux fois. `none` ou une suite de zéros rend le trait continu. Chaque sous-chemin repart du même décalage. `stroke-dashoffset` peut être négatif.
- `pathLength` exprime la longueur totale dans les unités de votre choix. Sa valeur doit être positive. Pour un parcours sur cent, une alternance `25 25` dessine un quart puis laisse un quart libre. Seuls les segments visibles réagissent au pointeur. Le calcul utilise la longueur du tracé subdivisé.
- Les [extrémités et jointures SVG](https://www.w3.org/TR/SVG2/painting.html) acceptent `stroke-linecap="butt|square|round"` et `stroke-linejoin="round|bevel|miter"`. Par défaut VueFI arrondit les jointures. Si la pointe dépasse `stroke-miterlimit`, le moteur la biseaute. Utilisez `rx` et `ry` sur un rectangle pour des arrondis elliptiques.
- Les [dégradés SVG](https://www.w3.org/TR/SVG2/pservers.html) prennent leurs coordonnées dans les limites locales de la forme ou dans l’espace de dessin avec `gradientUnits="userSpaceOnUse"`. `gradientTransform` accepte aussi une liaison. `spreadMethod` détermine comment prolonger les couleurs avec `pad`, `repeat` ou `reflect`. Le premier cercle du dégradé radial est défini par `fx`, `fy` et `fr`. Le second utilise `cx`, `cy` et `r`.
- Chaque chemin dispose de 2 048 sommets. Les arcs liés se partagent les sommets disponibles, avec un plafond de 256 segments par arc. Le moteur interrompt le dessin si les pointillés dépassent 16 384 morceaux ou si le travail de couverture dépasse le budget de la surface. Évitez les motifs beaucoup plus petits qu’un pixel.
