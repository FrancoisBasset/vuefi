# Choix et suggestions

Utilisez `select` quand seules les valeurs proposées sont admises. Pour permettre la saisie libre, associez `input` à une `datalist`. Ouvrez la liste **Zone**, descendez d’une ligne et validez avec Entrée. Les choix multiples restent ouverts jusqu’à Échap.

```vue
<script setup>
const zone = ref('A')
const tasks = ref([])
const city = ref('')
</script>
<template>
  <main>
    <label for="zone">Zone</label>
    <select id="zone" v-model="zone">
      <button><selectedcontent /></button>
      <optgroup label="Départs">
        <option value="A">Nord</option>
        <option value="B">Sud</option>
      </optgroup>
    </select>
    <label for="tasks">Vérifications</label>
    <select id="tasks" multiple v-model="tasks">
      <option value="power">Batterie</option>
      <option value="cable">Câble</option>
      <option value="case" disabled>Protection indisponible</option>
    </select>
    <label for="city">Escale</label>
    <input id="city" list="cities" v-model="city" />
    <datalist id="cities">
      <option value="Lille" />
      <option value="Lyon" />
    </datalist>
    <output>Zone {{ zone }} · {{ tasks.length }} choix · {{ city }}</output>
  </main>
</template>
<style>
main { padding: 16px; gap: 8px; }
select, input { width: 290px; }
</style>
```

- `value="2"` est une chaîne. `:value="2"` est un entier. Utilisez un même type pour le modèle et toutes les options. Le modèle d’un choix multiple est un [tableau réactif](reactivity.md).
- Le premier bouton avec `selectedcontent` exprime le libellé de la sélection. VueFI le rend dans la face du contrôle. Vous pouvez omettre le bouton si vous gardez ce comportement. Les options contiennent du texte.
- Avec `datalist`, Flèche Bas ouvre les propositions, Entrée valide le choix et Échap ferme la liste. Une valeur saisie à la main reste possible.
- Le texte de groupe sert de repère. Un groupe ou une option désactivés sont exclus de la navigation. Les listes se partagent une réserve de 512 choix.

[Référence des composants](compatibility.md#html) · [Exemples complets](examples.md)
