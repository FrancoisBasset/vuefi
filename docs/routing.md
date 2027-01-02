# Naviguer entre des pages

Créez un fichier `.vue` par écran dans `pages/`. Placez `<RouterView />` à l’endroit où la page active doit apparaître. VueFI compile les pages dans une même application EFI. Vous pouvez naviguer hors ligne, même avant que le Wi-Fi soit prêt.

## Essayer Waypost

```bash
vuefi new atlas -t router -y
cd atlas
vuefi routes
vuefi dev
```

Ouvrez une carte, changez d’onglet puis choisissez **Next trail**. **Back** retrouve le sentier précédent avec son onglet. **F1** ramène à la liste et **F2** ouvre le guide. Essayez aussi `/#/trails/lake?view=profile` à la suite de l’adresse du serveur. Arrêtez l’aperçu avec Ctrl+C puis lancez `vuefi build` pour produire `dist/atlas.iso`, ou `vuefi run` pour démarrer dans QEMU.

![Écran de Waypost sous OVMF, avec les liens vers trois sentiers](images/waypost.png)

[Voir le projet complet](../examples/router) · [Guide de démarrage](guide.md) · [Tester sur une clé USB](uefi.md)

## Ajouter deux pages à une application

Voici trois fichiers à copier dans le même projet. Vous pouvez garder un en-tête, une liste de favoris ou un indicateur réseau dans `App.vue`. Ce qui entoure `<RouterView />` reste monté pendant la navigation.

### `App.vue`

```vue
<script setup>
const router = useRouter()
const route = useRoute()
</script>

<template>
  <main class="p-6 gap-4">
    <header class="flex items-center gap-4">
      <button id="back" :disabled="!router.canGoBack" @click="router.back()">Retour</button>
      <button id="forward" :disabled="!router.canGoForward" @click="router.forward()">Avancer</button>
      <p>{{ route.fullPath }}</p>
    </header>
    <RouterView />
    <p v-if="router.error">{{ router.error }}</p>
  </main>
</template>
```

### `pages/index.vue`

```vue title="pages/index.vue"
<template>
  <section class="gap-3">
    <h1>Collection</h1>
    <RouterLink id="open" :to="{ name: 'fiche-id', params: { id: 909 }, query: { onglet: 'stats' }, hash: 'info' }">
      Ouvrir la fiche 909
    </RouterLink>
  </section>
</template>
```

### `pages/fiche/[id].vue`

```vue title="pages/fiche/[id].vue"
<script setup>
definePageMeta({ title: 'Fiche' })
const route = useRoute()
const router = useRouter()
const id = computed(() => Number(route.params.id))
</script>

<template>
  <section id="info" class="gap-3">
    <h1>{{ route.meta.title }} {{ id }}</h1>
    <p>Onglet · {{ route.query.onglet }}</p>
    <button id="next" @click="router.go('/fiche/' + (id + 1))">Fiche suivante</button>
    <RouterLink to="/">Accueil</RouterLink>
  </section>
</template>
```

Choisissez **Ouvrir la fiche 909**, puis **Fiche suivante**. Le chemin devient `/fiche/910`. **Retour** rétablit `/fiche/909?onglet=stats#info`. Les paramètres sont des chaînes. `Number` permet ici d’additionner des entiers.

Les assistants sont intégrés. Vous pouvez aussi écrire `import { useRouter, useRoute } from 'vue-router'`. Le compilateur reconnaît ces noms. Aucun paquet supplémentaire n’est requis.

## Du fichier au chemin

`vuefi routes [dossier]` affiche les chemins, les noms, les fichiers et les éventuelles dispositions ou redirections. Les chemins sont sensibles à la casse. Les noms par défaut réunissent les segments avec un tiret.

