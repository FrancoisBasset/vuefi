# Fusionner les cellules d’un tableau

`colspan="2"` réunit deux colonnes. `rowspan="2"` réunit deux lignes. Quand le nombre de lignes dépend d’une condition ou d’une boucle, utilisez `rowspan="0"` pour couvrir toutes les lignes restantes du groupe.

## Un planning de prises de vue

Copiez ce composant dans `App.vue`. Validez le premier bouton avec **Entrée** pour ajouter une prise. Le libellé du matin s’étend et celui du soir reste aligné. Passez au deuxième bouton avec **Tab** puis validez. Les deux bordures entre les cellules deviennent indépendantes et la légende remonte.

```vue
<script setup>
const extra = ref(false)
const gaps = ref(false)
</script>
<template>
  <main>
    <article id="plan">
      <h1>Prises de vue</h1>
      <nav>
        <button autofocus @click="extra = !extra">{{ extra ? 'Retirer' : 'Ajouter' }}</button>
        <button @click="gaps = !gaps">{{ gaps ? 'Fusionner' : 'Séparer' }}</button>
      </nav>
      <table id="board" :class="{ gaps }">
        <caption id="caption">{{ extra ? 4 : 3 }} prises prévues</caption>
        <colgroup><col width="112"/><col/><col width="112"/></colgroup>
        <thead>
          <tr><th>Session</th><th colspan="2">Lieu et heure</th></tr>
        </thead>
        <tbody>
          <tr><th rowspan="0" id="am">Matin</th><td>Port</td><td>06 h 15</td></tr>
          <tr><td>Phare</td><td>07 h 30</td></tr>
          <tr v-if="extra"><td id="bay">Baie</td><td>09 h 00</td></tr>
        </tbody>
        <tbody>
          <tr><th id="pm">Soir</th><td>Dune</td><td>18 h 45</td></tr>
        </tbody>
      </table>
    </article>
  </main>
</template>
<style>
main { padding: 20px; background: #e8eef4; color: #172f46; }
article { width: 440px; max-width: 100%; gap: 14px; }
nav { display: flex; gap: 10px; }
button { padding: 8px 18px; border: 0; background: white; border-radius: 6px; }
table { width: 100%; table-layout: fixed; caption-side: bottom;
  border-collapse: collapse; border-spacing: 6px 4px; }
.gaps { border-collapse: separate; caption-side: top; }
th, td { height: 42px; padding: 8px; border: 1px solid #809ab0; background: white; }
thead th { background: #234465; color: white; border-bottom: 3px solid #234465; }
tbody th { background: #d7eee7; color: #125447; border-right: 3px solid #247a66; }
td:last-child { text-align: center; }
caption { color: #284c61; text-align: left; }
</style>
```

Le premier `tbody` définit la portée de la cellule « Matin ». Si vous supprimez la séparation entre les deux groupes, cette cellule couvre également la ligne du soir et décale les cellules qui la suivent.

## Choisir une stratégie de largeur

- `table-layout: auto` mesure les cellules après mise à jour des données. VueFI réserve la place des colonnes explicites et tient compte du minimum nécessaire aux contenus longs. Les colonnes libres reçoivent une part égale quand c’est possible.
- `table-layout: fixed` utilise les largeurs des `col` puis les largeurs de la première ligne visible. Une première cellule fusionnée partage la largeur qu’elle demande entre les colonnes libres qu’elle couvre. Les lignes suivantes peuvent ajouter des colonnes, mais leurs contenus ne modifient plus la répartition des largeurs.
- La largeur de la table reste celle accordée par la mise en page. Si elle est trop petite, le moteur réduit les colonnes proportionnellement après avoir préservé les minimums autant que possible. Pour garder une table large sur un écran étroit, utilisez un [cadre défilant](table.md).

## Un seul trait entre deux cellules

En mode `collapse`, VueFI supprime les intervalles et partage le trait entre les cellules adjacentes. Chaque segment d’une cellule fusionnée tient compte du voisin correspondant. `hidden` supprime le trait, même si le voisin demande une bordure. Sinon, le trait le plus large gagne. À égalité, la priorité va à `double`, puis `solid`, `dashed` et `dotted`. La cellule du haut ou de gauche départage les couleurs.

Les règles sont adaptées du [modèle de bordures CSS](https://www.w3.org/TR/CSS22/tables.html#border-conflict-resolution). Seules les bordures des cellules participent au choix. Le cadre du tableau, les colonnes et les groupes gardent leur propre peinture. Les angles des traits fusionnés sont droits. Sur un nombre impair de pixels, la cellule située à droite ou en dessous reçoit le pixel supplémentaire.

Avec `border-collapse: separate`, chaque cellule garde ses traits. `border-spacing` fixe l’intervalle entre deux colonnes puis entre deux lignes. `empty-cells: hide` masque le fond et la bordure des cellules vides, en conservant leur place. `empty-cells: show` les rétablit.
