# Modules npm, fichiers locaux et CDN

Un import dans un composant est une entrée du **compilateur**. La CLI lit les fichiers du projet, les paquets déjà installés et les URL HTTPS utilisées. Le résultat est du code natif dans l’EFI. L’application peut démarrer sans réseau, sans Node.js et sans moteur JavaScript. Pour obtenir des données pendant l’exécution, utilisez [fetch](fetch.md).

## Un premier paquet

Dans un projet VueFI, installez les deux paquets utilisés par cet exemple.

```sh
npm install --save-exact lodash-es@4.18.1 clsx@2.1.1
```

Remplacez `App.vue` par ce composant. Le premier clic monte à 100. Les clics suivants restent à 100.

```vue
<script setup lang="ts">
import { clamp } from 'lodash-es'
import clsx from 'clsx'

const charge = ref<number>(80)
function boost() {
  charge.value = clamp(charge.value + 25, 0, 100)
}
</script>

<template>
  <main class="p-8 gap-4">
    <h1 :class="clsx('text-4xl', { 'text-emerald-600': charge === 100 })">
      {{ charge }}%
    </h1>
    <button id="boost" @click="boost">Recharger</button>
    <button @click="charge = 0">Vider</button>
  </main>
</template>
```

```sh
npx vuefi deps
npx vuefi dev
```

Arrêtez l’aperçu avec **Ctrl+C** puis lancez `npx vuefi build`. Le dossier `dist` contient le fichier EFI et l’ISO. La CLI peut aussi être installée globalement. Installez toujours les dépendances applicatives dans le projet.

## Comprendre `vuefi deps`

La commande accepte un dossier facultatif, par exemple `vuefi deps ./atlas`. Elle vérifie les composants et indique la provenance des modules ainsi que les exports utilisés. Elle peut compléter le cache CDN et son verrou.

| Indication | Signification |
| --- | --- |
| `Compiled` | VueFI a suivi les déclarations nécessaires dans le code source du module. Dans l’exemple, `clamp` entraîne aussi la compilation de ses assistants. |
| `Native adapter · partial` | VueFI fournit une implémentation native de certaines opérations. Le code JavaScript d’origine est remplacé pour cette entrée précise. |
| `No emitted code` | Fichier résolu mais aucun export utilisé dans le code généré. Cela arrive notamment avec les réexportations d’un CDN. |

`vuefi check` vérifie aussi le projet. Si une syntaxe est refusée, partez de la ligne du composant. Pour les erreurs dans les fonctions importées, le diagnostic peut également indiquer la déclaration et la chaîne des imports. Préférez un export pur, de petite taille, sans état global. Un import qui fonctionne dans le navigateur habituel peut nécessiter des API absentes en UEFI.

## Charger depuis un CDN à la compilation

Pour l’exemple précédent, gardez le composant et changez simplement les deux imports.

```js
import clamp from 'https://cdn.jsdelivr.net/npm/lodash-es@4.18.1/clamp.js'
import clsx from 'https://esm.sh/clsx@2.1.1'
```

