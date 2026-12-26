# Zone de texte multiligne

Tapez une note puis cliquez sur **Tout sélectionner** et écrivez un nouveau texte. L’exemple affiche la longueur utilisée. Rien ne sera enregistré à la sortie du programme.

```vue
<script setup>
const editor = ref(null)
const message = ref('Première note')
const locked = ref(false)
</script>

<template>
  <main>
    <label for="memo">Carnet</label>
    <textarea id="memo" ref="editor" v-model="message"
      rows="5" cols="32" maxlength="512" :readonly="locked" />
    <output>{{ message.length }} / 512</output>
    <button @click="editor.value.select()">Tout sélectionner</button>
    <label><input type="checkbox" v-model="locked" /> Lecture seule</label>
  </main>
</template>
<style>
main { padding: 12px; gap: 10px; }
textarea { font-family: monospace; }
</style>
```

- Entrée insère un saut de ligne. Utilisez les flèches, Début et Fin pour naviguer, puis Maj pour étendre la sélection. La zone suit le curseur.
- Les raccourcis Ctrl+A, Ctrl+C, Ctrl+X et Ctrl+V nécessitent la prise en charge des modificateurs par la console. Le [presse-papiers](input.md) ne sort pas de l’application.
- La capacité par défaut est de 255 unités UTF-16. Un `maxlength` littéral réserve jusqu’à 4 095 unités. Cette longueur compte le texte réel, y compris les sauts de ligne.
- Utilisez `readonly` pour permettre une consultation sans édition. `disabled` désactive aussi la navigation vers le contrôle. Voir l’[éditeur Daybook](../examples/editor/App.vue).

[Référence des composants](compatibility.md#html) · [Exemples complets](examples.md)