| Fichier dans `pages/` | Chemin | Nom par défaut |
| --- | --- | --- |
| `index.vue` | `/` | `index` |
| `settings.vue` | `/settings` | `settings` |
| `pokemon/index.vue` | `/pokemon` | `pokemon` |
| `pokemon/new.vue` | `/pokemon/new` | `pokemon-new` |
| `pokemon/[id].vue` | `/pokemon/:id` | `pokemon-id` |
| `users/[id]/profile.vue` | `/users/:id/profile` | `users-id-profile` |
| `books/[[lang]].vue` | `/books` ou `/books/fr` | `books-lang` |
| `[...path].vue` | Reste du chemin | `path` |

VueFI privilégie le segment littéral, puis le paramètre requis, le paramètre facultatif et enfin la capture du reste. Ainsi `new.vue` gagne devant `[id].vue`. La capture `[...path]` se place à la fin et fournit une chaîne avec des barres obliques. Utilisez-la pour une page d’erreur personnalisée. Si aucune page ne correspond, VueFI affiche `404 - Page not found`.

Deux fichiers comme `[id].vue` et `[slug].vue` au même niveau sont ambigus. Renommez un segment, puis relancez `vuefi routes`. Donnez un nom explicite à une route avec `definePageMeta({ name: 'detail' })`.

## Lire la route active

Avec `const route = useRoute()` et l’adresse `/fiche/909?onglet=stats&tag=feu&tag=eau#info`, les expressions suivantes sont réactives.

| Expression | Résultat |
| --- | --- |
| `route.path` | `/fiche/909` |
| `route.fullPath` | `/fiche/909?onglet=stats&tag=feu&tag=eau#info` |
| `route.name` | `fiche-id` |
| `route.params.id` | `'909'` |
| `route.query.onglet` | `'stats'` |
| `route.query.tag` | `'feu'` |
| `route.queryAll('tag')` | Liste en lecture seule contenant `'feu'` et `'eau'` |
| `route.hash` | `'#info'` |
| `route.meta.title` | `'Fiche'` |

Un paramètre ou une clé de requête absente donne une chaîne vide. `queryAll` donne une liste vide. Les paramètres et le fragment sont décodés en UTF-8. `path` et `fullPath` conservent une forme encodée normalisée. Les espaces s’écrivent `%20`. Dans la requête, `+` signifie une espace et `%2B` un signe plus. Un `%2F` dans une valeur reste dans son segment.

## Piloter l’historique

Avec `const router = useRouter()`, appelez les méthodes dans un événement ou une fonction.

| Appel | Effet |
| --- | --- |
| `router.push('/settings')` | Ajoute une visite et efface les visites qui suivaient le curseur. |
| `router.go('/fiche/909')` | Raccourci VueFI pour `push`. |
| `router.replace({ query: { onglet: 'infos' } })` | Garde le chemin et remplace l’adresse courante. |
| `router.go(-2)`, `router.go(2)` | Recule ou avance de deux visites si la destination existe. |
| `router.back()`, `router.forward()` | Recule ou avance d’une visite. |
| `router.reload()`, `router.go(0)` | Remonte la page active et sa disposition à la même adresse. |

`router.canGoBack`, `router.canGoForward` et `router.historyLength` sont des propriétés réactives. `router.currentRoute` expose la route active. Une nouvelle demande pour l’adresse courante est ignorée. En cas d’adresse invalide, `router.error` indique la raison et la page courante reste affichée. Les méthodes planifient la navigation à la fin du traitement en cours. Utilisez `watch` ou `afterEach` pour observer le résultat.

Les trois méthodes `push`, `go` et `replace` acceptent les mêmes destinations que `:to`.

```js
router.push({ path: '/fiche/909', query: { onglet: 'infos' }, hash: 'info' })
router.push({ name: 'fiche-id', params: { id: 910 }, query: { tag: ['feu', 'eau'] } })
router.replace('?onglet=stats')
router.push('#info')
```

