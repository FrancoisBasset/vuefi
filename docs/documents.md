# Composer un document interactif

Créez un carnet de randonnée avec `npx vuefi new carnet -t fieldbook`. Lancez `npx vuefi dev` dans le dossier créé. La touche **N** ajoute une étape et **R** remet les totaux à zéro. Le [composant principal](../examples/fieldbook/App.vue) associe des colonnes à largeur fixe et flexible. [Log.vue](../examples/fieldbook/Log.vue) fournit une valeur au contenu fourni par le parent.

## Un exemple autonome

```vue
<script setup>
const rows = ref(2)
</script>
<template>
  <article>
    <h3>Carnet de bord</h3>
    <p>Utilisez <kbd>Entrée</kbd> pour ajouter une <strong>étape</strong>.</p>
    <table border="1">
      <caption>Itinéraire</caption>
      <thead><tr><th>Étape</th><th>Distance</th></tr></thead>
      <tbody>
        <tr v-for="i in rows" :key="i"><td>{{ i }}</td><td>{{ i * 2 }} km</td></tr>
      </tbody>
      <tfoot><tr><td colspan="2">{{ rows }} étapes</td></tr></tfoot>
    </table>
    <button @click="rows++" :disabled="rows >= 8">Ajouter</button>
  </article>
</template>
```

## Structure et texte

