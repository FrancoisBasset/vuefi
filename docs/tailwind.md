# Tailwind CSS dans VueFI

Écrivez les classes directement dans `App.vue`. Le paquet VueFI fournit le compilateur officiel de Tailwind CSS 4. Vous n’avez aucune dépendance à ajouter, aucun fichier de configuration Tailwind à créer et aucune feuille de style à importer.

```bash
npx vuefi new tableau -t tailwind
cd tableau
npx vuefi dev
```

Ouvrez l’adresse locale et cliquez sur **Dark theme**. Remplacez `--color-mint` dans `App.vue` par `#fde68a`, puis enregistrez. Le libellé de l’horloge change de couleur. Pour essayer l’application native, lancez `npx vuefi run`. `npx vuefi build` produit `dist/tableau.iso` et `dist/EFI/BOOT/BOOTX64.EFI`.

Ces deux captures proviennent de la même ISO démarrée dans QEMU avec le firmware OVMF.

| Thème clair | Thème sombre |
| --- | --- |
| ![Tableau de bord clair sous UEFI](images/tailwind-light.png) | ![Cartes en mode sombre sous UEFI](images/tailwind-dark.png) |

## Une carte interactive

Cet exemple complet tient dans un seul `App.vue`. Le bouton change le thème, la carte suit la largeur de l’écran et les mêmes styles servent dans l’aperçu et dans l’EFI.

```vue
<script setup>
const night = ref(false)
const count = ref(0)
</script>

<template>
  <main class="flex flex-col items-center justify-center bg-slate-100 dark:bg-slate-950 p-6"
    :class="{ dark: night }">
    <article class="w-full max-w-md gap-5 rounded-3xl bg-white dark:bg-slate-800
      text-slate-900 dark:text-white p-6 md:p-10 shadow-lg">
      <h1 class="text-2xl md:text-3xl font-bold">VueFI</h1>
      <p class="text-lg">Clics · {{ count }}</p>
      <button id="count" class="action" @click="count++">Ajouter</button>
      <button id="theme" class="rounded-xl border-0 py-3"
        :class="night ? 'bg-slate-700 text-white' : 'bg-slate-100 text-slate-900'"
        @click="night = !night">{{ night ? 'Thème clair' : 'Thème sombre' }}</button>
    </article>
  </main>
</template>

<style>
@theme {
  --color-brand: #087d72;
}
.action {
  @apply rounded-xl border-0 py-3 bg-brand text-white hover:bg-teal-800
    focus:ring-2 focus:ring-teal-500 active:scale-95 transition-transform;
}
</style>
```