Les objets de destination s’écrivent directement dans l’appel ou dans `:to`. Associez `params` à `name`. Avec `path`, donnez un chemin déjà formé. Les valeurs d’un objet sont encodées automatiquement. Un fragment seul garde la requête et révèle l’élément qui porte cet `id`, s’il est présent lors de la mise en page. Ne placez aucun secret dans une adresse.

## Liens et apparence

```html
<RouterLink to="/settings" active-class="font-bold" exact-active-class="text-teal-700">
  Réglages
</RouterLink>
<RouterLink :to="{ name: 'fiche-id', params: { id: 25 } }" replace>Voir la fiche</RouterLink>
```

`RouterLink` se sélectionne avec Tab et s’active avec Entrée ou la souris. `replace` évite d’ajouter une visite. `@click.prevent` annule l’action par défaut. Les écritures `<router-link>` et `<router-view>` sont également reconnues.

Le lien vers `/settings` reçoit `router-link-active` sur `/settings` et `/settings/audio`. Il reçoit aussi `router-link-exact-active` sur `/settings`. Le lien vers `/` est actif uniquement à la racine. Le calcul utilise les segments du chemin, indépendamment de la requête et du fragment. Les deux attributs de classe remplacent les noms par défaut. Vous pouvez utiliser [Tailwind CSS](tailwind.md) ou des règles CSS locales.

## Pages parentes et dispositions

Pour partager une barre de navigation entre deux écrans de réglages, ajoutez un `<RouterView />` dans `pages/settings.vue` et créez `pages/settings/index.vue` et `pages/settings/audio.vue`. Le parent reste monté quand seul l’enfant change. Un dossier seul regroupe simplement les chemins.

Pour entourer plusieurs pages, créez `layouts/default.vue` avec une racine et un `<slot />`. Ce fichier est utilisé automatiquement. `definePageMeta({ layout: 'fullscreen' })` sélectionne `layouts/fullscreen.vue`. `layout: false` retire la disposition. Une page hérite des métadonnées du parent et peut les redéfinir. [Voir la disposition de Waypost](../examples/router/layouts/default.vue).

## Charger les bonnes données

Sur `/fiche/909` puis `/fiche/910`, le même composant reste monté. Démarrez votre fonction `charger` une première fois, puis observez la valeur qui détermine la requête.

```js
const route = useRoute()
onMounted(charger)
watch(() => route.params.id, charger)
```

Pour une recherche, observez plutôt `route.query.q`. Si le même gestionnaire asynchrone est relancé après une navigation, VueFI annule son travail précédent encore en cours. Les appels parallèles d’une même visite restent possibles. Quitter une page arrête ses minuteries, détache ses lecteurs et libère ses requêtes en cours. Les réponses tardives ne mettent plus à jour la page quittée. Les tâches du parent toujours affiché continuent. Consultez le [guide fetch](fetch.md) pour gérer les erreurs et les délais.

Un retour restaure la position de défilement. Une page démontée retrouve son état initial au prochain montage. Pour conserver un panier, un filtre ou des données chargées, gardez cet état dans l’application ou une disposition commune.

## Contrôler une navigation

Les gardes sont synchrones. Dans une page, `definePageMeta({ title: 'Compte', requiresAuth: true })` déclare des valeurs accessibles à `to.meta`. Dans `App.vue`, vous pouvez alors sélectionner la destination.

```js
const router = useRouter()
const connected = ref(false)
const lastPage = ref('')

router.beforeEach((to, from) => {
  if (to.meta.requiresAuth && !connected.value) return '/login'
})

router.afterEach((to, from) => {
  lastPage.value = from.fullPath
})
```

Une garde peut renvoyer `false` pour annuler, une destination pour rediriger, `true` ou rien pour continuer. Les gardes de sortie `onBeforeRouteLeave` passent avant `beforeEach`. Puis `onBeforeRouteUpdate` vérifie les changements qui conservent le composant. `afterEach` reçoit les navigations validées. Les gardes servent à piloter l’interface. Une API distante doit toujours assurer ses propres autorisations.

