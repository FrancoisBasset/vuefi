# Aligner et replier les contrôles

Une grande rangée de commandes peut dépasser la largeur de l’écran du firmware. `safe center` la centre tant qu’elle tient et laisse le premier élément accessible dès qu’elle déborde. `unsafe center` maintient le centre et répartit le dépassement sur les deux côtés.

## Un nuancier interactif

Collez le composant dans `App.vue`. Les cinq bandes de 112 pixels débordent de leur fenêtre de 448 pixels. Essayez **C** pour déplacer le cadrage d’une demi-bande, **R** pour retourner la grille qui indique le sens de lecture et **D** pour replier le détail de la palette.

```vue
<script setup>
const centre = ref(false)
const retour = ref(false)
const pli = ref(false)
</script>
<template>
  <main @keydown.c="centre = !centre" @keydown.r="retour = !retour"
        @keydown.d="pli = !pli">
    <article id="palette" :class="{ centre, retour, pli }">
      <header>
        <h1>Couleurs de la côte</h1>
        <p>{{ centre ? 'Centre fixe' : 'Début protégé' }}</p>
      </header>
      <section id="strip">
        <p id="a">01</p><p id="b">02</p><p id="c">03</p>
        <p id="d">04</p><p id="e">05</p>
      </section>
      <aside>
        <p id="first">Départ</p><p>Milieu</p><p id="last">Arrivée</p>
      </aside>
      <nav id="row">
        <button id="crop" @click="centre = !centre">C · Cadrage</button>
        <p id="info">5 teintes</p>
        <button id="order" @click="retour = !retour">R · Sens</button>
      </nav>
      <button id="toggle" @click="pli = !pli">
        {{ pli ? 'D · Afficher le détail' : 'D · Masquer le détail' }}
      </button>
    </article>
  </main>
</template>
<style>
main {
  background: #e7e5df; color: #172936;
  align-items: center; justify-content: center;
}
article { background: white; width: 496px; padding: 24px; gap: 14px; }
header { display: flex; align-items: baseline; justify-content: space-between; }
h1 { font-size: 24px; }
section {
  display: flex; width: 448px; overflow: hidden;
  justify-content: safe center;
}
.centre section { justify-content: unsafe center; }
section p { flex: none; width: 112px; height: 110px; text-align: center; }
#a { background: #16364d; color: white; }
#b { background: #34868a; color: white; }
#c { background: #92cdc0; }
#d { background: #f7ce87; }
#e { background: #f39469; }
.centre #a { text-align: right; padding-right: 18px; }
.centre #e { text-align: left; padding-left: 18px; }
aside {
  display: grid; grid-template-columns: repeat(3, 1fr);
  place-items: center start;
}
aside p:nth-child(2) { justify-self: center; }
aside p:last-child { justify-self: end; }
.retour aside { direction: rtl; }
nav { display: flex; align-items: center; gap: 8px; }
button { padding: 10px 14px; border: 0; background: #e8edee; }
nav button { flex: 1; }
#info { height: 60px; padding: 18px 8px; }
.pli #info { visibility: collapse; }
#toggle { background: #16364d; color: white; width: 100%; }
</style>
```

Le nuancier conserve la première bande entière au départ. En mode centré, il montre la moitié de la première et de la dernière. En repliant le détail, les deux boutons voisins grandissent et le bouton du dessous reste à la même hauteur.

## Choisir une origine

| Valeur | Point de repère |
| --- | --- |
| `start`, `end` | Le sens de lecture du parent sur l’axe courant. |
| `flex-start`, `flex-end` | L’axe flex, en tenant compte de `row-reverse`, `column-reverse` et `wrap-reverse`. |
| `self-start`, `self-end` | Le sens de lecture propre à l’élément. Pour `align-items`, `align-self`, `justify-items` ou `justify-self`. |
| `left`, `right` | Le côté physique pour les propriétés `justify-*`. Dans une colonne flex, ces deux valeurs utilisent le début logique. |
| `safe`, `unsafe` | Devant une position, par exemple `align-self: safe end` ou `place-items: safe center unsafe end`. Une distribution comme `space-between` n’accepte pas ce préfixe. |

Dans une [grille](grid.md), la première colonne se trouve à droite avec `direction: rtl`. La numérotation des lignes de grille, les cellules étendues et le placement automatique suivent cet ordre. `direction` accepte `ltr` et `rtl`. Une règle de style locale a priorité sur `dir`. Pour détecter le sens d’un texte, utilisez [`dir="auto"`](documents.md#sens-de-lecture). Le sens de lecture ne change ni l’ordre des nœuds du template ni celui des arrêts au clavier.

## Replier sans décaler la ligne

- `visibility: hidden` masque la boîte et conserve sa place.
- `display: none` ou `v-show="false"` libère tout l’espace occupé.
- Dans un parent `display: flex` ou `inline-flex`, `visibility: collapse` retire la boîte, ses marges et son intervalle sur l’axe principal. Une première mesure donne la taille transversale de chaque ligne. Une seconde répartit les éléments visibles en conservant le minimum transversal de la ligne d’origine pour le repli. Avec plusieurs lignes, la nouvelle répartition peut modifier la hauteur totale.

Hors des rangées et colonnes flex, `collapse` est traité comme `hidden`. Pour retirer une ligne de tableau, utilisez `v-if`. Les axes restent horizontaux et verticaux. L’alignement sans préfixe conserve la protection historique de VueFI contre les décalages négatifs. Pour dépasser volontairement le bord initial, utilisez `unsafe`. Voir les [positions d’alignement CSS](https://www.w3.org/TR/css-align-3/#positional-values), le [repli en Flexbox](https://www.w3.org/TR/css-flexbox-1/#visibility-collapse) et les [tailles intrinsèques](flex.md).
