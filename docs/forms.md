# Contrôles, formulaires et événements

Essayez `npx vuefi new aeroport -t forms`. Le modèle [Flight plan](../examples/forms/App.vue) associe des libellés, des champs, un panneau dépliable et une boîte de dialogue. Le traitement se fait dans l’application. Aucune soumission HTTP ni écriture de fichier.

## Essayer un contrôle

Chaque fiche propose un composant autonome à coller dans `App.vue`.

| Objectif | Exemples |
| --- | --- |
| Déclencher une action | [Boutons et libellés](button.md) · [Panneaux](details.md) · [Dialogues](dialog.md) |
| Saisir du texte | [Filtre de recherche](fields.md) · [Zone multiligne](textarea.md) · [Presse-papiers](input.md) |
| Choisir une valeur | [Listes et suggestions](choices.md) · [Dates et couleurs](pickers.md) · [Fichiers sur les volumes](files.md) |
| Présenter une valeur | [Résultats et jauges](indicators.md) · [Listes](lists.md) · [Tableaux](table.md) · [Formules](math.md) |

Consultez la [matrice de compatibilité](compatibility.md) pour connaître les différences avec HTML et les fonctions qui dépendent du firmware.

## Un premier formulaire

```vue
<script setup>
const pilot = ref('')
const ready = ref(false)
const power = ref(50)
const message = ref('En attente')
function save() {
  message.value = 'Enregistré pour ' + pilot.value
}
</script>

<template>
  <main>
    <form @submit.prevent="save" @reset="message = 'En attente'">
      <label for="pilot">Pilote</label>
      <input id="pilot" v-model="pilot" required maxlength="32"
        @invalid="message = 'Nom obligatoire'" />
      <label><input type="checkbox" v-model="ready" /> Prêt</label>
      <input type="range" min="0" max="100" step="5" v-model="power" />
      <output>{{ power }}%</output>
      <button type="submit" :disabled="!ready">Confirmer</button>
      <button type="reset">Réinitialiser</button>
    </form>
    <p>{{ message }}</p>
  </main>
</template>
```

Dans un formulaire, `button` sans type déclenche la validation. Précisez `type="button"` pour une action indépendante. Un contrôle désactivé est ignoré lors de la navigation et de la validation. Un `fieldset` désactivé désactive ses descendants. `legend` fournit son titre. Un `label` peut contenir le champ ou cibler son `id` par `for`.

[Valider les champs](validation.md) explique `pattern`, les indications près du champ, les messages personnalisés, `checkValidity()` et les soumissions de brouillons avec `formnovalidate`.

## Les 22 types d’input

