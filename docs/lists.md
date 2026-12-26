# Listes

Utilisez `ol` pour un ordre, `ul` pour un ensemble et `dl` pour des termes avec leur définition. Le nombre d’éléments peut changer. Le bouton **Ajouter** crée une nouvelle ligne et la numérotation s’ajuste.

```vue
<script setup>
const disks = ref(2)
</script>
<template>
  <main>
    <h2>Ordre de visite</h2>
    <ol type="A" start="2">
      <li v-for="i in disks" :key="i">Disque {{ i }}</li>
    </ol>
    <button @click="disks++" :disabled="disks >= 5">Ajouter</button>
    <dl>
      <dt>Lecteurs</dt><dd>{{ disks }} à vérifier</dd>
    </dl>
    <ul>
      <li>Préparer le support</li>
      <li>Vérifier les dossiers
        <ul><li>EFI</li><li>BOOT</li></ul>
      </li>
    </ul>
  </main>
</template>
<style>
main { padding: 18px; gap: 8px; }
ul ul { list-style-type: square; }
dt { font-weight: bold; }
</style>
```

Le `start` de l’exemple commence la numérotation à B. Utilisez `reversed` pour une liste décroissante et `value` sur un élément `li` pour repartir d’une valeur donnée. Les formats de `type` sont `1`, `a`, `A`, `i` et `I`.

Pour un ensemble d’actions, composez un `menu` avec des `li` contenant des [boutons](button.md). Le [style des listes](styles.md#géométrie) accepte aussi `list-style-type: none` pour masquer les repères sans perdre la structure.

[Référence des composants](compatibility.md#html) · [Exemples complets](examples.md)
