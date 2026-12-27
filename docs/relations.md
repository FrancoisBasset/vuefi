# Mettre en évidence un groupe de champs

Avec `:has()`, un élément peut changer d’apparence en fonction de ses enfants ou des éléments qui le suivent. Par exemple, `section:has(> input:checked)` s’applique à la section qui contient directement une case cochée. Le moteur recalcule ce style à chaque changement de la case.

## Une liste de vérification

Copiez ce composant dans `App.vue`. Entrez le nom de la mission, appuyez sur **Tab**, puis sur **Espace**. Le bandeau passe au vert dès que les deux champs sont valides. Cliquez sur **Recommencer** pour revoir les indications initiales.

```vue
<script setup>
const mission = ref('')
const ready = ref(false)
</script>
<template>
  <main>
    <form id="card">
      <h1>Avant le départ</h1>
      <label id="name" for="mission">Nom de mission</label>
      <input id="mission" v-model="mission" placeholder="Ex. Aurore" required autofocus/>
      <section id="check">
        <input id="beacon" type="checkbox" v-model="ready" required/>
        <label for="beacon">Balise vérifiée</label>
      </section>
      <output id="status">{{ mission !== '' && ready ? 'Départ autorisé' : 'Contrôles en attente' }}</output>
      <button type="reset">Recommencer</button>
    </form>
  </main>
</template>
<style>
main { padding: 20px; background: #e8eef4; color: #172f46; }
form { width: 380px; max-width: 100%; padding: 20px; gap: 12px;
  background: white; border-radius: 12px; }
label:has(+ input:focus) { color: #165fb1; }
input:placeholder-shown { background: #f0f5fb; }
section { display: flex; align-items: center; gap: 8px; padding: 10px;
  background: #f2f4f7; border-radius: 6px; }
section:has(> input:checked) { background: #daf6e7; color: #116246; }
output { background: #126045; color: white; padding: 12px; border-radius: 6px; }
form:has(:invalid) output { background: #87460a; }
</style>
```

Le texte du bandeau provient des valeurs Vue. Sa couleur dépend des contraintes HTML. Après l’ajout d’une contrainte comme `minlength`, adaptez aussi la condition de texte ou utilisez la [validation du formulaire](validation.md).

## Cibler un élément

| Règle | Élément choisi |
| --- | --- |
| `form:has(:invalid)` | Le formulaire avec au moins un contrôle invalide, même dans une section. |
| `article:has(> h2 + p)` | L’article qui contient directement un titre suivi d’un paragraphe. |
| `label:has(+ input:focus)` | Le libellé juste avant le champ actif. |
| `li:has(~ .selected)` | Chaque élément de la liste avant le choix courant. |
| `div:has(img, video)` | Un bloc avec au moins une image ou une vidéo. |
| `div:has(img):has(video)` | Un bloc avec à la fois une image et une vidéo. |
| `fieldset:not(:has(:checked))` | Le groupe dans lequel aucune case n’est cochée. |

Le sélecteur prend la spécificité de sa branche la plus forte. Utilisez `:where(:has(...))` pour une spécificité nulle. Un élément retiré avec `v-if` cesse de compter. Un élément simplement masqué avec `v-show` reste dans le groupe. Les balises suivent l’ordre du template après application de `v-for`, même si `order` déplace le rendu.

## États utiles

- `:placeholder-shown` vise un contrôle qui affiche actuellement le texte d’aide fourni par `placeholder`. La saisie le désactive, même si le champ reste invalide.
- `:in-range` et `:out-of-range` utilisent les limites de `number`, `range`, `date`, `time`, `week`, `month` et `datetime-local` lorsque la validation est active. Un nombre peut respecter les bornes et enfreindre `step`. Pour vérifier toutes les contraintes, utilisez `:valid` et `:invalid`.
- `:optional` et `:required` visent les champs. `:read-write` désigne ceux qui acceptent la saisie de texte. Les autres éléments sont en lecture seule au sens de `:read-only`. Pour tester la valeur de l’attribut lui-même, utilisez `[readonly]`.
- `[disabled]` vise un élément portant cet attribut activé. `input:disabled` vise aussi les champs désactivés par un `fieldset`. De même, `[checked]` teste l’attribut, tandis que `:checked` suit la sélection actuelle.

## Limites

VueFI compile les relations dans le composant qui déclare les règles. Le moteur examine l’arbre dans l’ordre inverse, une fois pour toutes les branches. Une application accepte 64 étapes distinctes dans les chemins de `:has()`, avec réutilisation des chemins identiques au sein du composant. `:has(> h2 + p)` coûte deux étapes. La compilation refuse les sélecteurs imbriquant un `:has()` dans un autre. Voir aussi les [sélecteurs et attributs de données](selectors.md).
