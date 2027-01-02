# Référence du langage VueFI

[Compatibilité](compatibility.md) · [Guide de démarrage](guide.md) · [API du firmware](uefi.md) · [Exemples complets](examples.md)

VueFI réutilise la syntaxe des composants Vue 3 et compile un sous-ensemble fermé du langage. Le compilateur vérifie les expressions avant d’appeler Clang. Les expressions des fichiers source ne sont jamais évaluées par Node.js.

## Organisation

- `App.vue` est le point d’entrée. À l’exception des [redirections](routing.md#contrôler-une-navigation), chaque composant contient exactement un `<template>`, au plus un `<script setup>` et au plus un `<style>` ou `<style scoped>`.
- Le template a un seul élément racine stable. Placez les conditions et les boucles à l’intérieur de cette racine.
- Les chemins des composants locaux et des ressources sont relatifs au composant qui les importe et restent dans le dossier du projet. Les imports de composants commencent par une majuscule.
- Les styles sont locaux, même sans `scoped`. Une règle de la page parente ne cible pas directement les éléments du composant enfant. La couleur, la taille et la graisse du texte, son espacement et son alignement sont hérités par défaut.
- Le script accepte des déclarations `const`, des imports, des fonctions nommées et `onTick(handler)`. Les [fonctions de cycle de vie, les minuteries et watch](graphics.md#cycle-de-vie) permettent de réagir aux changements d’état et de temps. Les assistants `ref`, `reactive`, `computed`, `watch`, `watchEffect`, `defineProps`, `defineEmits`, `uefi` et `onTick` sont intégrés. Vous pouvez écrire `import { ref, computed } from 'vue'` sans installer Vue. Les [modules locaux, npm et CDN](modules.md) compatibles sont compilés. `<script setup lang="ts">` accepte les annotations de types effaçables.
- Pour naviguer entre des pages, utilisez `<RouterView />`, `<RouterLink>`, `useRouter()` et `useRoute()`. Le [guide de routage](routing.md) décrit les paramètres, les gardes et les dispositions.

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
| Chaîne | Guillemets simples, doubles ou littéraux de gabarit. `+` convertit les nombres et booléens si un opérande est une chaîne. `.length` mesure les unités UTF-16. Les variables de texte gardent par défaut 255 unités. Une [zone multiligne](input.md) peut augmenter cette capacité. |
| Tableau | `const labels = ['A', 'B']` ou tableau homogène de littéraux numériques ou booléens. De 1 à 512 éléments. Lecture par `labels[i]`, `labels.length`, `v-for`. Entourez le tableau de `reactive` ou `ref` pour ajouter, modifier ou supprimer des éléments. |

Les comparaisons `=== !== == !=` exigent des types identiques et comparent les chaînes par contenu. Les comparaisons ordonnées `< <= > >=` portent sur des nombres. Les conditions acceptent des booléens, des nombres et des chaînes. Zéro et la chaîne vide sont faux. Les deux branches de `test ? a : b` ont le même type. `Math.min(a, b)` et `Math.max(a, b)` prennent deux entiers.

**Effets.** Un gestionnaire peut utiliser des paramètres scalaires, des variables locales `const` ou `let` initialisées, des blocs, `if / else`, `return` sans valeur, des appels à d’autres gestionnaires et des affectations. Les opérations prises en charge sont `=`, `++`, `--`, `+=`, `-=` et `*=` sur les nombres, `=` et `+=` sur les chaînes, `=` sur les booléens. Utilisez une fonction nommée pour regrouper plusieurs instructions. Aucun appel récursif. Les fonctions déclarées doivent être utilisées.

Les [données réactives](reactivity.md) couvrent aussi les objets imbriqués, les listes de fiches, les vues dynamiques, les fonctions avec résultat, les boucles bornées, les opérations sur les chaînes et les effets.

## Composants et événements

Dans `CounterCard.vue`, déclarez les propriétés obligatoires avec `String`, `Number`, `Boolean` ou `Array`. Chaque événement accepte une valeur scalaire facultative. Le compilateur signale une propriété fournie deux fois, un événement déclaré deux fois ou un écouteur pour lequel l’enfant n’émet jamais l’événement.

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

**Transmettre une liste.** Le parent peut écrire `<Grid :items="rows" />`. Dans `Grid.vue`, utilisez `const props = defineProps({ items: Array })` ou `const props = defineProps(['items'])`. Avec la seconde forme, VueFI déduit le type de chaque propriété à partir des valeurs fournies par le parent. Les noms doivent être des chaînes littérales uniques et toutes les propriétés déclarées restent obligatoires.

L’enfant lit la liste du parent et ses fiches sans les copier. Il peut afficher `{{ props.items.length }}` ou parcourir les lignes avec `v-for="row in props.items"`. Les ajouts et modifications du parent sont répercutés dans l’enfant. Pour modifier une ligne, émettez un événement avec son identifiant et effectuez la modification dans le parent.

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
| `v-for="(item, i) in items"` | Tableau ou `uefi.files`. Une clé scalaire `:key` unique et stable conserve le focus quand les éléments changent de position. Sans clé, le focus suit l’indice. Les [lecteurs audio et vidéo répétés](media.md#lecteurs-dans-une-boucle) exposent une liste de références par `ref([])`. Le rendu reconstruit la liste dans l’ordre. |
| `class="panel"` et `:class="ok ? 'on' : 'off'"` | Classes statiques, chaînes, objets, conditions et tableaux. Voir aussi [`:style`](styles.md). |

Les [événements natifs](forms.md#événements) utilisent la forme courte `@nom`. Les raccourcis comme `@keydown.left` et `@keydown.enter` prennent la priorité sur la navigation intégrée. La [calculatrice](../examples/calculator/App.vue) utilise `@keydown="typeKey($event.key)"`.

La saisie de texte et l’effacement d’un champ actif ont priorité. En l’absence de raccourcis, Tab, Bas et Droite passent au contrôle suivant, Haut et Gauche au précédent. Entrée et Espace activent la sélection. Page Up et Page Down font défiler la [boîte active ou la page](table.md). Échap ferme d’abord le sélecteur, la boîte modale ou le plein écran actif. Il quitte l’application en l’absence de gestionnaire ou de panneau ouvert.

### Lancer la station Wi-Fi de l’Acer

L’action `uefi.launchWifiStation('acer9560')` s’utilise dans un gestionnaire d’événement. Elle ajoute la [station du PH317-52](acer9560.md) et ses fichiers à la compilation. Le nom de cible doit être une chaîne littérale. Après confirmation dans la station, les services de démarrage sont terminés et l’application appelante ne reprend pas la main.

```vue
<template>
  <button @click="uefi.launchWifiStation('acer9560')">Ouvrir la station Wi-Fi</button>
</template>
```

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

Le [guide CSS](styles.md) détaille les sélecteurs, les classes et styles réactifs, les couleurs, la mise en page, les états, les tableaux et les limites. Pour centrer un panneau, donnez à la racine `align-items: center` et `justify-content: center`, puis au panneau `width: 100%` et `max-width: 640px`.

## Limites et erreurs

- Une image peut afficher 512 éléments à la fois, racine comprise. Une boucle admet 0 à 512 itérations. Le compilateur limite l’expansion à 2 048 éléments et la profondeur à 40 niveaux. Les appels imbriqués sont limités à 16, avec un total de 4 096 appels développés. Les expressions développées sont limitées à 65 536 caractères chacune et à 8 388 608 caractères cumulés, sous-expressions comprises.
- Le pool de rendu contient 32 768 unités UTF-16, terminateurs inclus. Les concaténations temporaires partagent 16 384 unités par passe. Les valeurs persistantes sont copiées dans des tampons distincts.
- Les [polices](styles.md#polices-locales) couvrent le latin, les caractères supplémentaires des littéraux disponibles en grec, cyrillique, vietnamien ou dans une famille intégrée par l’application. Les [pictogrammes monochromes](unicode.md) et les caractères supplémentaires des polices locales peuvent être en dehors du plan de base. La composition complexe reste exclue. Une application peut contenir 24 combinaisons famille/taille/graisse.
- Une division par zéro, un indice invalide ou un dépassement de capacité à l’exécution affichent une erreur VueFI. Échap rend la main au firmware.
- Les gestionnaires `async` prennent en charge [les connexions, fetch et JSON](fetch.md). Les promesses générales, les objets arbitraires, les API de Node.js, le DOM et l’exécution dynamique de code restent exclus. Consultez le [sous-ensemble des paquets npm](modules.md) et le [rendu 3D logiciel](three.md).

Pour isoler une erreur, exécutez `npx vuefi check`. Le premier diagnostic identifie le fichier, la ligne, la colonne et l’expression concernée. Les limites liées aux valeurs saisies ou aux services disponibles se vérifient à l’exécution.