| Type | Valeur liée | Utilisation native |
| --- | --- | --- |
| `text`, `search`, `tel` | chaîne | Insertion, suppression et déplacement. Le champ de recherche ajoute une croix d’effacement. Le téléphone reste libre. |
| `password` | chaîne | Masque les caractères à l’écran. La valeur reste en mémoire. Évitez les secrets réels. |
| `email`, `url` | chaîne | Vérification locale élémentaire lors de la soumission. `multiple` accepte des adresses séparées par une virgule. |
| `number` | entier | Saisie, flèches et boutons de pas. Les bornes sont contrôlées à la validation. |
| `range` | entier | Glissez le curseur, cliquez sur la piste ou utilisez les flèches. Début et Fin rejoignent les bornes. |
| `checkbox` | booléen | Espace, clic ou libellé associé. `checked` initialise une case sans modèle. |
| `radio` | chaîne ou entier | Une valeur par option avec une même ref. Pour un groupe sans modèle, utilisez un `name` commun. Les flèches parcourent le groupe du formulaire. |
| `color` | chaîne | Palette au clic ou avec Entrée. Page suivante ouvre le mélangeur RVB. Les valeurs sont au format `#rrggbb`. |
| `date`, `month`, `datetime-local` | chaîne | Saisie ISO et calendrier. Entrée ou la flèche du champ ouvre le sélecteur. Page précédente et Page suivante changent de mois ou d’année. Le format date-heure inclut un `T`. |
| `week`, `time` | chaîne | Formats `2026-W08`, `17:30` ou `17:30:45`. Haut et Bas modifient la partie sous le curseur. Entrée ouvre le panneau graphique. |
| `file` | chaîne | Sélection d’un chemin sur les [volumes accessibles](uefi.md#parcourir-le-volume), en lecture seule. La première ligne **Change volume…** apparaît quand plusieurs volumes sont disponibles. `accept=".efi,.txt"` filtre par extension. Retour arrière remonte, une lettre sélectionne un nom, Page ↑/↓ change de lot de 128 entrées. L’aperçu simule deux volumes. |
| `hidden` | chaîne | Valeur conservée sans dessin ni focus. |
| `button`, `submit`, `reset`, `image` | action | Libellé via `value`, ou image locale via `src` pour `image`. Les deux types de soumission passent par le formulaire parent. |

Le type doit être littéral. Les nombres sont des entiers signés de 32 bits. La limite par défaut de 255 caractères peut atteindre 4 095 avec un `maxlength` littéral sur `textarea`. Consultez les [raccourcis et capacités](input.md). Utilisez `min`, `max`, `step`, `minlength`, `maxlength`, `readonly`, `required`, `disabled`, `placeholder` et `autofocus` sur les contrôles correspondants. `novalidate` désactive le contrôle avant soumission. Les vérifications de forme d’adresse et d’URL restent simples.

## Choix et saisie

- `textarea` accepte `rows` et `cols`. Entrée insère un saut de ligne. Pour tous les champs texte, Gauche et Droite déplacent le curseur, Début et Fin rejoignent les extrémités, Retour arrière et Suppr effacent. L’aperçu reconnaît Ctrl+A.
- `select` contient des `option`, éventuellement regroupées par `optgroup label="..."`. Les options peuvent employer `v-for`, `v-if` et `:value`. Une option numérique nécessite une valeur explicite. Pour `multiple`, privilégiez [un tableau réactif](reactivity.md), par exemple `ref([])` pour du texte. Une chaîne qui sépare les valeurs par des virgules reste acceptée pour les projets existants. Échap ferme la liste. Une taille `size` comprise entre 2 et 64 affiche une liste directement dans la page. [Choix multiples, clavier et menus avec pictogrammes](choices.md).
- `datalist id="cities"` se relie par `list="cities"` à une saisie. Flèche Bas ouvre les propositions. La saisie libre reste possible.
- Les cases à cocher avec un même `v-model` de type tableau ajoutent et retirent leur `value`. Utilisez `:value` pour un nombre. Un booléen reste le modèle le plus simple pour une case isolée.
- `v-model` met à jour la ref pendant la frappe. `.lazy` attend la validation du champ, `.trim` retire les espaces aux extrémités à la validation et `.number` lie un entier. Sans modèle, le contrôle mémorise sa valeur locale. L’attribut `value` donne la valeur initiale. Un reset restaure les valeurs initiales des champs présents.
- `output` affiche un calcul ou un message. `progress` représente une part de `max`, ou une barre animée sans valeur. `meter` affiche une mesure entre `min` et `max` avec seuils `low`, `high`, `optimum`.
- Jusqu’à 512 choix au total et 512 nœuds par vue. Des identifiants uniques et des clés de boucle stables permettent de conserver le focus même quand le formulaire évolue.

## Dialogues, panneaux et références

```vue
<script setup>
const box = ref(null)
const name = ref(null)
</script>
<template>
  <main>
    <input ref="name" placeholder="Nom" />
    <button @click="name.value.focus()">Saisir</button>
    <details>
      <summary>Plus de détails</summary>
      <p>Cette application reste en mémoire.</p>
    </details>
    <button @click="box.value.showModal()">Ouvrir</button>
    <dialog ref="box">
      <h2>Continuer ?</h2>
      <button @click="box.value.close()">Oui</button>
    </dialog>
  </main>
</template>
```

Un dialogue modal isole le focus, bloque l’arrière-plan et revient au contrôle d’origine à la fermeture. Échap déclenche `@cancel` puis la fermeture, sauf avec `.prevent`. `show()` ouvre le panneau dans la page. L’attribut `open` ou sa liaison booléenne règle la visibilité. Les panneaux signalent `@toggle`. Utilisez une référence par élément hors boucle. Les méthodes disponibles selon la cible comprennent `focus()`, `blur()`, `select()`, `click()`, `scrollIntoView()`, `show()`, `showModal()`, `close()`, `reset()` et `requestSubmit()`. Les actions sont traitées après la mise à jour de la vue.

## Choix de la date, de l’heure et de la couleur

Les flèches permettent de parcourir la grille de dates ou de semaines. Page précédente et Page suivante changent la période. Pour une date-heure, validez d’abord le jour puis réglez l’heure. Les panneaux horaires et RVB permettent de faire glisser un curseur. Au clavier, Haut et Bas choisissent le canal, Gauche et Droite modifient sa valeur. Entrée valide le brouillon et Échap l’abandonne. Essayez **F3** dans le [modèle widgets](../examples/widgets/Pickers.vue).

## Événements

| Famille | Noms |
| --- | --- |
| Activation et focus | `click`, `dblclick`, `contextmenu`, `focus`, `blur`, `select` |
| Pointeur | `mousedown`, `mouseup`, `mousemove`, `mouseenter`, `mouseleave`, `mouseover`, `mouseout`, `pointerdown`, `pointerup`, `pointermove`, `pointerenter`, `pointerleave`, `wheel`, `scroll` |
| Clavier | `keydown`, `keypress`, `keyup` |
| Valeurs | `input`, `change`, `submit`, `reset`, `invalid`, `toggle`, `close`, `cancel` |

Le préfixe `@` introduit l’écouteur. Par exemple, `@input="last = $event.target.value"`, `@click.stop="save"`, `@keydown.enter="open"` ou `@click="visible = true; field.value.focus()"`. Un gestionnaire nommé peut recevoir un paramètre événement. Les données comprennent `target.value`, `target.checked`, `target.valueAsNumber`, `target.selectedIndex`, `target.id`, `target.name`, `currentTarget.id`, `currentTarget.name`, `key`, `keyCode`, `button`, `clientX`, `clientY`, `offsetX`, `offsetY`, `deltaX` et `deltaY`. Les [attributs `data-*` via `dataset`](selectors.md) et les [positions et dimensions de défilement](table.md) sont également accessibles sur `target` et `currentTarget`.

Les modificateurs incluent `.stop`, `.prevent`, `.once`, `.self` et les filtres de touches. Les interactions s’appuient sur les rapports disponibles dans le firmware. L’activation se produit à l’appui. Le clic droit dépend du périphérique. Les [touches maintenues, modificateurs, événements de presse-papiers, glisser-déposer et contact tactile](input.md) dépendent des capacités du firmware. Un raccourci de clavier traité par l’application prend la priorité sur la navigation intégrée.
