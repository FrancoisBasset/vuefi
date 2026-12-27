# Composer une grille

Un tableau présente des données reliées par lignes et colonnes. Une grille CSS dispose des composants indépendants dans des zones de l’écran. Les deux utilisent les dimensions de l’application, en pixels logiques du framebuffer.

Une grille en `direction: rtl` commence à droite. Les pistes et les cellules couvrant plusieurs colonnes sont retournées ensemble. Le [nuancier interactif](alignment.md) montre comment le vérifier sur un écran UEFI.

Pour rattacher un repère à une zone sans occuper de cellule, essayez [le lecteur à trois chapitres](position.md).

## Déplacer un panneau

Copiez ce composant dans `App.vue` puis lancez `npx vuefi dev`. Le bouton échange la carte et les commandes. Le focus reste sur le bouton quand la vue change. Sur une fenêtre étroite, les actions passent au-dessus de la carte.

```vue
<script setup>
const right = ref(false)
const count = ref(3)
</script>

<template>
  <main :class="{ flipped: right }">
    <h3>Itinéraire</h3>
    <aside>
      <button @click="right = !right">Inverser</button>
      <button @click="count = count === 3 ? 5 : 3">Étapes</button>
    </aside>
    <section>
      <p v-for="i in count" :key="i">Étape {{ i }}</p>
    </section>
    <footer>{{ count }} étapes</footer>
  </main>
</template>

<style>
main {
  display: grid;
  padding: 16px;
  gap: 12px;
  grid-template-areas: "titre titre" "actions carte" "actions note";
  grid-template-rows: 40px 1fr 44px;
  grid-template-columns: minmax(160px, 1fr) 3fr;
  background: #e8eef4;
  color: #142638;
}
.flipped {
  grid-template-areas: "titre titre" "carte actions" "note actions";
  grid-template-columns: 3fr minmax(160px, 1fr);
}
h3 { grid-area: titre; }
aside { grid-area: actions; background: #203850; padding: 12px; gap: 12px; }
button { width: 100%; padding: 10px; background: white; border: 0; border-radius: 6px; }
button:focus { outline-color: #54ceb8; }
section {
  grid-area: carte;
  display: grid;
  gap: 8px;
  grid-template: repeat(3, 1fr) / repeat(2, 1fr);
}
p { background: white; font-size: 20px; text-align: center; }
p:first-child { grid-row: span 2; background: #47bc9c; }
p:last-child { background: #ffd980; }
footer { grid-area: note; background: #cbd9e7; padding: 0 16px; }
@media (max-width: 520px) {
  main, main.flipped {
    grid-template: 32px 76px 1fr 32px / 1fr;
    grid-template-areas: "titre" "actions" "carte" "note";
  }
  aside { display: flex; }
  button { flex: 1; }
  p { font-size: 16px; }
}
</style>
```

## Choisir les pistes

- Les lignes explicites se définissent avec `grid-template-rows`, les colonnes avec `grid-template-columns`. Le raccourci `grid-template` prend les lignes, une barre oblique puis les colonnes. Comme il efface les zones nommées, déclarez les zones après le raccourci.
- `repeat(2, 80px 1fr)` duplique deux fois le couple. `minmax(160px, 1fr)` garantit 160 px puis participe à la distribution de l’espace restant. Les poids vont de 0,001 à 999. Quand une piste atteint son minimum, les autres se partagent le reste.
- Une [piste adaptée au texte](sizing.md) utilise `min-content`, `max-content` ou `fit-content(132px)`.
- Les poids en `fr` qui totalisent moins de `1fr` laissent de l’espace pour l’alignement. Par exemple, deux pistes de `0.25fr` occupent ensemble la moitié du reste, après les pistes fixes et les intervalles. Voir [le calcul des fractions](https://www.w3.org/TR/css-grid-2/#fr-unit).
- Une piste accepte `px`, `rem`, `em`, `vw`, `vh`, un pourcentage ou `auto`. Pour pouvoir répartir la hauteur en `fr`, donnez une hauteur au parent ou utilisez la racine. Sans hauteur définie, les rangées flexibles prennent leur taille du contenu. Une image ou une ligne de texte peut imposer une taille minimale. Les pourcentages se rapportent à l’espace intérieur avant retrait des espaces entre pistes.
- Pour une galerie responsive, utilisez `grid-template-columns: repeat(auto-fit, minmax(140px, 1fr))`. `auto-fill` préserve également les emplacements vides. Ces deux variantes occupent toute la liste des colonnes et demandent un minimum positif en pixels ou en `rem`.
- Les pistes implicites prennent les valeurs successives de `grid-auto-rows` ou `grid-auto-columns` en boucle. Sans indication, les colonnes implicites partagent la largeur et la hauteur des rangées implicites dépend du contenu.

## Placer les enfants

La première ligne de chaque axe porte le numéro 1. `grid-column: 2 / -1` commence sur la deuxième ligne verticale et va jusqu’au bord de la dernière colonne explicite. `grid-row: 3 / span 2` occupe deux rangées à partir de la troisième. Le raccourci `grid-area: 2 / 1 / 4 / 3` donne le début vertical, le début horizontal puis les deux fins. Un numéro peut venir d’une référence avec `:style="{ gridColumn: col }"`.

Pour nommer une zone, répétez son nom sur les cases du rectangle qu’elle occupe. Chaque ligne entre guillemets doit avoir le même nombre de cases. Un point sert d’emplacement vide. Utilisez des noms ASCII simples, sans distinction entre majuscules et minuscules. Une zone absente de la grille du parent donne un diagnostic à l’exécution.

Les enfants placés explicitement réservent leurs cases en premier. Ils peuvent se superposer, avec `z-index` pour contrôler la superposition. Les enfants suivants avancent par ligne (`grid-auto-flow: row`) ou par colonne (`column`). Ajoutez `dense` pour réutiliser les espaces libres entre les éléments qui occupent plusieurs cases. Cet ordre visuel laisse intact l’ordre de tabulation du template.

`place-items: center end` centre verticalement chaque enfant et le cale à droite dans sa cellule. `place-self` fait la même chose pour un enfant. `place-content` distribue les pistes dans le conteneur.

## Limites

Le moteur accepte 32 pistes explicites par axe, 32 colonnes et 512 rangées au total, dans la limite de 512 éléments du document. Il ne crée pas de pistes implicites avant le début de la grille. Les noms de lignes entre crochets, `subgrid` et les cascades d’éléments façon mosaïque ne sont pas disponibles. Le calcul du contenu naturel et de ses contraintes est simplifié. Préférez des rangées de tailles définies pour les grilles imbriquées qui doivent remplir la hauteur du parent.
