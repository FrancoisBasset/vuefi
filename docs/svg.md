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

Les tracés réactifs comprennent `M L H V C S Q T Z` et les variantes relatives. Les arcs `A` et `a` sont disponibles dans les tracés fixes. Les transformations liées acceptent `translate`, `rotate`, `scale` et `matrix`. Les variantes fixes comprennent également les inclinaisons. Une chaîne arbitraire chargée à l’exécution ne peut pas définir de nouvelles commandes.

Pour un dessin provenant d’un fichier, utilisez `<img src="./logo.svg" />` avec une illustration autonome. Son rendu est mis en cache et une référence peut être employée dans [drawImage](canvas.md). Voir les [formes et les attributs reconnus](graphics.md#svg), le [laboratoire orbital](../examples/orbits/App.vue) et [l’application de dessin](../examples/sketch/App.vue).
