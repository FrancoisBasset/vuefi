# Choix et suggestions

Utilisez `select` quand seules les valeurs proposées sont admises. Pour permettre la saisie libre, associez `input` à une `datalist`. Ouvrez la liste **Zone**, descendez d’une ligne et validez avec Entrée. Cliquez ensuite sur une ou plusieurs vérifications. Le compteur reflète le contenu de la liste.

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
        <option value="A">
          <svg width="20" height="20"><circle cx="10" cy="10" r="8" fill="#148362"/></svg>
          <strong>Nord</strong> <small>1 min</small>
        </option>
        <option value="B">
          <svg width="20" height="20"><rect x="2" y="2" width="16" height="16" fill="#db5926"/></svg>
          <strong>Sud</strong> <small>4 min</small>
        </option>
      </optgroup>
    </select>
    <label for="tasks">Vérifications</label>
    <select id="tasks" size="3" multiple v-model="tasks">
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
#zone option { display: flex; align-items: center; gap: 6px; }
#tasks option:checked { color: #1452aa; font-weight: bold; }
</style>
```

- `value="2"` est une chaîne. `:value="2"` est un entier. Utilisez un même type pour le modèle et toutes les options. Le modèle d’un choix multiple est un [tableau réactif](reactivity.md).
- L’attribut `label` donne un nom court à l’option. Sans `value`, VueFI utilise le texte contenu dans l’option, puis le libellé si le contenu est vide. Spécifiez une valeur stable pour un contenu qui évolue.
- Avec `datalist`, Flèche Bas ouvre les propositions, Entrée valide le choix et Échap ferme la liste. Une valeur saisie à la main reste possible.
- Le texte de groupe sert de repère. Un groupe ou une option désactivés sont exclus de la navigation. Les listes se partagent une réserve de 512 choix.

## Liste ou menu

Sans `size`, ou avec `size="1"`, le contrôle ouvre un menu. Les flèches déplacent la surbrillance. Entrée valide le choix et Échap ferme le menu. Le menu reste ouvert après validation en mode `multiple`. Un choix conserve sa place active par sa valeur si l’ordre change. Gardez donc des valeurs distinctes.

Avec `size` entre 2 et 64, les lignes sont directement visibles. Une hauteur CSS explicite peut modifier le nombre de lignes affichées. Les en-têtes de groupe prennent une ligne.

- Utilisez les flèches, Début, Fin et Page précédente ou suivante. Une lettre cherche le prochain libellé qui commence par cette lettre.
- En mode simple, le déplacement change la valeur. En mode multiple, Espace ou Entrée bascule la ligne active. Maj et les flèches ajoutent les lignes de la plage, en sautant les entrées désactivées. Un seul couple `input` et `change` signale l’opération.
- Cliquez pour basculer une ligne. La molette ou un clic dans la barre latérale déplace la fenêtre sans modifier la sélection.

## Personnaliser le choix affiché

Dans un menu à choix unique, placez `<button><selectedcontent /></button>` avant les options pour reprendre leur présentation dans le champ refermé. Vous pouvez entourer `selectedcontent` d’un préfixe ou d’un suffixe, par exemple `<button><small>Vers</small><selectedcontent /></button>`. Sans ce bouton, le champ refermé garde un libellé textuel. Le [formulaire de vol](../examples/forms/App.vue) utilise une silhouette différente par appareil.

Utilisez du texte, des éléments de typographie, des conteneurs `span` ou `div`, des images statiques et du SVG. Le contenu peut dépendre de l’état. Le compilateur refuse les boutons, liens, références et gestionnaires dans les options. Le `select` reçoit le focus et les événements. Les lignes du menu mesurent de 28 à 72 pixels. Le contenu qui dépasse est découpé. Préférez le texte simple pour de longues listes, les fragments décorés utilisent des nœuds de rendu supplémentaires. Les suggestions de `datalist` restent textuelles.

[Référence des composants](compatibility.md#html) · [Exemples complets](examples.md)