Les [sept modèles Tailwind](examples.md#modèles-de-départ) montrent aussi un explorateur, le Wi-Fi, une calculatrice, un lanceur, une galerie et un lecteur. Tous les modèles acceptent les utilitaires, y compris `minimal`.

## Comment VueFI construit les styles

1. VueFI analyse les composants locaux du projet. Il relève les classes statiques, les valeurs réactives résolubles et les directives présentes dans les blocs `<style>`.
2. Sur le poste de développement, [Tailwind CSS](https://tailwindcss.com/docs/detecting-classes-in-source-files) produit les règles utiles. VueFI utilise le thème de la version installée. Les classes des textes de l’interface et des réponses HTTP ne sont pas collectées.
3. Le compilateur transforme les règles en styles natifs. Les dimensions, les états, les conditions et le choix des classes restent réactifs. L’aperçu WebAssembly et le binaire x64 emploient le même moteur de rendu. Aucun compilateur CSS, interpréteur JavaScript, navigateur ou accès à un CDN n’est nécessaire sur la machine cible.

L’activation est implicite dans `check`, `dev`, `run`, `build` et `build --dev`. Pour désactiver les utilitaires dans un projet, ajoutez ce champ à la racine du fichier `vuefi.config.json` en conservant les autres options.

```json
{
  "tailwind": false
}
```

Ce réglage s’applique aussi aux applications de `apps/` qui ne le définissent pas dans leur propre configuration. Chaque exécutable compile son thème séparément.

## Les classes réactives

Employez des noms complets. VueFI accepte notamment les tableaux, les objets, les expressions conditionnelles, les références de chaînes et les champs des lignes de `v-for`.

```html
<button class="border-0 rounded-xl px-4 py-2"
  :class="[active ? 'bg-green-600' : 'bg-slate-500', { 'ring-2': selected }]">
  Ouvrir
</button>
```

Une expression comme `:class="'bg-' + color + '-500'"` ne contient aucune classe complète. Choisissez une expression conditionnelle ou donnez les possibilités dans un bloc `<style>`.

```css
@source inline("bg-red-500 bg-blue-500 bg-emerald-500");
```

La liste est explicite et séparée par des espaces. Aucune recherche dans des dossiers externes ou expansion d’accolades n’est effectuée. À l’exécution, seules les classes compilées peuvent modifier le rendu. Prévoyez une valeur de repli pour une donnée reçue par le réseau. VueFI limite une application à 4 096 noms candidats de 512 caractères chacun et un composant à 8 192 règles.

La classe passée à un composant s’applique à sa racine. Si le composant déclare une prop nommée `class`, il en gère lui-même l’usage. Les propriétés utilisées comme classes peuvent aussi provenir du parent.

## Thème, cascade et états

- Les [variables du thème](https://tailwindcss.com/docs/theme) définies par `@theme` sont partagées entre les composants compilés ensemble. Déclarez par exemple `--color-lagoon: #0c7489` pour activer `bg-lagoon`, `text-lagoon` et leurs variantes. `--breakpoint-wide: 80rem` crée `wide:`. Un rem vaut 16 px.
- Les [directives](https://tailwindcss.com/docs/functions-and-directives) `@apply`, `@utility` et `@custom-variant` sont disponibles dans les limites du CSS natif. Un simple `@import "tailwindcss";` est facultatif. Déclarez les polices locales avec [`@font-face`](styles.md#polices-locales).
- VueFI conserve ses styles de base et omet [Preflight](https://tailwindcss.com/docs/preflight). Un bouton garde par exemple sa bordure si vous ne la remplacez pas. Ajoutez `border-0` pour la retirer.
- Un sélecteur explicite comme `.container` ou `.grid` dans le CSS du composant réserve ce nom à vos propres règles. Pour donner à un panneau local une grille et une marge intérieure, utilisez par exemple `.panel { @apply grid gap-4 p-5; }`. Les autres règles locales ont priorité sur les utilitaires normaux. Le suffixe `!` marque une déclaration importante. L’ordre des mots dans `class` ne décide pas de la cascade.
- Le mode [sombre](https://tailwindcss.com/docs/dark-mode) suit la classe `dark` sur l’élément ou un ancêtre. `motion-reduce` sélectionne la réduction des animations. Ces deux préférences sont pilotées par l’application. Un formulaire peut utiliser les [états](https://tailwindcss.com/docs/hover-focus-and-other-states) `focus:`, `disabled:`, `checked:` ou `invalid:`. Placez `group/row` sur le parent de `group-hover/row:…`, ou `peer` sur la case précédant `peer-checked:…`.
- Les seuils de largeur par défaut de `sm:`, `md:`, `lg:`, `xl:` et `2xl:` valent respectivement 640, 768, 1 024, 1 280 et 1 536 px. Ils dépendent du framebuffer actif. `max-md:` s’arrête juste avant 768 px.

```css
@utility tile {
  @apply bg-white p-4 rounded-xl shadow-sm;
}
@custom-variant night (&:where(.night,.night *));
```

## Exemples vérifiés

Le [test de compatibilité](../test/tailwind.test.js) compile chaque ligne de ce tableau. Des tests de rendu et d’interaction distincts contrôlent les pixels, le focus, les transitions, la grille et les composants. Les valeurs arbitraires restent soumises aux limites des [propriétés natives](styles.md).

<!-- utilities -->
| Usage | Classes |
| --- | --- |
| Disposition | `flex flex-col md:flex-row flex-wrap items-center justify-between gap-4` |
| Alignement | `flex grow shrink-0 basis-1/2 order-last self-end lg:flex-1` |
| Grille en ligne | `inline-grid grid-cols-2 gap-3` |
| Grille | `grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-x-3 gap-y-4` |
| Pistes | `col-span-2 row-span-2 xl:col-start-2 xl:col-end-4` |
| Mesures | `w-1/2 max-w-xl min-h-screen h-auto p-2.5 px-4 -mt-2 mx-auto` |
| Largeur de lecture | `w-full max-w-prose mx-auto` |
| Boîte | `relative md:absolute inset-x-0 top-1/2 -translate-y-1/2 z-20` |
| Défilement | `overflow-x-hidden overflow-y-auto min-w-0 max-h-[360px]` |
| Image | `aspect-video object-cover object-left-top w-full rounded-2xl` |
| Espacements | `space-y-2 divide-y divide-slate-200` |
| Couleurs | `bg-teal-700/80 text-white border border-teal-900 hover:bg-teal-800` |
| Texte | `text-lg md:text-xl leading-7 tracking-tight font-semibold text-center truncate` |
| Police | `font-mono text-sm italic uppercase underline whitespace-nowrap` |
| Soulignement | `underline decoration-2 decoration-dashed decoration-amber-500 underline-offset-4` |
| Motif | `bg-auto bg-repeat-x bg-top` |
| Dégradé | `bg-linear-to-br from-green-500 via-teal-600 to-blue-900` |
| Radial | `bg-radial from-cyan-100 to-indigo-500` |
| Conique | `bg-conic from-teal-500 via-indigo-500 to-teal-500` |
| Bordures | `border-l-4 border-dashed border-blue-500 rounded-r-xl` |
| Anneaux | `focus:ring-2 focus:ring-blue-500 focus:ring-offset-2 focus:ring-offset-white` |
| Ombres | `shadow-lg shadow-black/25 inset-ring-2 inset-ring-black/10 text-shadow-sm` |
| Filtres | `grayscale hover:grayscale-0 saturate-150 hue-rotate-15 drop-shadow-sm` |
| Arrière-plan | `backdrop-blur-md backdrop-brightness-75 bg-white/40` |
| Transformations | `origin-center scale-105 rotate-12 -skew-y-3 translate-x-4` |
| Transitions | `transition-colors duration-200 ease-in-out delay-75 hover:text-black` |
| Animations | `animate-pulse motion-reduce:animate-none` |
| Autres animations | `animate-spin hover:animate-bounce active:animate-ping` |
| États | `hover:bg-cyan-300 focus-visible:outline-blue-400 active:scale-95 disabled:opacity-50` |
| Champs | `checked:bg-sky-600 invalid:border-red-500 required:text-black` |
| Pointeur | `cursor-pointer disabled:cursor-not-allowed select-none` |
| Groupes | `group-hover/row:text-white peer-checked:bg-red-500 focus-within:ring-2` |
| Structure | `first:pt-0 last:pb-0 odd:bg-white even:bg-gray-100` |
| Thème | `bg-white dark:bg-slate-900 text-black dark:text-slate-50` |
| Écran | `max-sm:hidden md:max-lg:block 2xl:flex landscape:p-3` |
| Sur mesure | `w-[calc(100%_-_2rem)] bg-[#123456] text-[18px] rounded-[9px]` |
<!-- /utilities -->

## Limites et diagnostic

- Lancez `npx vuefi check`. Une classe reconnaissable mais inconnue, une variante invalide ou une propriété que le moteur ne sait pas représenter donne une erreur avec son emplacement. Un nom ordinaire comme `card` peut servir de sélecteur local sans produire de style. En cas de conflit, cherchez d’abord un sélecteur portant le même nom dans le composant.
- Le rendu couvre le [sous-ensemble CSS de VueFI](compatibility.md#css). Par exemple, `line-clamp-2`, les perspectives 3D, les requêtes de conteneur et les utilitaires spécifiques aux navigateurs ne sont pas disponibles. Pour un texte sur une seule ligne, utilisez `truncate` avec une largeur contrainte. Les extensions JavaScript, feuilles de style distantes et fichiers `tailwind.config.js` ne sont pas chargés.
- Les côtés logiques des utilitaires suivent l’écriture horizontale de gauche à droite. Les couleurs OKLCH sont converties en sRGB et limitées à la gamme de l’écran. Les dégradés interpolent les couleurs en sRGB. Les [polices](styles.md), [transformations, filtres et animations](motion.md) suivent les limites du moteur natif. Les transitions groupées interpolent uniquement les propriétés animables par VueFI.
- Les surfaces de flou, les filtres et les ombres prennent du temps sur le processeur du PC. Commencez par un petit panneau, testez à la résolution cible et vérifiez l’ISO sur le matériel prévu.
