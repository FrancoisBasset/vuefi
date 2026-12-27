# Valider la saisie

Un formulaire VueFI contrôle les valeurs sur l’ordinateur qui exécute l’EFI. L’application choisit la suite dans `@submit`. Aucun serveur n’est nécessaire.

## Une référence de colis

Tapez `VF` puis Entrée. Un message invite à compléter la référence. Ajoutez `42` puis appuyez à nouveau sur Entrée.

```vue
<script setup>
const champ = ref(null)
const code = ref('')
const retour = ref('En attente')

function expliquer(e) {
  retour.value = e.target.validity.valueMissing
    ? 'Renseignez le code'
    : 'Deux lettres majuscules et deux chiffres'
}
</script>

<template>
  <form @submit.prevent="retour = 'Colis ' + code">
    <label for="code">Code de suivi</label>
    <input id="code" ref="champ" v-model="code" required
      pattern="[A-Z]{2}\d{2}" title="Exemple VF42"
      @invalid.prevent="expliquer" />
    <output>{{ retour }}</output>
    <p>{{ champ.validity.valid ? 'Code complet' : 'Format AA00' }}</p>
    <button>Enregistrer</button>
    <button type="reset">Effacer</button>
  </form>
</template>

<style>
form { gap: 12px; padding: 18px }
input { width: 220px }
input:invalid { border: 1px solid #99432a }
</style>
```

`@invalid.prevent` permet ici d’afficher un message en français. Si vous retirez `.prevent`, le moteur place aussi le focus sur le premier champ concerné et affiche un court message en anglais. La touche Échap masque ce message. Lors d’une erreur de format, le contenu de `title` apparaît sur la ligne suivante.

## Quand les contrôles ont lieu

- Entrée dans un champ simple, un bouton de soumission ou `form.value.requestSubmit()` valident le formulaire. L’événement `invalid` concerne chaque champ incorrect et ne remonte pas au parent. Une erreur empêche la soumission, même si vous masquez son message.
- `novalidate` sur le formulaire ou `formnovalidate` sur un bouton de soumission permet par exemple d’enregistrer un brouillon. Les indicateurs et les sélecteurs CSS restent actifs.
- Les champs désactivés, cachés ou en lecture seule sont exclus. Un choix dans un groupe radio satisfait `required` pour ce groupe. Deux formulaires peuvent réutiliser un même `name`. Utilisez des refs différentes pour conserver deux valeurs indépendantes.
- `:valid` et `:invalid` suivent les contrôles éligibles et leur formulaire. Dans un champ `v-model.lazy`, la vérification porte sur le texte en cours d’édition.

## Utiliser une référence

Déclarez une référence avec `const champ = ref(null)` puis indiquez `ref="champ"` sur `input`, `textarea` ou `select`. Le script emploie `champ.value`, le template `champ`. On peut aussi lire les indicateurs sur `event.target` dans un gestionnaire de champ.

| Membre | Usage |
| --- | --- |
| `willValidate` | Indique si le champ participe aux contrôles. |
| `validity.valid` | Aucune contrainte enfreinte. |
| `validity.valueMissing` | Valeur ou choix requis. |
| `validity.typeMismatch`, `validity.patternMismatch` | Adresse ou format incorrect. |
| `validity.tooShort`, `validity.tooLong` | Limites de longueur. La frappe respecte déjà `maxlength`. Une valeur fournie par le programme peut dépasser cette limite. |
| `validity.rangeUnderflow`, `validity.rangeOverflow`, `validity.stepMismatch` | Borne inférieure, supérieure ou pas numérique. |
| `validity.badInput` | Entier, couleur, date ou heure illisible. |
| `validity.customError` | Message personnalisé actif. |
| `validationMessage` | Premier message disponible, ou chaîne vide si la valeur convient. |

Pour une règle métier, appelez `champ.value.setCustomValidity('Numéro déjà utilisé')`. Ce message bloque l’envoi jusqu’à `champ.value.setCustomValidity('')`. Vous pouvez l’effacer à la saisie avec `@input="champ.setCustomValidity('')"`. Le texte peut contenir jusqu’à 255 caractères.

`checkValidity()` fonctionne sur un champ ou le formulaire entier. Dans une expression comme `v-if="formulaire.checkValidity()"`, la lecture est pure et reflète le dernier arbre complet, comme les propriétés de validation. Les changements réactifs du même gestionnaire deviennent visibles au rendu suivant. Comme instruction dans un gestionnaire, `checkValidity()` demande un contrôle avec événements au prochain rendu stable. `reportValidity()` demande en plus l’affichage du message et le focus. Cette dernière méthode s’utilise comme instruction. Aucune des deux méthodes ne soumet le formulaire.

## Formats reconnus par pattern

L’attribut est une chaîne littérale sur `text`, `search`, `password`, `tel`, `email` et `url`. La correspondance concerne la **valeur entière**. Une valeur vide reste autorisée sauf avec `required`. Pour `email multiple`, chaque adresse séparée par une virgule est vérifiée individuellement, sans espaces extérieurs.

| Exemple | Signification |
| --- | --- |
| `[A-Z]{2}\d{2}` | Deux lettres ASCII majuscules et deux chiffres. |
| `(?:VF\|UX)-[0-9]{1,4}` | Un des deux préfixes, un tiret et un à quatre chiffres. |
| `[^/]+` | Au moins un caractère hors barre oblique. |
| `\w+(\.\w+)?` | Un mot ASCII, éventuellement suivi d’un point et d’un second mot. |

Une répétition agit sur des points de code Unicode. La valeur `🚀` vérifie le motif `.` et sa longueur UTF-16 vaut 2. Écrivez le caractère, une échappée à quatre chiffres telle que `\u03BB` ou un point de code entre accolades comme `\u{1F680}`. Les sélecteurs de présentation comptent chacun comme un point de code. Voir le [journal de vol](unicode.md).

Le compilateur accepte les littéraux Unicode, `.`, les classes et plages, `\d`, `\w`, `\s` et leurs compléments en majuscule, les groupes simples et non capturants, les alternatives et `?`, `+`, `*`, `{n}`, `{n,}` et `{n,m}`. Les ancres extérieures `^` et `$` sont facultatives. Dans un attribut Vue, écrivez un seul antislash.

Les assertions, références arrière, fanions, classes imbriquées et propriétés Unicode ne sont pas disponibles. Une règle complexe produit un diagnostic à la compilation. Limites principales de 512 unités UTF-16, 12 niveaux et 255 répétitions explicites par borne. L’EFI parcourt une table déterministe, sans moteur JavaScript ni retour arrière.

[Revenir aux formulaires](forms.md) · [Champs de saisie](fields.md) · [Listes de choix](choices.md)
