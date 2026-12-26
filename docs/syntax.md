# Référence du langage VueFI

[Guide de démarrage](guide.md) · [API du firmware](uefi.md) · [Exemples complets](examples.md)

VueFI réutilise la syntaxe des composants Vue 3 et compile un sous-ensemble fermé du langage. Le compilateur vérifie les expressions avant d’appeler Clang. Les expressions des fichiers source ne sont jamais évaluées par Node.js.

## Organisation

- `App.vue` est le point d’entrée. Chaque composant contient exactement un `<template>`, au plus un `<script setup>` et au plus un `<style>` ou `<style scoped>`.
- Le template a un seul élément racine stable. Placez les conditions et les boucles à l’intérieur de cette racine.
- Les chemins des composants locaux et des ressources sont relatifs au composant qui les importe et restent dans le dossier du projet. Les imports de composants commencent par une majuscule.
- Les styles sont locaux, même sans `scoped`. Une règle de la page parente ne cible pas directement les éléments du composant enfant. La couleur, la taille et la graisse du texte, son espacement et son alignement sont hérités par défaut.
- Le script accepte des déclarations `const`, des imports, des fonctions nommées et `onTick(handler)`. Les [fonctions de cycle de vie, les minuteries et watch](graphics.md#cycle-de-vie) permettent de réagir aux changements d’état et de temps. Les assistants `ref`, `computed`, `defineProps`, `defineEmits`, `uefi` et `onTick` sont intégrés. Vous pouvez écrire `import { ref, computed } from 'vue'` sans installer Vue. Aucun module tiers n’est exécuté.

## État et expressions

```vue
<script setup>
const visits = ref(0)
const double = computed(() => visits.value * 2)
const names = ['Lune', 'Mars', 'Vénus']

function visit(index) {
  const step = index + 1
  if (visits.value > 100) {
    visits.value = 0
    return
  }
  visits.value += step
}
</script>

<template>
  <main>
    <h1>{{ visits }} / {{ double }}</h1>
    <button v-for="(name, i) in names" :key="i" @click="visit(i)">
      {{ name }} +{{ i + 1 }}
    </button>
    <p v-if="visits === 0">À vous de jouer !</p>
    <p v-else-if="visits > 100">Le prochain clic remet le score à zéro.</p>
    <p v-else>Encore un tour ?</p>
  </main>
</template>

<style>
main { padding: 28px; gap: 16px; }
</style>
```

Les références sont initialisées une fois par instance. Utilisez `count.value` dans les fonctions ou directement `count` dans un template. Les deux écritures sont acceptées pour les références dans les expressions. Une constante ordinaire garde sa valeur initiale. Un `computed(() => expression)` est relu à chaque utilisation, sans cache ni effets de bord. Le rendu est recalculé après une action ou un tick actif.

| Type | Valeurs et opérations |
| --- | --- |
| Nombre | Entier signé sur 32 bits. Les littéraux positifs vont de 0 à 2 147 483 647. `+ - * / %` et `& \| ^`. Les débordements de `+ - *` rebouclent sur 32 bits. `7 / 2` vaut 3 et `-7 / 2` vaut -3. |
| Booléen | `true`, `false`, `!`, `&&` et `\|\|`. Les deux opérandes de `&&` et `\|\|` doivent être booléens. |
| Chaîne | Guillemets simples ou doubles. Concaténation de deux chaînes par `+`. `.length` mesure les unités UTF-16. Les variables de texte gardent au plus 255 unités. |
| Tableau | `const labels = ['A', 'B']` ou tableau homogène de littéraux numériques ou booléens. De 1 à 512 éléments. Lecture par `labels[i]`, `labels.length`, `v-for`. Aucun ajout ni modification. |

Les comparaisons `=== !== == !=` exigent des types identiques et comparent les chaînes par contenu. Les comparaisons ordonnées `< <= > >=` portent sur des nombres. Les conditions acceptent des booléens, des nombres et des chaînes. Zéro et la chaîne vide sont faux. Les deux branches de `test ? a : b` ont le même type. `Math.min(a, b)` et `Math.max(a, b)` prennent deux entiers.

**Effets.** Un gestionnaire peut utiliser des paramètres scalaires, des variables locales `const` ou `let` initialisées, des blocs, `if / else`, `return` sans valeur, des appels à d’autres gestionnaires et des affectations. Les opérations prises en charge sont `=`, `++`, `--`, `+=`, `-=` et `*=` sur les nombres, `=` et `+=` sur les chaînes, `=` sur les booléens. Utilisez une fonction nommée pour regrouper plusieurs instructions. Aucun appel récursif. Les fonctions déclarées doivent être utilisées.

## Composants et événements

Dans `CounterCard.vue`, déclarez les propriétés obligatoires avec `String`, `Number` et `Boolean`. Chaque événement accepte une valeur scalaire facultative. Le compilateur signale une propriété fournie deux fois, un événement déclaré deux fois ou un écouteur pour lequel l’enfant n’émet jamais l’événement.

```vue
<script setup>
const props = defineProps({ title: String, value: Number })
const emit = defineEmits(['add'])
</script>

<template>
  <button @click="emit('add')">{{ props.title }} · {{ props.value }}</button>
</template>

<style scoped>
button { background: #384568; color: white; }
</style>
```

Dans `App.vue`, utilisez le composant autant de fois que nécessaire. Les chaînes statiques sont passées par attribut, les autres valeurs par liaison `:nom`.

```vue
<script setup>
import CounterCard from './CounterCard.vue'
const blue = ref(0)
const red = ref(0)
</script>

<template>
  <main>
    <CounterCard title="Bleu" :value="blue" @add="blue++" />
    <CounterCard title="Rouge" :value="red" @add="red++" />
    <p>Total · {{ blue + red }}</p>
  </main>
</template>

<style>
main { gap: 16px; padding: 32px; }
</style>
```

Chaque emplacement statique crée une instance distincte. Un composant masqué par `v-if` garde ses références et ses ticks. Dans `v-for`, utilisez un composant sans `ref` interne ni `onTick`. Remontez l’état au parent. Le compilateur développe les [emplacements nommés, les paramètres de slot et les liaisons v-model](documents.md#composants-et-emplacements).

## Templates et saisie

| Forme | Rôle |
| --- | --- |
| `main div section header footer nav` | Conteneurs. Une boîte avec du texte seul devient un élément de texte. Les paragraphes peuvent mélanger texte et éléments enfants. Voir [structure, listes et tableaux](documents.md). |
| `h1 … h6 p span label` | Texte et interpolations `{{ expression }}`. Chaque élément prend sa place dans le flux. |
| `<button @click="add">+1</button>` | Activation au clavier ou au pointeur. Le gestionnaire peut être un nom, un appel, un incrément ou une affectation. |
| `input`, `textarea`, `select`, `option`, `optgroup`, `datalist` | Saisie, choix et 22 types de champs. [Types, validation et exemples](forms.md). |
| `form`, `label`, `fieldset`, `legend`, `output`, `progress`, `meter` | Formulaires locaux, résultats et mesures. |
| `details`, `summary`, `dialog` | Panneau dépliable, boîte de dialogue et focus modal. |
| `v-show`, `v-text` | Masquer un sous-arbre en conservant son état ou remplacer le contenu d’un texte par une expression. |
| `canvas`, `svg`, `math` | [Dessin, graphiques et formules](graphics.md). |
| `<audio>`, `<video>`, `<source>`, `<track>` | Lecteurs locaux, contrôles et sous-titres. Voir [vidéo et son](media.md) pour les attributs, références, événements et limites. |
| `<img src="./logo.png" />` | [Images locales et cartes cliquables](documents.md#images-et-navigation), transparence incluse. Redimensionnement au plus proche voisin. |
| `v-if`, `v-else-if`, `v-else` | Branches adjacentes. Placez les boucles et les conditions sur des éléments distincts. |
| `<p v-pre>{{ brut }}</p>` | Affiche les accolades et leur contenu comme du texte littéral. Les balises restent limitées aux éléments natifs pris en charge. |
| `v-for="n in 4"` | Valeurs de 1 à 4. Le second alias facultatif donne l’indice à partir de zéro. |
| `v-for="(item, i) in items"` | Tableau ou `uefi.files`. Une clé scalaire `:key` unique et stable conserve le focus quand les éléments changent de position. Sans clé, le focus suit l’indice. Le rendu reconstruit la liste dans l’ordre. |
| `class="panel"` et `:class="ok ? 'on' : 'off'"` | Une ou plusieurs classes statiques, plus une condition à deux chaînes littérales. |

Les [événements natifs](forms.md#événements) utilisent la forme courte `@nom`. Les raccourcis comme `@keydown.left` et `@keydown.enter` prennent la priorité sur la navigation intégrée. La [calculatrice](../examples/calculator/App.vue) utilise `@keydown="typeKey($event.key)"`.

La saisie de texte et l’effacement d’un champ actif ont priorité. En l’absence de raccourcis, Tab, Bas et Droite passent au contrôle suivant, Haut et Gauche au précédent. Entrée et Espace activent la sélection. Page Up et Page Down font défiler une page trop haute. Échap quitte toujours l’application.

## Styles

Un composant sans `<style>` fonctionne tel quel. Le [modèle minimal](../examples/minimal/App.vue) utilise uniquement les valeurs ci-dessous. Elles s’appliquent avant vos règles, propriété par propriété. Ajouter une couleur ne modifie donc pas la taille du texte ou la disposition.

| Élément | Sans règle de l’application |
| --- | --- |
| Écran et texte | Fond blanc, texte noir, Inter 16 px normal. Les conteneurs ont un fond transparent. |
| Conteneur racine | Colonne sur tout l’écran, 8 px de padding et 8 px entre ses enfants. Un conteneur imbriqué commence à 0 pour ces deux valeurs. |
| `h1`, `h2` | 32 et 24 px en gras. |
| `button` | Taille du libellé, padding de 4 px sur 10 px, texte noir centré, fond gris clair `#efefef`. Le fond passe à `#e4e4e4` au survol uniquement en l’absence de fond explicite. |
| `input` | Zone de texte de 200 px avant padding, limitée à l’espace disponible. Padding de 4 px sur 5 px, texte noir sur fond blanc. Un texte long défile dans le champ. |
| Boutons et champs | Coins droits, bordure grise de 1 px et contour de focus clair et sombre pour rester visible au clavier. |

**Migration depuis la version 0.2.** Si votre application reposait sur le fond sombre ou le texte clair du moteur, définissez ces couleurs dans votre composant. Le [compteur](../examples/counter/App.vue) montre comment retrouver le thème précédent. Pour supprimer l’espace initial, utilisez `main { padding: 0; gap: 0; }`. Pour étirer les contrôles d’une colonne, utilisez `align-items: stretch` sur leur conteneur ou `width: 100%` sur les contrôles.

VueFI traite les règles de balise et de classe simple, ainsi que les listes séparées par une virgule. Les classes passent après les balises. À spécificité égale, la dernière déclaration gagne. Les sélecteurs imbriqués, les pseudo-classes, les variables CSS, les styles en ligne et `!important` ne sont pas pris en charge.

Chaque conteneur utilise une disposition flexible en colonne par défaut. Les tailles incluent le padding. Un texte, une image ou un contrôle utilisé seul à la racine garde sa hauteur naturelle. Pour centrer un panneau, donnez au conteneur racine `align-items: center` et `justify-content: center`, puis au panneau `width: 100%` et `max-width: 640px`.

| Propriété | Valeurs prises en charge |
| --- | --- |
| `background`, `background-color`, `color` | `#rgb`, `#rrggbb` et noms ci-dessous. `transparent` est réservé au fond. |
| `display`, `flex-direction` | `flex`, `block` (colonne), `inline` ou `inline-block` (contenu en ligne), puis `row` ou `column` pour le mode flexible. |
| `flex` ou `flex-grow` | Poids entier de 0 à 9 pour partager l’espace restant sur l’axe principal. |
| `align-items` | `start`, `center`, `end`, `stretch`. |
| `justify-content` | `start`, `center`, `end`, `space-between`. Les alias `flex-start` et `flex-end` sont compris. |
| `width`, `height` | `auto`, 1 à 8192 px, ou pourcentage entier de 1 à 100. Donnez une hauteur au parent pour les hauteurs relatives. |
| `max-width` | 1 à 8192 px. |
| `padding`, `gap` | 0 à 4096 px. Padding accepte une valeur ou deux dans l’ordre vertical puis horizontal. |
| `border-radius`, `border-width`, `border-color` | Rayon de 0 à 512 px, trait de 0 à 16 px, couleur unie. |
| `outline-width`, `outline-color` | Contour de focus des boutons et champs, de 0 à 16 px, couleur unie. Il ne modifie pas les dimensions. Gardez un repère visible au clavier. |
| `font-size`, `font-weight` | De 10 à 96 px. `400` ou `normal`, `700` ou `bold`. |
| `text-align`, `letter-spacing` | `left`, `center`, `right` et espacement de 0 à 24 px. |

Les valeurs en pixels sont entières, par exemple `12px`. Le zéro sans unité est accepté pour les propriétés qui l’autorisent. Les noms de couleurs reconnus sont `white black red green blue yellow gray grey orange purple`.

Le moteur calcule la taille naturelle, les largeurs disponibles, les retours à la ligne et les positions. Il ne distribue pas automatiquement les éléments sur plusieurs lignes comme `flex-wrap`. Une rangée de largeurs fixes peut déborder. Testez le plus petit écran attendu. Les textes d’une hauteur fixe trop petite sont coupés.

## Limites et erreurs

- Une image peut afficher 512 éléments à la fois, racine comprise. Une boucle admet 0 à 512 itérations. Le compilateur limite l’expansion à 2 048 éléments et la profondeur à 40 niveaux. Les appels imbriqués sont limités à 16, avec un total de 4 096 appels développés. Les expressions développées sont limitées à 65 536 caractères chacune et à 8 388 608 caractères cumulés, sous-expressions comprises.
- Le pool de rendu contient 32 768 unités UTF-16, terminateurs inclus. Les concaténations temporaires partagent 16 384 unités par passe. Les valeurs persistantes sont copiées dans des tampons distincts.
- Les polices couvrent les caractères imprimables Latin-1, `ŒœŸ€‘’“”–—…•→←↑↓−` , les lettres grecques de base, `≠≤≥√∑∫≈∏∇✓∞` et jusqu’à 24 couples taille/graisse, police de diagnostic comprise. Les lignes multiples sont disponibles avec `pre`, `br` ou un champ `textarea`. Pas d’emoji ni de composition complexe. Les caractères externes inconnus utilisent un glyphe de remplacement.
- Une division par zéro, un indice invalide ou un dépassement de capacité à l’exécution affichent une erreur VueFI. Échap rend la main au firmware.
- TypeScript, promesses, `async`, boucles JavaScript, objets arbitraires, paquets npm applicatifs, DOM, réseau et exécution dynamique de code n’entrent pas dans cette version.

Pour isoler une erreur, exécutez `npx vuefi check`. Le premier diagnostic identifie le fichier, la ligne, la colonne et l’expression concernée. Les limites liées aux valeurs saisies ou aux services disponibles se vérifient à l’exécution.
