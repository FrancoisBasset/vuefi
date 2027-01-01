# Composer une interface avec CSS

VueFI calcule les règles à la compilation et génère le calcul natif des dimensions, des couleurs et des états interactifs. L’aperçu et le firmware appliquent les mêmes opérations. Le [modèle Axis](../examples/setup/App.vue) combine une grille, un thème à fort contraste activable par l’utilisateur et une règle pour les petits écrans.

Pour une rangée de boutons qui doit se réorganiser selon la largeur disponible, essayez le [panneau de départs Flexbox](flex.md). Pour une disposition dans les deux axes, commencez avec la grille ci-dessous.

Vous pouvez aussi écrire des [classes Tailwind CSS](tailwind.md) directement dans le template ou utiliser `@apply` dans vos règles.

## Une première grille

Copiez ce composant dans `App.vue`. Choisissez une carte pour changer sa couleur. Réduisez la fenêtre pour déplacer la dernière carte à la ligne suivante.

```vue
<script setup>
const active = ref(1)
</script>
<template>
  <main>
    <button v-for="i in 3" :key="i" :class="{ active: active === i }"
            :style="{ height: active === i ? 78 : 64 }" @click="active = i">
      Page {{ i }}
    </button>
  </main>
</template>
<style>
:root { --ink: #14324b; }
main { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 12px; }
button { color: var(--ink); background: #e7f1fb; border: 0; border-radius: 8px; }
button:hover { background: #cde5fb; }
button.active { color: white; background: linear-gradient(120deg, #1d4871, #275d8a); }
button:focus { outline-color: #db7014; }
</style>
```

## Règles et états

