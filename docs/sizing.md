# Une grille adaptée au texte

Quelle largeur réserver aux intitulés lorsque les noms sont courts dans une vue, longs dans la suivante ? `fit-content(132px)` permet à une colonne de se replier autour de ses libellés, en gardant la place d’un mot entier. La largeur libérée revient aux pistes flexibles.

## Un carnet de marche

Copiez ce composant dans `App.vue`. Les noms et les distances sont des données d’exemple. La touche **N** abrège les noms des étapes. La touche **L** aligne les kilomètres sur la première ou la dernière ligne de chaque nom. Les deux commandes restent accessibles par clic et avec **Tab** et **Entrée**.

```vue
<script setup>
const court = ref(false)
const fin = ref(false)
</script>
<template>
  <main @keydown.n="court = !court" @keydown.l="fin = !fin">
    <article id="walk" :class="{ fin }">
      <header>
        <h1>Sentier côtier</h1>
        <span id="total">3 étapes · 14,6 km</span>
      </header>
      <section>
        <p id="name">{{ court ? 'Cap' : 'Pointe des Aiguilles' }}</p>
        <strong id="distance">7,2</strong><small id="unit">km</small>
        <p>{{ court ? 'Digue' : 'Digue du port' }}</p>
        <strong>4,3</strong><small>km</small>
        <p>{{ court ? 'Phare' : 'Phare des Roches' }}</p>
        <strong>3,1</strong><small>km</small>
      </section>
      <nav>
        <button id="names" @click="court = !court">
          {{ court ? 'N · Noms complets' : 'N · Abréger les noms' }}
        </button>
        <button id="lines" @click="fin = !fin">
          {{ fin ? 'L · Première ligne' : 'L · Dernière ligne' }}
        </button>
      </nav>
    </article>
  </main>
</template>
<style>
main { align-items: center; justify-content: center; background: #e8eef4; color: #193644; }
article { width: 488px; max-width: 100%; background: white; padding: 24px; gap: 20px; }
header { display: flex; align-items: baseline; justify-content: space-between; }
h1 { font-size: 24px; }
#total { width: fit-content(11em); color: #47656c; font-size: 15px; }
section {
  display: grid; grid-template-columns: fit-content(132px) 1fr max-content;
  align-items: first baseline; gap: 16px 10px;
}
.fin section { align-items: last baseline; }
p { font-size: 18px; line-height: 24px; }
strong {
  text-align: right; color: #006a59; font-size: 32px;
  line-height: 40px; border-bottom: 1px solid #d5e5e3;
}
small { color: #46655e; font-size: 16px; }
nav { display: flex; gap: 8px; }
button { flex: 1; background: #e4f2ee; color: #16544a; border: 0; padding: 12px 4px; }
</style>
```

Au départ, « Pointe des Aiguilles » occupe deux lignes. Avec **L**, le nombre 7,2 descend d’une ligne par rapport au libellé et reste aligné avec son unité. Appuyez sur **N** pour raccourcir les noms. La première colonne mesure alors la largeur du mot le plus long. La dernière garde sa largeur et le nombre conserve son bord droit.

## Choisir une mesure

| Taille | Effet attendu |
| --- | --- |
| `min-content` | Largeur du plus long mot pour un paragraphe ordinaire. Le texte peut passer à la ligne entre deux mots. |
| `max-content` | Largeur du texte sans retour automatique. Les retours explicites restent en place. |
| `fit-content` | Sur un élément, utiliser l’espace disponible entre ces deux limites. |
| `fit-content(11em)` | Utiliser la longueur indiquée entre les deux limites. La largeur augmente au besoin pour un mot insécable. |
| `minmax(min-content, 1fr)` | Dans la grille, réserver la largeur du mot puis partager le reste. Pour permettre une piste encore plus étroite, écrivez `minmax(0, 1fr)`. |

**Sur une boîte**

Les propriétés `width`, `min-width`, `max-width` et `flex-basis` acceptent les mots-clés ou la fonction avec une longueur, y compris `fit-content(calc(50% - 8px))`. Les longueurs respectent `box-sizing`. Quand une hauteur dépend d’un texte, la largeur détermine déjà les retours à la ligne. Les tailles intrinsèques verticales utilisent alors la hauteur composée.

**Dans une grille**

Les pistes explicites ou implicites acceptent `min-content`, `max-content` et `fit-content(longueur)`. Pour la fonction de grille, utilisez une longueur simple, en `px`, `rem`, `em`, `vw`, `vh` ou `%`. Les pourcentages utilisent la dimension intérieure de la grille. Les bornes de `minmax` acceptent les deux mots-clés. La fonction `fit-content()` occupe une piste entière, y compris dans un `repeat` à nombre fixe.

**Alignement**

Dans une rangée flex ou une ligne de grille, `align-items: first baseline` regroupe les premières lignes et `last baseline` les dernières. `align-self` peut changer le groupe d’un seul élément. Les marges verticales automatiques le sortent du groupe. Pour une cellule étendue sur plusieurs lignes, le groupe correspond à la première ou à la dernière ligne couverte.

## Limites

La mesure des mots utilise les espaces et les retours à la ligne. L’alignement utilise les métriques du moteur de texte de VueFI et synthétise un point de référence au bas d’une boîte sans texte. Les tailles circulaires et les tableaux ou grilles imbriqués ne font pas l’objet de passes illimitées. Le moteur ne gère pas les modes d’écriture verticaux.

Voir les règles de [dimensionnement CSS](https://www.w3.org/TR/css-sizing-4/#sizing-values), de [dimensionnement des pistes](https://www.w3.org/TR/css-grid-2/#track-sizes) et d’[alignement sur une ligne de base](https://www.w3.org/TR/css-align-3/#baseline-align-self), ainsi que les guides [Flexbox](flex.md) et [Grid](grid.md).
