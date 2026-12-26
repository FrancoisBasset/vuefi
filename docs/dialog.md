# Boîte de dialogue

Une confirmation ferme temporairement l’accès au reste de la page. Faites passer le focus d’un bouton à l’autre avec Tab. Échap ferme le dialogue sans effacer le compteur.

```vue
<script setup>
const box = ref(null)
const count = ref(7)
const note = ref('')
function confirm() {
  count.value = 0
  note.value = 'Compteur effacé'
  box.value.close()
}
</script>
<template>
  <main>
    <output>Mesures {{ count }}</output>
    <button @click="box.value.showModal()">Effacer</button>
    <p>{{ note }}</p>
    <dialog ref="box" @cancel="note = 'Annulé'">
      <h2>Effacer les mesures ?</h2>
      <button @click="box.value.close()">Conserver</button>
      <button @click="confirm">Confirmer</button>
    </dialog>
  </main>
</template>
<style>
main, dialog { padding: 18px; gap: 12px; }
dialog { width: 320px; background: white; border: 1px solid #333; }
</style>
```

- `showModal()` réserve le focus et les interactions à la boîte. `close()` redonne le focus au contrôle d’origine si celui-ci est encore disponible. Conservez une action de fermeture accessible.
- `@cancel` répond à Échap. `@cancel.prevent` maintient la boîte ouverte. `@close` signale la fermeture.
- Pour afficher un panneau dans le flux de la page, utilisez `show()` ou l’attribut `open`. Une [section repliable](details.md) convient souvent mieux pour des informations complémentaires.
- Les appels sur les références sont exécutés après la mise à jour de la vue. Laissez le dialogue monté pour assurer le retour du focus.

[Référence des composants](compatibility.md#html) · [Exemples complets](examples.md)
