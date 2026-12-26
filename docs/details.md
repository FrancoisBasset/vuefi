# Panneau repliable

Placez une ligne `summary` au début de `details` pour l’ouvrir au clic ou au clavier. Essayez **Écran** deux fois. Chaque action déclenche un événement `toggle` et le reste du document se replace automatiquement.

```vue
<script setup>
const changes = ref(0)
</script>
<template>
  <main>
    <details @toggle="changes++">
      <summary>Écran</summary>
      <p>{{ uefi.width }} × {{ uefi.height }} pixels</p>
    </details>
    <output>Changements {{ changes }}</output>
  </main>
</template>
<style>
main { padding: 18px; gap: 10px; }
details { width: 290px; padding: 8px; border: 1px solid #bbb; }
details:open { border-color: #22776e; }
</style>
```

- L’attribut `open` rend le panneau visible dès le premier affichage. Pour faire dépendre la visibilité d’une valeur Vue, liez `:open` et mettez cette valeur à jour à l’interaction.
- Réservez un [dialogue modal](dialog.md) à une décision qui doit bloquer temporairement la page. Pour un menu de choix, utilisez [`select`](choices.md).
- Le modèle [Flight plan](../examples/forms/App.vue) utilise un panneau pour les paramètres facultatifs.

[Référence des composants](compatibility.md#html) · [Exemples complets](examples.md)
