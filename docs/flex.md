# Composer une rangée ou une colonne

Une barre d’outils peut changer de taille après une saisie, un changement de langue ou l’ajout d’un bouton. Avec `display: flex`, le conteneur répartit l’espace disponible après mesure des libellés, des marges et des intervalles. Avec `display: inline-flex`, il demande seulement la largeur de son contenu dans un parent ordinaire.

## Un panneau de départs

Collez ce composant dans `App.vue`. Appuyez sur **C** pour réduire la largeur disponible, puis sur **R** pour inverser le sens du trajet. Choisissez une destination à la souris ou avec Tab et Entrée. L’ordre de navigation suit celui du template.

```vue
<script setup>
const reverse = ref(false)
const compact = ref(false)
const choice = ref('')
</script>
<template>
  <main @keydown.r="reverse = !reverse" @keydown.c="compact = !compact">
    <article id="station" :class="{ compact }">
      <header>
        <h1>Départs</h1>
        <span>{{ compact ? '2 lignes' : '1 ligne' }}</span>
      </header>
      <section id="gates" :class="{ reverse }">
        <button id="bay" @click="choice = 'Baie'">Baie</button>
        <button id="lake" @click="choice = 'Grand Lac'">Grand Lac</button>
        <button id="cape" @click="choice = 'Cap'">Cap</button>
      </section>
      <output>{{ choice ? 'Trajet ' + choice : 'Choisissez un trajet' }}</output>
      <footer>
        <button @click="reverse = !reverse">Inverser (R)</button>
        <button @click="compact = !compact">Largeur (C)</button>
      </footer>
    </article>
  </main>
</template>
<style>
main { padding: 20px; color: #172f46; }
article { width: 496px; max-width: 100%; gap: 14px; }
.compact { width: 320px; }
header { display: flex; align-items: last baseline; }
span { margin-left: auto; width: max-content; }
section { display: flex; flex-wrap: wrap; gap: 8px; height: 112px; }
.reverse { flex-direction: row-reverse; }
button { padding: 8px 12px; border-radius: 6px; }
section button { flex: 1 1 132px; min-width: min-content;
  background: #186251; color: white; border: 0; }
output { width: fit-content; padding: 6px 10px; background: #e4f2ee; }
footer { display: inline-flex; gap: 8px; }
footer button { flex: 0 0 content; }
</style>
```

Le panneau initial fait 496 px pour trois boutons. Chaque bouton demande 132 px et les deux intervalles prennent 16 px. Les 84 px restants donnent 28 px de plus à chacun. Dans la variante à 320 px, deux boutons se partagent la première ligne et le troisième occupe la seconde. Chaque ligne a 52 px de hauteur après retrait de l’intervalle vertical.

## Quel réglage choisir

| Besoin | Règle |
| --- | --- |
| Conserver la taille demandée | `flex: none` |
| Partager le reste à parts égales | `flex: 1` |
| Donner deux fois plus de poids au second élément | `flex: 2` sur cet élément, `flex: 1` sur les autres |
| Partir d’une largeur de 180 px | `flex: 1 1 180px` |
| Partir du contenu même si une largeur est indiquée | `flex-basis: content` |
| Garder une action au bord de la rangée | `margin-left: auto` dans le sens usuel |
| Préserver le mot le plus large | `min-width: min-content` |
| Demander toute la largeur du texte sans retour automatique | `width: max-content` |
| Limiter la largeur du libellé à la place disponible | `width: fit-content` |
| Permettre une réduction en dessous du plus long mot | `min-width: 0` puis `overflow: hidden; white-space: nowrap; text-overflow: ellipsis` pour une ellipse |

## Répartition

Le [calcul de la base](https://www.w3.org/TR/css-flexbox-1/#resolve-flexible-lengths) précède l’application des minima et maxima. En cas de manque de place, le poids de réduction tient compte de la taille initiale. Un élément qui atteint une limite cesse de participer à la répartition suivante. Deux éléments de 200 px dans une rangée de 180 px se réduisent ainsi à 90 px chacun, même si le premier a `max-width: 100px`.

Dans une rangée flex, la largeur minimale automatique garde la place du plus long mot, dans la limite de la largeur déclarée. Un conteneur défilant, `overflow: hidden` ou une limite explicite de zéro permettent de descendre plus bas. En colonne, le même principe utilise la hauteur après retour à la ligne. Les enfants en pourcentage prennent en compte la taille finale de la boîte étirée.

`align-items: first baseline` et `last baseline` alignent la première ou la dernière ligne des libellés. `start` et `end` suivent le sens du texte. `flex-start` et `flex-end` suivent la direction des axes flex, y compris avec `row-reverse`, `column-reverse` et `wrap-reverse`. Pour changer le sens d’une rangée, utilisez aussi `dir="rtl"`.

Pour maintenir la hauteur d’une barre quand un élément disparaît, essayez [le repli et les alignements du nuancier](alignment.md). Le préfixe `safe` permet de protéger le début d’une rangée trop large tout en la centrant sur les grands écrans.

## Limites du modèle

VueFI calcule les [tailles intrinsèques](https://www.w3.org/TR/css-sizing-3/#intrinsic-sizes) selon des axes horizontaux et verticaux fixes. Les mots sont délimités par les espaces et les sauts de ligne. Pour les contenus composés, la mesure minimale combine les mesures des enfants. Les tableaux et les grilles utilisent leurs propres étapes de placement. Les descendants qui dépendent par pourcentage d’une taille parentale elle-même indéfinie ne sont pas résolus par itérations jusqu’à convergence. Le mot-clé `fit-content` utilise la place disponible. [La fonction `fit-content(10em)`](sizing.md) remplace cet espace par une longueur. Les changements entre tailles intrinsèques sont discrets.

[Guide CSS](styles.md) · [Grilles](grid.md) · [Tableaux](table.md)