VueFI suit les dépendances ESM accessibles par URL relative ou absolue. Un module distant ne peut pas importer des paquets locaux. Un paquet npm doit laisser le projet déclarer ses URL. Préférez des adresses publiques avec une version exacte, par exemple sur [esm.sh](https://esm.sh/), jsDelivr ou unpkg. Les entrées reconnues pour les adaptateurs sur ces trois services utilisent `nom@x.y.z`. Les autres URL sont analysées comme des modules ordinaires.

```sh
npx vuefi deps
npx vuefi check --offline
npx vuefi build --offline --frozen-lockfile
```

- **Premier accès.** Le compilateur vérifie le transport HTTPS, suit les redirections permises et fixe l’adresse finale et le SHA-256 de chaque fichier dans `vuefi.lock.json`. Examinez ce premier téléchargement. Une empreinte nouvelle ne certifie pas la provenance d’un module.
- **À versionner.** Conservez `vuefi.lock.json` et, pour npm, `package.json` et `package-lock.json`. Utilisez `npm ci` pour retrouver les versions npm. Les URL sont visibles dans le verrou et dans la CLI. N’y placez jamais de jeton ou de mot de passe.
- **À garder en local.** Les octets sont dans `.vuefi/cache/modules/`. Sur une machine neuve, `vuefi deps --frozen-lockfile` peut retélécharger les éléments déjà verrouillés. Sur une machine isolée, préparez ou restaurez aussi ce cache avant de demander `--offline`.
- **Mode figé.** `--frozen-lockfile` refuse un nouvel import CDN absent du verrou. `--offline` interdit tout téléchargement de module. Ces options se combinent avec `dev`, `check`, `build`, `run`, `routes` et `deps`. Elles concernent les imports. Pour simuler une panne de connexion dans l’application, utilisez `vuefi dev --network offline`.
- **Nettoyage.** Lancez `vuefi cache clean` depuis le dossier du projet. Les téléchargements de modules sont supprimés. Le verrou, les médias et les paquets restent en place. Si une version verrouillée change chez le fournisseur, le téléchargement échoue. Vérifiez le changement en amont et utilisez une nouvelle URL versionnée.
- **Limites.** Chaque fichier est limité à 4 Mio, le graphe à 32 Mio, 2 048 fichiers et 64 niveaux. Une compilation autorise 96 téléchargements, quatre redirections par requête et 20 secondes pour une chaîne de requêtes. Les adresses locales ou privées, les ports personnalisés, les identifiants dans l’autorité et les fragments sont refusés.

## Écrire ses propres modules

Dans `meter.ts`, exportez une fonction typée.

```ts
export function percent(value: number, max: number) {
  if (max <= 0) return 0
  return Math.round(100 * value / max)
}
```

Utilisez `import { percent } from './meter.ts'` dans `App.vue` puis `{{ percent(done, total) }}` dans le template. La modification d’un fichier local JS, TS ou JSON relance la compilation de `vuefi dev`. Après une modification dans `node_modules`, redémarrez l’aperçu.

Les exports nommés, par défaut, renommés, les espaces de noms et les réexportations statiques sont acceptés. Les modules locaux utilisent `./` ou `../` et restent dans le projet. Les extensions reconnues sont `.js`, `.mjs`, `.cjs`, `.ts`, `.mts`, `.cts` et `.json`. Les points d’entrée de paquets utilisent `exports`, dont les conditions `vuefi`, `import`, `require` ou `default`, puis `module` ou `main` en l’absence de `exports`. Une partie de CommonJS fonctionne avec les affectations littérales à `module.exports` ou `exports.nom` et les déclarations `const outil = require('./outil.cjs')`. Préférez ESM pour les nouveaux modules.

- `<script setup lang="ts">` accepte les annotations, interfaces, alias, génériques de type et `import type` effaçables. VueFI ne fait pas la vérification de types de `tsc`. Les enums et les namespaces à exécuter ne font pas partie de cette syntaxe.
- Importez des données avec `import rows from './rows.json' with { type: 'json' }`. Une liste homogène de scalaires ou de petits enregistrements se parcourt avec `v-for`.
- Dans les modules, utilisez les fonctions synchrones, fermetures simples, classes et héritage simples, déstructuration, enregistrements statiques, tableaux fixes, `for`, `for…of`, `while` et conditions. Des méthodes comme `map`, `reduce`, `join`, `some` et `every` sur les listes fixes sont spécialisées à la compilation.
- Utilisez des tableaux typés d’au plus 512 valeurs, par exemple `Uint8Array`, `Int32Array` ou `Float32Array`. Les `Map` et `Set` locaux acceptent 64 clés scalaires du même type. Vérifiez `has` avant `get`. Les objets conservés par le composant doivent être déclarés avec `const`.
- Les calculs de module utilisent des nombres à virgule flottante. À la sortie vers un état, une expression ou une interpolation scalaire VueFI, les nombres sont tronqués vers zéro en entiers signés de 32 bits. Appliquez par exemple `Math.round(x * 100)` **dans** le module pour conserver les centièmes. Le moteur 3D garde les décimales de ses transformations.
- Le compilateur ne lance ni script npm ni module JavaScript importé. Écartez les modules à effets de bord, les imports dynamiques, `eval`, les fonctions génératrices, la récursion, les extensions binaires, les API Node.js, DOM, WebGL et les frameworks qui les exigent. `npm install` reste une commande distincte avec ses propres règles de scripts. Les imports de composants `.vue` restent locaux.

## Exemples et périmètre des paquets

Les versions suivantes font partie des essais. Un résultat pour un export ne garantit pas les autres fonctions du paquet.

| Entrée testée | Opérations visées |
| --- | --- |
| `lodash-es@4.18.1` et `gl-matrix@3.4.4` | Sources ESM compilées pour `clamp`, `identity`, `vec3.create`, `fromValues`, `add`, `scale`, `length` et `dot`. Les autres exports passent par le même analyseur. |
| `clsx@2.1.1` et `classnames@2.5.1` | Construction de classes à partir de textes, listes, conditions et clés d’objets. Les [classes Tailwind](tailwind.md) doivent rester identifiables à la compilation. |
| `mitt@3.0.1` | `on`, `off` et `emit` avec un nom d’événement littéral, un gestionnaire enregistré avant émission et au plus une valeur scalaire. |
| `zod@4.6.7` | `z.object` simple, `string`, `number`, `boolean`, contraintes numériques ou de longueur, `safeParse(...).success` et `parse` sur les scalaires. Pas de rapport d’erreurs Zod détaillé. |
| `dayjs@1.11.23` et `date-fns@4.4.0` | Horloge civile du PC, date locale ISO, formatage numérique, décalage en jours. Les fuseaux, les langues et les plugins sont exclus. |
| `chroma-js@3.3.2` | RGB, HSL, hexadécimal et mélange `rgb` ou `lrgb`. |
| `nanoid@5.1.5` | `nanoid()` ou `nanoid(taille)` de 1 à 128 caractères URL, 21 par défaut. L’aperçu appelle [getRandomValues](https://developer.mozilla.org/en-US/docs/Web/API/Crypto/getRandomValues). L’EFI utilise le protocole RNG du firmware ou RDRAND sur un processeur compatible. Une source indisponible provoque une erreur. |
| `three@0.180.0` et `vuefi/three` | [Scènes, caméras, géométries, lumières et rasterisation logicielle](three.md). |

Depuis un clone du dépôt avec `npm ci`, lancez par exemple `node bin/vuefi.js dev samples/modules`. Explorez [la jauge TypeScript et JSON](../samples/modules/App.vue), [l’horloge](../samples/clock/App.vue), [la palette](../samples/palette/App.vue) et [Knot studio](../samples/cdn/App.vue). Pour ce dernier, lancez d’abord `node bin/vuefi.js deps samples/cdn --frozen-lockfile` avec Internet. L’ISO est ensuite autonome.