Essayez les fiches [listes et numérotation](lists.md), [navigation entre vues et ancres](links.md) et [formules](math.md). Pour retrouver un élément par son nom, consultez la [matrice HTML](compatibility.md#html).

| Balises | Rendu et usage |
| --- | --- |
| `html body main div section header footer nav article aside hgroup search` | Conteneurs. Une boîte de recherche se construit avec un `input type="search"` et un gestionnaire. |
| `h1 h2 h3 h4 h5 h6 p span br wbr hr` | Titres de tailles décroissantes, paragraphes, segments en ligne, saut obligatoire, possibilité de coupure, séparation horizontale. |
| `strong b em i u s ins del mark small sub sup` | Graisse, inclinaison, soulignement, texte barré, surlignage, petit corps, indice et exposant. |
| `pre code kbd samp var` | Conservation des espaces et des sauts dans `pre`. Code, touches et sorties utilisent un espacement fixe. Les variables sont en italique. |
| `blockquote q cite address dfn abbr` | Citation indentée, guillemets, référence, adresse, définition et abréviation. L’attribut `title` affiche une infobulle au survol. |
| `data time` | Texte visible et valeur machine `value` ou `datetime`, disponible comme `$event.target.value`. |
| `ruby rt rp bdi bdo` | Une annotation `rt` par base `ruby`. Les parenthèses `rp` sont masquées. `bdi` isole le sens, `bdo dir="rtl"` inverse l’ordre du jeu de caractères disponible. |
| `figure figcaption` | Boîte avec légende de petite taille. |
| `ol ul menu li dl dt dd` | Liste numérotée, à puces ou descriptive. `ol` accepte `start`, `reversed` et `type` parmi `1 a A i I`. `li value` change la numérotation. |

## Composer une ligne

Dans un paragraphe, le texte en gras, les liens et le texte ordinaire peuvent partager plusieurs lignes. Essayez `<p>Bienvenue dans <strong>VueFI</strong>, le framework <em>UEFI</em> moderne.</p>` avec une largeur de 180 pixels. La virgule reste avec le dernier mot. Le fond d’une balise `mark`, le contour de focus et la zone cliquable d’un lien suivent chaque portion de ligne. Une référence vers un lien reste unique, quelle que soit sa longueur.

- Utilisez `br` pour forcer une nouvelle ligne, `wbr` pour autoriser une coupure supplémentaire et `&nbsp;` pour attacher deux mots. Un mot plus large que le paragraphe peut être coupé entre deux caractères.
- Dans le flux ordinaire, les espaces consécutifs se réduisent à un espace et les blancs de début et fin de ligne sont écartés. Le clavier `kbd`, les images et les éléments en `inline-block` sont placés d’un bloc. Une boîte ayant son propre espacement, une largeur explicite, un cadre ou une transformation conserve aussi sa mise en page interne.
- Le retour à la ligne entre fragments s’applique à `white-space: normal` sans `gap`. Pour les autres modes, le moteur tient les boîtes séparées. La réserve est de 4 096 fragments visibles par rendu, en plus de la limite habituelle sur les éléments. Une ligne traversant deux styles utilise au moins deux fragments.

### Sens de lecture

Utilisez `<bdi>{{ nom }}</bdi>` pour isoler un libellé de sens inconnu. `dir="auto"` recherche la première lettre du contenu, en ignorant les chiffres et les sous-arbres qui déclarent leur propre direction. Les suites de chiffres conservent leur ordre. `<bdo dir="rtl">123</bdo>` impose au contraire l’ordre visuel `321`. Les gestionnaires et les modèles reçoivent toujours la valeur logique.

Le moteur vise des libellés simples, par exemple un nom en hébreu suivi d’un numéro avec une [police locale](styles.md#polices-locales) qui fournit ces lettres. Les signes combinés, les ligatures contextuelles, l’édition bidirectionnelle et le miroir des parenthèses ne sont pas pris en charge. La direction est résolue pour les libellés déclarés puis héritée. Il s’agit d’un sous-ensemble des règles de [direction HTML](https://html.spec.whatwg.org/multipage/dom.html#the-dir-attribute) et de [réordonnancement Unicode](https://www.unicode.org/reports/tr9/). Voir les [caractères disponibles](syntax.md).

Utilisez `font-family: monospace` ou `sans-serif`, `font-style: italic` ou `normal`, `text-decoration: underline`, `overline`, `line-through` ou `none`, et `line-height` en pixels. `white-space: nowrap` désactive le retour automatique. Pour conserver l’indentation du fichier source, utilisez `pre`.

## Tableaux

`table` accepte `caption`, `colgroup`, `col`, `thead`, `tbody`, `tfoot` et `tr`. Écrivez les groupes dans l’ordre de lecture. Utilisez `th` pour les en-têtes et `td` pour les données. Le moteur partage les largeurs entre les lignes et recalcule les hauteurs après le retour à la ligne.

- Fixez une largeur de colonne avec `<col width="96" />`. Les colonnes libres se répartissent l’espace restant.
- `colspan` et `rowspan` étendent les cellules. Une fusion verticale se termine au plus tard à la fin du groupe. `rowspan="0"` couvre toutes ses lignes restantes. Voir le [planning avec bordures fusionnées](timetable.md). Les chevauchements sont signalés.
- Pour un en-tête fixe, placez le tableau dans une boîte de hauteur limitée avec `overflow: auto` et donnez à `thead` un fond opaque, `position: sticky` et `top: 0`. La première colonne peut aussi rester visible avec `left: 0`. Voir le [guide des tableaux défilants](table.md).
- Limites par tableau de 64 colonnes et par écran de 512 nœuds, en comptant les groupes de lignes, cellules et contenus.

## Images et navigation

Un `img` accepte [`:file` pour une image du disque](images.md), `src`, `alt`, `width`, `height` et `usemap`. Les PNG sont décodés directement lors de la compilation. JPEG, BMP et WebP utilisent FFmpeg sur le poste de développement. Une image source est limitée à 8 Mio et 2048 × 2048 pixels. L’ensemble des images décodées peut occuper 32 Mio. Les GIF animés utilisés comme source littérale sont convertis en [clips muets en boucle](media.md) et suivent les limites vidéo.

```html
<picture>
  <source media="(min-width: 1024px)" srcset="./grand.png" />
  <img src="./carte.png" width="360" alt="Carte des étapes" usemap="#trail" />
</picture>
<map name="trail">
  <area shape="circle" coords="52,80,30" href="#phare" alt="Phare" />
  <area shape="default" href="#depart" alt="Départ" />
</map>
```

Les formes `rect`, `circle` et `poly` utilisent les coordonnées entières de l’image d’origine. La première correspondance l’emporte. `srcset` accepte une source ou des candidats assortis d’une largeur en `w`. La sélection utilise la largeur d’écran. `media` comprend les dimensions `min-width`, `max-width`, `min-height`, `max-height` en pixels et l’orientation.

`a` et `area` acceptent `@click` ou un `href`. Une cible `#identifiant` fait défiler la page et place le focus sur le premier contrôle de la cible. Un chemin absolu comme `/EFI/Tools/Demo.efi` lance une application du même volume à l’activation. L’aperçu signale ce lancement sans exécuter de programme. Aucun accès réseau.

## Fichiers et métadonnées

Dans un `head` statique, `title` et `meta name="author" content="..."` alimentent `uefi.document.title` et `uefi.document.meta.author`. L’attribut `lang` de la racine alimente `uefi.document.lang`. L’encodage est UTF-8. `base href="./assets/"` change le dossier de référence des ressources, les imports de composants restent relatifs à leur fichier. `link rel="stylesheet" href="./theme.css"` et `style` ajoutent des règles CSS au composant.

```html
<script type="application/json" id="trip">{"km":16,"name":"Rivage"}</script>
<p>{{ uefi.document.data.trip.name }} · {{ uefi.document.data.trip.km }} km</p>
```

Ce bloc de données est lu à la compilation. Utilisez des objets JSON contenant textes, booléens ou entiers, jusqu’à 64 Kio et huit niveaux. `noscript` affiche son contenu puisque le firmware n’exécute aucun JavaScript. Pour la logique applicative utilisez le bloc `<script setup>`.

- `iframe src="./Aide.html"` et `iframe src="./Panel.vue"` compilent une vue locale avec son propre contexte de composant. Un fichier HTML contient une seule racine. Les événements du cadre restent dans son sous-arbre. Un lien peut [remplacer son contenu](navigation.md) par un fichier du projet avec `target` et `name`.
- `object data` et `embed src` intègrent aussi des images, du texte brut, de l’audio et de la vidéo. Un `object` sans `data` affiche son contenu de repli. Pour un composant `.vue`, chaque `param name="..." value="..."` transmet une propriété texte.
- Ces fichiers sont intégrés dans le même exécutable. Ils partagent la mémoire et les services firmware de l’application. Utilisez des sources de confiance. PDF, greffons, pages distantes et scripts externes sont refusés.

## Composants et emplacements

`<template v-if="ok">` et `<template v-for="i in n">` regroupent les enfants sans ajouter de boîte. Dans un composant, `<slot>Repli</slot>` reçoit le contenu par défaut. `<slot name="header"/>` reçoit le bloc `<template #header>` du parent. `<slot :count="n"/>` rend la valeur accessible par `<template #default="{ count }">`. Les noms sont statiques et les valeurs scalaires.

Un événement déclaré avec `defineEmits(['pick'])` peut transporter une valeur scalaire. Le parent la lit avec `@pick="value = $event"` ou une fonction à un argument. `v-model="value"` sur un composant fournit `modelValue` et traite `emit('update:modelValue', nouveau)`. La variante `v-model:step` correspond à `step` et `update:step`.
