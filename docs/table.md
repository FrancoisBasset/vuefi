# Tableau défilant

Placez le `table` dans une boîte de taille limitée. Le tableau définit ses colonnes et la boîte détermine ce qui est visible. L’exemple ci-dessous utilise des données fictives pour tester le défilement. Les numéros de volumes réels sont décrits dans le [guide UEFI](uefi.md).

## Garder les titres visibles

Copiez ce composant dans `App.vue`. Cliquez sur **Fin** ou faites glisser les barres jusqu’au dernier disque. Pour atteindre le même bouton au clavier, utilisez Tab puis Entrée. Les deux titres correspondant au bouton restent visibles.

```vue
<script setup>
const panel = ref(null)
const x = ref(0)
const y = ref(0)
const selected = ref(0)
function last() {
  panel.value.scrollTo(panel.value.scrollWidth, panel.value.scrollHeight)
}
</script>

<template>
  <main>
    <nav>
      <button @click="last">Fin</button>
      <button @click="panel.scrollTo(0, 0)">Début</button>
      <button @click="panel.scrollBy(40, 20)">Avancer</button>
    </nav>
    <section ref="panel" @scroll="x = $event.target.scrollLeft; y = $event.target.scrollTop">
      <table>
        <colgroup><col width="120" /><col span="3" /></colgroup>
        <thead>
          <tr><th>Disque</th><th>Bloc</th><th>Capacité</th><th>Action</th></tr>
        </thead>
        <tbody>
          <tr v-for="i in 8" :key="i">
            <th>FS{{ i }}</th>
            <td>512 o</td>
            <td>{{ i * 4 }} Gio</td>
            <td><button @click="selected = i">Ouvrir {{ i }}</button></td>
          </tr>
        </tbody>
      </table>
    </section>
    <output>Position {{ x }}, {{ y }} · Disque {{ selected }}</output>
  </main>
</template>

<style>
main { padding: 16px; gap: 16px; background: #e8eef4; color: #142638; }
nav { display: flex; gap: 8px; }
button { padding: 6px 8px; background: white; border: 0; border-radius: 6px; }
button:focus { outline-color: #145447; }
section { width: 360px; max-width: 100%; height: 180px; overflow: auto; }
table { width: 720px; background: white; border-spacing: 0; }
td, th { height: 40px; padding: 0; text-align: center; white-space: nowrap; }
td { background: #f3f6f9; border-bottom: 1px dashed #b6cbd9; }
td button { height: 40px; width: 100%; background: #cee3ef; }
thead { position: sticky; top: 0; background: #203850; color: white; }
th:first-child { position: sticky; left: 0; background: #c3ded8; color: #153129; }
thead th:first-child { background: #226356; color: white; }
</style>
```

## Définir les colonnes

- `caption` fournit le titre du tableau. Utilisez `thead`, `tbody` et `tfoot` dans l’ordre souhaité. Chaque `tr` porte des cellules `th` ou `td`. Les attributs `colspan` et `rowspan` étendent les cellules voisines. Un `rowspan` s’arrête à la fin de son groupe de lignes.
- Les largeurs des `col` ou des cellules simples sont réservées en premier. Les colonnes automatiques partagent le reste. Quand toutes les colonnes ont une largeur donnée, leur somme est ramenée à la largeur du tableau. Fixez la largeur du tableau pour que les colonnes puissent dépasser le cadre.
- `border-spacing: 6px 4px` laisse six pixels entre les colonnes et quatre entre les lignes. `border-collapse: collapse` supprime l’espace. Les traits voisins gardent chacun leur couleur et leur épaisseur. Pour un seul trait, appliquez par exemple `border-bottom` à une seule rangée.
- Utilisez `text-align` et `vertical-align` pour les contenus. Chaque application dispose de 512 éléments, dont les cellules, et chaque tableau de 64 colonnes. Pour une longue liste, changez de page dans le composant.

## Contrôler le défilement

| Action | Résultat |
| --- | --- |
| Molette | La boîte sous le pointeur défile de 48 pixels par cran. Une boîte avec un seul défilement horizontal utilise la molette pour cet axe. Au bord, le mouvement passe à l’ancêtre suivant. |
| Glissement de la barre | Déplacez le curseur de la barre, même en dehors de la boîte. Un clic sur la piste rapproche le curseur du point choisi. |
| Début, Fin et Page précédente ou suivante | Déplacement vertical dans la boîte du contrôle actif, sauf si le contrôle lui-même utilise la touche. Maj sélectionne l’axe horizontal si le firmware transmet le modificateur. |
| Maj + molette, geste horizontal | Dans l’aperçu, vise l’axe horizontal. Les événements `wheel` fournissent `deltaX` et `deltaY` en crans. Le firmware peut se limiter à une molette verticale. |
| Tab et `scrollIntoView()` | Rend le contrôle visible dans les cadres imbriqués. Le focus initial n’entraîne aucun déplacement automatique. |

Les valeurs `overflow: auto` et `scroll` affichent les barres quand le contenu dépasse la boîte. `hidden` masque les barres, avec accès par code. `clip` bloque également le défilement par code. `visible` laisse dépasser les enfants. `overflow: auto hidden` agit sur l’axe horizontal puis vertical. Les barres se superposent au contenu. Le découpage est rectangulaire.

## Références et événements

Une référence d’élément lit la dernière disposition calculée. Lisez-la dans `onMounted` ou dans un gestionnaire. `clientWidth` et `clientHeight` donnent la largeur et la hauteur de la boîte, bordures incluses. `scrollWidth` et `scrollHeight` comprennent le contenu hors cadre. Ces mesures concernent les enfants du flux ordinaire, avant transformations.

`scrollTo(x, y)` et `scroll(x, y)` vont à une position en pixels. `scrollBy(dx, dy)` applique un déplacement relatif. On peut aussi écrire `panel.value.scrollLeft += 80` ou `panel.value.scrollTop = 0`. Les commandes sont appliquées après mise à jour de la vue. La position reste dans les bornes, même si du contenu disparaît.

Le gestionnaire `@scroll` reçoit la position finale sur `$event.target`. Reprenez-la dans une `ref` pour la réafficher. Les changements simultanés des deux axes sont regroupés. Si plusieurs panneaux partagent un gestionnaire, `$event.currentTarget` désigne le panneau qui porte l’écouteur.
