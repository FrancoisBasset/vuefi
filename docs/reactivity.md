# Données et vues réactives

[Premiers pas](guide.md) · [Langage](syntax.md) · [Minuteries](graphics.md#cycle-de-vie) · [Exemple complet](../examples/widgets/Records.vue)

## Éditer une liste

Copiez ce composant dans `App.vue`. Modifiez le titre d’une ligne, puis appuyez sur **F10**. La ligne change de place et la saisie reste active sur le même élément grâce à son identifiant.

```vue
<script setup>
const state = reactive({ next: 3, total: 0 })
const tasks = reactive([
  { id: 1, title: 'Dessiner', done: true },
  { id: 2, title: 'Tester', done: false }
])

watchEffect(() => {
  let n = 0
  for (const task of tasks) {
    if (task.done) n++
  }
  state.total = n
})

function add() {
  if (tasks.length >= 8) return
  tasks.push({ id: state.next, title: 'Tâche ' + state.next, done: false })
  state.next++
}
</script>

<template>
  <main @keydown.f10="tasks.reverse()">
    <h1>{{ state.total }} / {{ tasks.length }} terminées</h1>
    <div v-for="(task, i) in tasks" :key="task.id">
      <input type="checkbox" v-model="task.done" />
      <input v-model="task.title" />
      <button @click="tasks.splice(i, 1)">Retirer</button>
    </div>
    <button @click="add" :disabled="tasks.length >= 8">Ajouter</button>
  </main>
</template>

<style>
main { padding: 22px; gap: 12px; }
div { flex-direction: row; align-items: center; gap: 12px; }
</style>
```

## Choisir une représentation

- `ref(0)`, `ref('')`, `ref(false)` gardent un entier, du texte ou un booléen. Un champ accepte une valeur du type correspondant. Les textes modifiables contiennent par défaut 255 unités UTF-16. Un [textarea avec maxlength](input.md) permet d’augmenter cette capacité.
- `reactive({user: {name: 'Ana'}})` permet `state.user.name = 'Eva'`. Les noms et les types des champs sont fixés à la compilation. Chaque objet accepte 1 à 64 champs, sur 8 niveaux au maximum. Avec `ref({ ... })`, utilisez aussi `.value` dans le script.
- `reactive([1, 2])` et `ref([1, 2])` créent des listes modifiables. Utilisez `push`, `unshift`, `pop`, `shift`, `splice` ou `reverse` comme instructions. Le résultat de ces appels ne peut pas être récupéré. Une affectation de tableau littéral remplace le contenu. L’index commence à zéro.
- Les éléments d’une liste partagent le même type. Une fiche contient des champs scalaires, identiques dans toute la liste. `ref([])` prend par défaut une liste de chaînes. Le compilateur peut en déduire le type à partir d’une insertion ou d’un remplacement littéral dans le script. Initialisez explicitement les cas ambigus.
- Un tableau sans `ref` ni `reactive` reste en lecture seule. La liaison à un `select multiple` ou à des cases à cocher avec `value` attend une liste modifiable de chaînes ou d’entiers. Voir [Choices.vue](../examples/widgets/Choices.vue).

Une liste dynamique réserve le plus grand de sa taille initiale et du nombre d’éléments entiers tenant dans 64 Kio, au maximum 512 entrées. L’ensemble des listes avec stockage en ligne est limité à 2 Mio. La lecture hors limites et le dépassement de capacité déclenchent un diagnostic visible. Une liste stocke ses valeurs dans un seul bloc, sans pointeurs persistants entre aperçus.

## Effets

`computed(() => expression)` calcule un scalaire à la demande. `watch(source, (now, before) => ...)` observe une ref scalaire, une valeur calculée ou une fonction telle que `() => state.user.name`. Passez `{ immediate: true }` pour un premier appel lors de l’initialisation.

`watchEffect(fn)` exécute la fonction au départ et suit les lectures réellement effectuées. Une branche inactive ne crée pas de dépendance. Chaque champ scalaire est suivi séparément, une liste est suivie en bloc. Les écritures du corps sont prises en compte dans le nouvel instantané. L’horloge, le firmware et les références graphiques ont leurs propres événements. Utilisez `onFrame`, `onTick` ou `@timeupdate` pour les observer.

Les effets s’exécutent de façon synchrone avant le rendu. Le moteur limite la stabilisation à 16 passages et l’ensemble des instantanés à 4 Mio. Préférez un `computed` pour une expression simple.

## Vues et liaisons

[Field kit](../examples/widgets/App.vue) importe huit composants et affiche `<component :is="names[page]" />`. Essayez `npx vuefi new kit -t widgets` avec FFmpeg installé. **F6** ouvre le tableau et **F7** synchronise un Canvas et un SVG.

- `:is="compact ? Small : Large"` développe deux branches vérifiées à la compilation. Des chaînes littérales peuvent aussi désigner des éléments natifs compatibles.
- Une chaîne calculée désigne un composant importé par son nom exact. Dans ce cas tous les imports du fichier doivent accepter les mêmes propriétés, événements et slots. Une valeur inconnue déclenche une erreur.
- Changer de branche démonte la vue, arrête ses minuteries et appelle `onUnmounted`. Quand elle revient, son état est réinitialisé et `onMounted` est rappelé. Les composants statiques sous `v-if` conservent le comportement historique de VueFI et restent instanciés. `v-show` conserve la vue en masquant son rendu.
- `v-bind="attrs"` développe des propriétés d’objet nommées. `v-on="{ click: save }"` accepte un objet littéral de gestionnaires. Les liaisons reprennent les mêmes contrôles de type que `:prop` et `@event`.
- `:class` accepte des indicateurs réactifs et `:style` des propriétés réactives. Les règles de [style](styles.md) restent applicables.

## Fonctions et chaînes

Les fonctions synchrones peuvent être nommées ou déclarées par `const square = n => n * n`. Une déclaration `function` peut suivre le `computed` qui l’appelle. Placez les variables lues par la fonction et les fonctions fléchées avant cette utilisation. Une fonction utilisée dans une expression contient une seule expression ou un seul `return` scalaire. Un gestionnaire peut employer `if`, `return` sans argument, `for (let i=0; i<n; i++)`, `for (const item of list)`, `while`, `break` et `continue`. Les boucles d’un même appel au moteur partagent un budget de 65 536 itérations. Une boucle trop longue donne une erreur au lieu de bloquer le firmware.

| Famille | Expressions |
|---|---|
| Conversion | `String(x)`, `x.toString()`, `Boolean(x)`, `Number(text)` pour une chaîne vide ou un entier décimal signé valide |
| Texte | Littéraux de gabarit, `+`, `length`, `trim()`, `slice(start, end)`, `substring(start, end)`, `toLowerCase()`, `toUpperCase()` |
| Recherche | `includes`, `indexOf`, `startsWith`, `endsWith`, comparaison exacte, index absent égal à −1 |
| Liste scalaire | `includes(value)`, `indexOf(value)`, `join(separator)` |
| Entiers | `Math.abs(n)`, `Math.min(...)`, `Math.max(...)`, jusqu’à 32 arguments pour min et max |

La casse prend en charge les lettres ASCII, une partie du latin accentué et le cyrillique usuel. Les espaces de début et de fin sont les caractères de code inférieur ou égal à 32. Les résultats temporaires partagent 16 384 unités de texte par passe. L’application finale n’embarque aucun interpréteur.
