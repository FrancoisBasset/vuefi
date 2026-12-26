# Boutons et libellés

Associez un libellé à son contrôle avec `for` et `id`. Cliquez sur **Inclure les journaux** pour activer la case. Le bouton devient disponible. Avec le clavier, Tab déplace le focus et Espace active la case ou le bouton.

```vue
<script setup>
const include = ref(false)
const count = ref(0)
</script>

<template>
  <main>
    <div>
      <input id="logs" type="checkbox" v-model="include" />
      <label for="logs">Inclure les journaux</label>
    </div>
    <button type="button" :disabled="!include" @click="count++">
      Ajouter au rapport
    </button>
    <output>Ajouts {{ count }}</output>
  </main>
</template>

<style>
main { padding: 18px; gap: 12px; }
div { display: flex; align-items: center; gap: 8px; }
button:focus { outline: 2px solid #285792; }
</style>
```

- Vous pouvez aussi écrire `<label><input type="checkbox" /> Activer</label>`. Un libellé désignant un champ texte y place le curseur.
- Dans un [formulaire](forms.md), `button` soumet par défaut. Utilisez `type="button"` pour une action locale sans validation, `type="reset"` pour revenir aux valeurs initiales et `type="submit"` pour déclencher la validation.
- Une référence d’élément permet de demander `focus()`, `blur()` ou `click()` après l’actualisation. Donnez une clé stable aux boutons d’une boucle si l’ordre peut changer.
- `@click` est aussi accessible au clavier. Réservez `@mousedown` et `@mouseup` aux gestes qui en ont réellement besoin. Sur une ligne avec un texte et une icône, utilisez [`$event.currentTarget.dataset`](selectors.md#lire-les-attributs) pour lire les données du bouton.

[Référence des composants](compatibility.md#html) · [Exemples complets](examples.md)
