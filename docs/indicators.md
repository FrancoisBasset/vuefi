# Progression, mesure et résultat

Le curseur contrôle une mesure locale. Les boutons suivent l’avancement d’une liste de quatre vérifications. Le dernier indicateur s’anime tant que l’utilisateur ne connaît pas la durée restante.

```vue
<script setup>
const steps = ref(0)
const level = ref(60)
</script>
<template>
  <main>
    <output>Étapes {{ steps }} / 4</output>
    <progress :value="steps" max="4" />
    <button :disabled="steps === 4" @click="steps++">Vérifier</button>
    <label for="level">Charge {{ level }} %</label>
    <input id="level" type="range" min="0" max="100" step="5" v-model="level" />
    <meter min="0" max="100" low="20" high="50" optimum="90" :value="level" />
    <p v-if="steps === 4">Terminé</p>
    <progress v-else />
  </main>
</template>
<style>
main { padding: 16px; gap: 10px; }
input, progress, meter { width: 260px; }
progress, meter { height: 14px; color: #167468; background: #e6eaed; border-radius: 6px; }
</style>
```

- `output` affiche une expression. Ajoutez une unité ou un texte, car la couleur ne suffit pas pour décrire un état.
- `progress` sans `value` affiche un segment mobile. `value="0"` affiche une barre vide. Utilisez des valeurs entières et une borne `max` positive.
- `meter` indique une valeur située entre `min` et `max`. Les seuils `low` et `high` délimitent trois zones. La zone contenant `optimum` utilise `color`, les autres deviennent orange ou rouge selon leur éloignement.
- Pour une forme originale ou un graphique à plusieurs séries, essayez le [Canvas](canvas.md) ou le [SVG](svg.md).

[Référence des composants](compatibility.md#html) · [Exemples complets](examples.md)
