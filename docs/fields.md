# Champs de saisie

Un champ de recherche peut filtrer directement les éléments d’une liste. Essayez **usb** en minuscules. Les lignes affichées gardent leur identité quand la liste se réduit. La croix du champ efface le filtre.

```vue
<script setup>
const query = ref('')
const devices = ['USB 1', 'USB 2', 'NVMe', 'SATA']
</script>
<template>
  <main>
    <label for="query">Périphérique</label>
    <input id="query" type="search" v-model="query" maxlength="24"
      placeholder="Filtrer" autofocus />
    <ul>
      <template v-for="name in devices" :key="name">
        <li v-if="name.toLowerCase().includes(query.toLowerCase())">{{ name }}</li>
      </template>
    </ul>
  </main>
</template>
<style>
main { padding: 18px; gap: 12px; }
input { width: 220px; }
</style>
```

- Choisissez `text` pour une saisie libre, `email` ou `url` pour une vérification simple à la soumission et `tel` pour un numéro sans format imposé. Le type `password` masque le texte à l’écran, la valeur reste en mémoire.
- `v-model` suit la saisie. `.lazy` attend sa validation et `.trim` retire les espaces extérieurs à la validation. Le [formulaire](forms.md) prend en charge les messages avec `@invalid`, `required`, `minlength` et `maxlength`.
- `number` et `range` reçoivent des entiers. Réglez les bornes par `min` et `max` et le pas par `step`. Voir les [indicateurs](indicators.md).
- Pour plusieurs lignes, utilisez [`textarea`](textarea.md). Les [raccourcis](input.md) couvrent aussi la sélection et le presse-papiers.

[Référence des composants](compatibility.md#html) · [Exemples complets](examples.md)