Les feuilles restent locales au composant. Le moteur classe les sélecteurs par spécificité puis par ordre de déclaration. Un style en ligne vient après la feuille. `!important` prend priorité sur une déclaration ordinaire. Les propriétés héritées incluent la couleur du texte, sa police, l’interligne, l’alignement et le curseur. Les [valeurs de départ](syntax.md#styles) sont neutres.

- Sélecteurs de balise, `*`, `#id`, `.classe`, attributs comme `[type="email"]` ou `[data-unit^="USB" i]`, combinaisons comme `section > button.save`, descendants et listes séparées par une virgule. Les combinateurs `+` et `~` ciblent les frères. `:not()`, `:where()` et `:is()` acceptent une liste de sélecteurs simples ou composés. `:has()` vérifie une relation avec un autre élément. Voir les [sélecteurs en pratique](selectors.md) et la [liste de vérification](relations.md).
- `:hover`, `:active`, `:focus`, `:focus-visible`, `:focus-within`, `:disabled`, `:enabled`, `:checked`, `:required`, `:optional`, `:valid`, `:invalid`, `:in-range`, `:out-of-range`, `:placeholder-shown`, `:read-only`, `:read-write` et `:open`. Le focus initial dépend de la [navigation](forms.md).
- `:root`, `:empty`, `:first-child`, `:last-child`, `:only-child` et `:nth-child(odd)`, `even`, un indice ou une formule `an+b`. Variantes `-of-type`, `:nth-last-child()` et `:nth-last-of-type()`. La numérotation commence à 1, suit l’ordre du template et garde les nœuds masqués avec `v-show`. Un nœud absent par `v-if` ne compte plus.
- [Contenu généré](generated.md) avec `::before`, `::after`, `content` et `attr()`. Une décoration peut suivre un attribut `:data-count`, le focus ou une variable héritée.
- Variables `--accent` et `var(--accent, #456)`. Les cycles et les valeurs manquantes sans repli sont signalés. Pour changer le thème, appliquez une classe au parent. Les variables peuvent dépendre de classes, d’états ou d’une requête média.
- `@media (min-width: 800px)`, `(height: 600px)`, `(max-aspect-ratio: 4/3)` et orientation `portrait` ou `landscape`. Les dimensions sont celles de la surface de dessin, en pixels. Les préfixes `min-` et `max-` incluent la borne. Combinez les conditions avec `and`, séparez les alternatives par une virgule. Un `not` en tête inverse la condition entière jusqu’à la virgule suivante. Les mêmes tests fonctionnent dans `<picture>`. Le [studio](studio.md) réduit son moniteur si la fenêtre manque de largeur ou de hauteur.

Les contrôles désactivés sont atténués par défaut. Pour imposer vos propres couleurs, précisez aussi l’opacité, par exemple `button:disabled { background: #e7eef0; color: #48535b; opacity: 1; }`. Les arrondis et les pixels transparents laissent voir le fond du parent.

`:class` accepte une chaîne, un objet réactif, un objet à clés littérales, une condition et des tableaux combinant ces formes. Pour `:style`, utilisez une chaîne littérale, un objet littéral ou réactif ou une liste de ces objets, par exemple `:style="[{ width: level + '%' }, ready ? { color: 'green' } : null]"`. Les clés des objets peuvent suivre la convention `backgroundColor`. Les couleurs variables sont des chaînes `#rrggbb`. Pour les noms de couleurs, utilisez des branches littérales. Les dimensions, positions, l’arrondi, le poids flex, l’opacité, les marges, le padding et le gap peuvent dépendre d’un entier. `opacity: level / 100` passe de 0 à 100 %.

## Géométrie

| Propriétés | Valeurs et comportement |
| --- | --- |
| `display` | `block` empile les enfants. `flex` et `inline-flex` placent les enfants en ligne par défaut. Spécifiez `flex-direction: column` pour une colonne. `inline-flex` demande la largeur du contenu dans un parent ordinaire. `inline` partage les lignes de texte. `inline-block` conserve une boîte autonome dans un [paragraphe composé](documents.md#composer-une-ligne). `grid` et `inline-grid` utilisent des pistes. `none` retire la boîte et ses enfants de la mise en page. |
| `width`, `height` et leurs variantes `min-` et `max-` | `auto`, longueur, pourcentage de 0 à 500 ou expression `calc()`, `min()`, `max()` ou `clamp()`. Fixez la hauteur du parent pour une hauteur relative. |
| `box-sizing` | Avec `border-box`, les dimensions incluent padding et bordure. Avec `content-box`, ils s’ajoutent aux dimensions. |
| `aspect-ratio` | `auto`, un rapport tel que `16 / 9` ou un nombre positif. Une dimension connue détermine l’autre quand elle reste automatique. |
| `margin`, `padding` et variantes par côté | Une à quatre longueurs dans l’ordre haut, droite, bas, gauche. Marges négatives et `auto`, par exemple `margin: 0 auto`. |
| `gap`, `row-gap`, `column-gap` | Une ou deux longueurs. Pour deux valeurs, espacement des lignes puis des colonnes. |
| `flex-direction`, `flex-wrap`, `flex-flow` | `row`, `column` et variantes `-reverse`, puis `wrap`, `wrap-reverse` ou `nowrap`. Pour répartir plusieurs colonnes, donnez une hauteur au conteneur. |
| `flex`, `flex-grow`, `flex-shrink`, `flex-basis`, `order` | Poids de 0 à 99 avec deux décimales au maximum. `flex: 2` partage le reste avec poids 2, `flex: 0 1 160px` autorise la réduction depuis 160 px. Le moteur redistribue les tailles après les contraintes min et max. `order` modifie la position visuelle, le clavier conserve l’ordre du document. |
| `justify-content`, `align-content` | `start`, `center`, `end`, `space-between`, `space-around`, `space-evenly`. `stretch` étend les lignes flex par défaut. Il peut aussi étendre les pistes `auto` d’une grille. `place-content` écrit les deux alignements dans l’ordre vertical puis horizontal dans une grille. [`safe` et `unsafe`](alignment.md) contrôlent le dépassement sur les positions simples. |
| `align-items`, `align-self`, `justify-items`, `justify-self`, `place-items`, `place-self` | `start`, `center`, `end`, `stretch` et `auto` pour `self`. `baseline` ou `first baseline` aligne la première ligne de texte dans une rangée flex ou une ligne de grille. `last baseline` aligne la dernière. `justify-items` et `justify-self` alignent les éléments dans les colonnes d’une grille. `self-start` et `self-end` suivent la direction propre à la boîte. Les propriétés `justify-*` acceptent aussi `left` et `right`. |
| `grid-template-columns`, `grid-template-rows`, `grid-template` | Jusqu’à 32 pistes explicites par axe. Longueurs, pourcentages, `fr` fractionnaires, `auto`, `repeat()`, `minmax()` et [pistes adaptées au texte](sizing.md). Le raccourci s’écrit `lignes / colonnes`. |
| `grid-auto-rows`, `grid-auto-columns`, `grid-auto-flow` | Les tailles implicites se répètent. Placement par ligne ou colonne. `dense` réutilise les trous. |
| `grid-row`, `grid-column` et variantes `-start`, `-end` | Ligne de départ et de fin, `auto` ou étendue `span 2`. Les lignes positives commencent à 1. `-1` désigne la dernière ligne explicite. |
| `grid-template-areas`, `grid-area` | Zones rectangulaires nommées et placement numérique sur les deux axes. Voir le [guide des grilles](grid.md). |
| `position`, `inset`, `top`, `right`, `bottom`, `left` | `static`, `relative`, `absolute` dans le premier ancêtre positionné, `fixed` dans la fenêtre et `sticky` sur les deux axes, par exemple `thead { position: sticky; top: 0; }`. Décalages en longueurs, pourcentages ou calculs par axe. [Superposer les commandes à une vidéo](position.md). |
| `z-index` | Entier signé. Chaque parent empile ses propres enfants en conservant l’ordre des égalités. Les dialogues modaux passent au-dessus. |
| `overflow`, `overflow-x`, `overflow-y` | `visible`, `hidden`, `clip`, `scroll` ou `auto`. Pour deux valeurs, axe horizontal puis vertical. Défilement imbriqué, barres déplaçables et première colonne fixe dans le [guide des tableaux](table.md). |
| `user-select` | `auto`, `text`, `none`, `all` ou `contain` pour la [sélection dans la page](selection.md). |
| `visibility`, `pointer-events`, `cursor` | `visible`, `hidden` ou [`collapse`](alignment.md#replier-sans-décaler-la-ligne), `auto` ou `none`, puis [curseurs natifs et images avec point actif](input.md#souris-et-tactile). |
| `list-style-type`, `list-style` | `disc`, `circle`, `square`, `decimal`, `lower-alpha`, `upper-alpha`, `lower-roman`, `upper-roman` ou `none`. |
| `border-spacing`, `border-collapse`, `vertical-align` | Espacement horizontal et vertical des cellules. `collapse` partage la bordure entre les cellules. `top`, `middle` ou `bottom` pour le contenu des cellules et éléments en ligne. |
| `table-layout`, `caption-side`, `empty-cells` | Colonnes `auto` ou `fixed`, légende `top` ou `bottom`, cellules vides `show` ou `hide`. [Planning interactif](timetable.md). |

### Dimensions et calculs

L’unité `ch` mesure la largeur du chiffre zéro de la police active. Utilisez-la directement dans `width`, `height`, leurs variantes `min-` et `max-` ou `flex-basis`. Par exemple, `max-width: 65ch` correspond à l’utilitaire `max-w-prose`. Les formules `calc()` ne combinent pas cette unité avec les autres longueurs.

Les dimensions et leurs limites acceptent aussi `min-content`, `max-content` et `fit-content` avec ou sans [longueur entre parenthèses](sizing.md). Ces valeurs utilisent le contenu et la police du rendu courant. `flex-basis: content` écarte la taille préférée de l’élément pour mesurer sa base. Voir la [répartition dans une rangée](flex.md#répartition).

Les unités usuelles sont `px`, `em`, `rem` (base 16 px), `vw` et `vh`. Le zéro peut être écrit sans unité. Sur les dimensions, leurs limites, `flex-basis`, les espacements et les décalages, `calc()` accepte des parenthèses, des additions, des soustractions et des multiplications ou divisions par un nombre. Le compilateur vérifie les unités et réduit le calcul. La taille du parent, la police et la fenêtre restent prises en compte lors du rendu.

Utilisez `min()` et `max()` pour comparer des longueurs et `clamp()` pour fixer des bornes. Le guide de la [carte de marées](responsive.md) détaille les repères de chaque pourcentage, y compris les marges, le padding, les espaces entre les lignes ou les colonnes et le raccourci `inset`.

```css
section { display: flex; width: 400px; --space: 8px; gap: var(--space); }
section > div {
  box-sizing: border-box;
  flex: 0 0 calc((100% - 2 * var(--space)) / 3);
  padding: 8px;
  border: 1px solid #8090a0;
  aspect-ratio: 4 / 3;
}
```

Trois enfants occupent chacun 128 × 96 pixels. Le contenu a 110 × 78 pixels après les deux bordures et les deux paddings par axe. Si vous donnez `width: 128px` et `box-sizing: content-box` à une boîte indépendante ayant les mêmes bords, sa largeur totale passe à 146 pixels. Les deux modes gardent assez de place pour les bords, même avec une dimension déclarée nulle. Sans propriété `box-sizing`, VueFI conserve le comportement historique, où les dimensions incluent le padding et la bordure des boîtes de texte est dessinée par-dessus.

Les pourcentages CSS fractionnaires utilisent le centième de point. Les longueurs et la part proportionnelle sont arrondies séparément au pixel. Les dimensions liées à un entier réactif avec `+ '%'` restent dans l’intervalle de 0 à 100. Une expression accepte au plus 64 valeurs et groupes et 12 niveaux d’imbrication. Les contributions relatives sont limitées à 256 em et 500 % par axe. La part fixe résolue est bornée à ±8 192 pixels.

## Couleurs, images et texte

Avec `accent-color: #106589`, colorez les coches, les boutons radio actifs, les curseurs, les barres de progression et de volume. La propriété s’hérite et accepte les couleurs opaques ou `auto`. Les seuils de risque de `meter` restent prioritaires. Pour une couleur réactive, utilisez par exemple `:style="{accentColor: teinte}"` avec une chaîne hexadécimale. Voir [le lecteur audio](audio.md).

| Propriétés | Valeurs et comportement |
| --- | --- |
| `color`, `background-color`, `border-color` | Noms [connus du compilateur](../src/compiler/colors.js), hexadécimal court ou long avec alpha optionnel, `rgb()`, `rgba()`, `hsl()`, `hsla()`, `oklch()` et `transparent`. |
| `background`, `background-image` | Un aplat ou une couche `url("./local.png")`, `linear-gradient(90deg, red, blue)` `radial-gradient(white, black)` ou `conic-gradient(red, blue, red)`. Deux à huit couleurs avec arrêts croissants en pourcentage. Dégradé radial centré. |
| `background-repeat` | `no-repeat` par défaut, `repeat`, `repeat-x` ou `repeat-y` pour une image de fond. Avec `background-size: auto`, un motif conserve sa taille d’origine. |
| `object-fit`, `background-size` | `contain`, `cover`, `fill`, `none`, `scale-down`. Les images s’étirent par défaut, les vidéos conservent leurs proportions. |
| `object-position`, `background-position` | Centrage par défaut. Utilisez `left`, `right`, `top`, `bottom`, `center` ou des pourcentages entre 0 et 100, par exemple `object-position: 70% 20%`. |
| `opacity`, `box-shadow`, `text-shadow` | [Opacité du groupe](opacity.md) de 0 à 1 ou en pourcentage, après superposition des enfants. Jusqu’à douze ombres séparées par des virgules. Une ombre de boîte accepte `[inset] x y [flou [extension]] couleur`, le texte `x y [flou] couleur`. Le flou atteint 128 px en boîte et 16 px sur le texte. |
| `border`, `border-width`, `border-style`, `border-radius` | Traits `solid`, `dashed`, `dotted`, `double` ou `none` jusqu’à 32 px. Indiquez une épaisseur. Les raccourcis `border-width`, `border-style` et `border-color` acceptent une à quatre valeurs. Les quatre rayons peuvent être définis dans l’ordre horaire à partir du coin supérieur gauche, ou avec `border-top-left-radius` et ses trois variantes. `50%` arrondit au maximum. |
| `border-top`, `border-right`, `border-bottom`, `border-left` | Un côté à la fois, par exemple `border-left: 4px solid #42b883`. Variantes `-width`, `-color` et `-style` par côté. Les épaisseurs `thin`, `medium` et `thick` valent 1, 3 et 5 px. `double` passe à un trait en dessous de 3 px. |
| `outline`, `outline-width`, `outline-color`, `outline-offset`, `outline-style` | Contour décalé de −64 à 64 px. Par défaut, le focus est visible au clavier. Gardez une indication bien visible au clavier. |
| `font-size`, `font-weight`, `font-family`, `font-style` | De 10 à 128 px. Graisse normale jusqu’à 500, grasse à partir de 600. Inter, `system-ui`, `sans-serif`, `monospace` et italique synthétique. |
| `text-decoration-color`, `text-decoration-style`, `text-decoration-thickness`, `text-underline-offset` | Couleur du trait, motif `solid`, `dashed`, `dotted`, `double` ou `wavy`, épaisseur de 1 à 16 px et décalage du soulignement de −64 à 64 px. |
| `text-decoration`, `text-decoration-line`, `text-transform` | `underline`, `overline`, `line-through` ou `none`. Casse latine `uppercase`, `lowercase` et `capitalize`. |
| `direction` | `ltr` ou `rtl`. Les pistes d’une grille [suivent ce sens](alignment.md) et les enfants en héritent sans règle locale. |
| `text-align`, `line-height`, `letter-spacing` | `left`, `center`, `right`, `start` ou `end`. Interligne en longueur ou facteur de 0,5 à 5. Espacement de −2 à 24 px. |
| `white-space`, `text-overflow` | `normal`, `nowrap`, `pre` ou `pre-wrap`. `ellipsis` tronque une ligne trop longue. |

Les [pseudo-éléments `::before` et `::after`](generated.md) peuvent ajouter du contenu local. Les sous-grilles, les pistes nommées individuellement, les flottants et la fusion des marges ne sont pas disponibles. Le moteur conserve un arbre de 512 éléments. Utilisez `vuefi check` puis le plus petit écran attendu pour vérifier votre mise en page.

## Polices locales

Pour une URL HTTPS, utilisez [vuefi asset](remote.md#svg-et-polices-hors-ligne) avant la compilation. Pour un fichier déjà disponible, créez un dossier `fonts` dans le projet et placez-y une police que vous pouvez redistribuer. Une famille déclarée est locale au composant. L’exemple ci-dessous utilise deux fichiers, un par graisse.

```css
@font-face {
  font-family: "Atelier";
  src: url("./fonts/Atelier-Regular.ttf") format("truetype");
}
@font-face {
  font-family: "Atelier";
  font-weight: 700;
  src: url("./fonts/Atelier-Bold.otf");
}
main { font-family: Atelier, sans-serif; }
```

La compilation extrait des masques monochromes de la police locale TTF, OTF ou WOFF statique. Le fichier de police complet reste sur le poste de développement. Une graisse manquante reprend l’autre. Pour les caractères absents, le moteur cherche dans les sous-ensembles Inter, les [pictogrammes Noto](unicode.md) et les familles du projet. Les glyphes absents de l’application au moment de la compilation s’affichent avec un caractère de remplacement. Les caractères de base et ceux des littéraux du projet couvrent aussi le latin étendu, le grec, le cyrillique et le vietnamien. Préférez les caractères précomposés.

Le moteur limite un fichier à 16 Mio, une application à 16 familles personnalisées, 24 combinaisons famille/taille/graisse, 2 048 glyphes supplémentaires, y compris au-delà du plan multilingue de base, et 16 Mio de masques. Les variantes OpenType avancées, WOFF2, la composition de scripts complexes et les pictogrammes couleur ne sont pas disponibles.

Consultez le [guide des animations](motion.md) pour `transition`, `animation`, `transform`, `filter` et `<Transition>`.