Pour une redirection permanente dans l’application, le fichier `pages/old/[id].vue` peut se limiter à ce script.

```html
<script setup>
definePageMeta({ redirect: '/fiche/:id' })
</script>
```

La requête et le fragment sont conservés sauf si la destination les remplace. Une boucle de redirections signale une erreur. Les autres métadonnées sont des chaînes, booléens ou entiers positifs ou nuls, avec un type constant pour chaque clé. Déclarez une clé avant de la lire.

## Transitions

Les changements sont instantanés par défaut. Pour animer le passage d’une page à une autre, entourez la vue principale.

```html
<Transition name="fade" mode="out-in" duration="160">
  <RouterView />
</Transition>
```

Choisissez `fade`, `slide` ou `scale`. La durée indique les millisecondes par phase, de 1 à 5 000, avec 200 par défaut. Pour un effet personnalisé, définissez dans le même composant les classes CSS du nom choisi avec les suffixes `-enter-from`, `-enter-active`, `-enter-to` et leurs équivalents `-leave-`. La vue précédente sort avant le montage de la suivante. Une simple mise à jour des paramètres d’une même page reste immédiate.

## Aperçu et firmware

| Fonction | `vuefi dev` | EFI, ISO et `vuefi run` |
| --- | --- | --- |
| Résolution, gardes, rendu | Moteur compilé en WebAssembly | Même moteur compilé en x64 |
| Adresse de départ | Chemin après `/#`, sinon `/` | `/` |
| Navigation | Liens, code, boutons du navigateur et URL directe | Liens, code, Alt + gauche ou droite si le clavier transmet Alt |
| Boutons latéraux de souris | Gérés par le navigateur | Boutons USB HID 4 et 5 si le rapport les expose |
| Modification d’une page | Recompilation à chaud et reprise de l’historique compatible | Nouvelle compilation et nouveau démarrage |
| Persistance | Le navigateur garde les adresses. Un rechargement complet recrée l’application. | Historique en mémoire jusqu’à la fermeture |

Une adresse comme `/#/fiche/909?onglet=stats#info` contient deux signes `#`. Le premier sépare le serveur local de la route. Le second désigne une ancre dans la page. L’EFI résout directement `/fiche/909?onglet=stats#info`. Il n’embarque ni navigateur ni interpréteur JavaScript.

Les protocoles UEFI qui donnent uniquement les boutons principaux ne permettent pas de retrouver les boutons latéraux. Sur le [pilote Acer](acer9560.md), reconstruisez l’ISO complète pour garder le chargeur et l’application à la même version.

## Limites et diagnostic

- Une vue principale et une vue enfant par parent. Les dispositions utilisent un emplacement par défaut. Les vues nommées, chargements de code à distance, gardes asynchrones et greffons Vue Router sont hors du sous-ensemble.
- Jusqu’à 256 fichiers Vue dans `pages/`, 32 segments par chemin, 64 valeurs de requête et 1 023 caractères par adresse encodée. Le compilateur vérifie aussi les budgets habituels de composants et de rendu.
- Historique circulaire de 64 entrées. Chaque entrée garde le défilement du document et jusqu’à 16 conteneurs internes déplacés. La plus ancienne visite est remplacée lorsque l’historique est plein. Une demande de déplacement hors de l’historique reste sans effet.
- Jusqu’à 16 demandes en attente et 16 passages pour résoudre les redirections. Vérifiez `router.error` si la page ne change pas.
- Si `vuefi routes` ne trouve aucune route, vérifiez l’emplacement de `pages/` à côté de `App.vue` et la présence de `<RouterView />`. Une application sans cette balise garde son fonctionnement habituel.
- Pour charger un autre exécutable EFI, utilisez le [lanceur de programmes](uefi.md). Les routes restent internes à l’application courante.
