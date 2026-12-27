# Style réactif et données des éléments

La feuille de style d’un composant peut utiliser les valeurs de son parent, les classes Vue et les attributs des éléments. Les décisions de style sont compilées avec la vue.

## Une palette par panneau

Copiez cet exemple dans `App.vue`. Le bouton **Thème** change les couleurs par héritage. Cliquez sur un écran ou choisissez-le avec Tab et Entrée. Les écrans situés après la sélection portent un repère sur leur bord droit.

```vue
<script setup>
const enabled = ref(false)
const active = ref('2')
function choose(event) {
  active.value = event.currentTarget.dataset.unitCode
}
</script>

<template>
  <main :class="{ night: enabled }">
    <button @click="enabled = !enabled">Thème</button>
    <article>
      <button v-for="i in 5" :key="i" :data-unit-code="i"
              :class="{ selected: active === String(i) }" @click="choose">
        Écran {{ i }}
      </button>
    </article>
    <output>Choix {{ active }}</output>
  </main>
</template>

<style>
:root { --page: #e8eef4; --panel: white; --ink: #203850; --line: #e09b39; }
.night { --page: #162635; --panel: #2b4257; --ink: #f3fcff; --line: #42bf9f; }
main { background: var(--page); color: var(--ink); padding: 18px; gap: 12px; }
:where(button) { background: var(--panel); color: var(--ink); padding: 10px 24px; border: 0; border-radius: 6px; }
button:focus { outline-color: var(--line); }
article { display: grid; grid-template-columns: repeat(auto-fit, minmax(132px, 1fr)); gap: 10px; }
button[data-unit-code]:nth-of-type(2n+1) { border-bottom: 3px solid var(--ink); }
button.selected { --panel: var(--line); color: #101623; }
.selected ~ button:not(:last-child) { border-right: 4px solid var(--line); }
article > button:hover { --panel: #d3ecf2; color: #203850; }
</style>
```

## Choisir une cible

| Expression | Cibles |
| --- | --- |
| `nav button` ou `nav > button` | Tous les boutons descendants ou uniquement les enfants directs. |
| `label + input` | Le champ placé juste après un libellé sous le même parent. Les fragments de texte anonymes ne comptent pas. |
| `.selected ~ button` | Tous les boutons suivants du même parent. Les précédents gardent leur apparence. |
| `:is(button, input):not(.small)` | Les boutons et champs sans la classe `small`. |
| `:where(.panel, #tools)` | L’un ou l’autre avec une spécificité nulle pour la partie entre parenthèses. `:is` et `:not` prennent la spécificité maximale des branches. |
| `form:has(:invalid)` | Le formulaire contenant une erreur. Autres relations dans la [liste de vérification](relations.md). |
| `:empty` | Un élément sans contenu texte ni enfant compilé. |
| `:nth-child(3n+1)` | Les enfants numérotés 1, 4, 7… `:nth-last-child(-n+2)` choisit les deux derniers. |
| `button:nth-of-type(even)` | Les boutons pairs parmi les boutons du parent. `:first-of-type`, `:last-of-type`, `:only-of-type` et `:nth-last-of-type()` sont disponibles. |
| `[name]`, `[name="slot"]` | Présence ou égalité de la valeur. |
| `[title~="status"]`, `[lang\|="fr"]` | Mot séparé par des espaces ou préfixe égal à la valeur, éventuellement suivi d’un tiret. |
| `[id^="usb" i]`, `[name$=".efi"]`, `[title*="vol"]` | Début, fin et sous-chaîne. Le drapeau `i` ignore la casse ASCII, `s` impose la comparaison exacte. |

Les indices commencent à 1. Ils suivent l’ordre du template après application de `v-if` et `v-for`. Un élément simplement masqué par `v-show` reste présent, comme un élément déplacé par `order`. Utilisez `:key` pour conserver l’identité des contrôles. Les feuilles restent locales à leur composant. Les conditions de parenté ne traversent pas arbitrairement les composants ni les cadres embarqués.

## Utiliser les variables

`var(--accent, var(--ink, #333))` cherche une valeur de repli quand la variable est absente. Les variables locales remplacent celles de l’ancêtre. Les classes réactives, les états du pointeur, les conditions média et les littéraux dans `:style` peuvent changer leur valeur.

Utilisez par exemple `:style="{ '--w': wide ? '240px' : '90px' }"` avec `width: var(--w)`. Pour une dimension entièrement calculée, préférez la propriété directe `:style="{ width: size }"`. Chaque alternative doit être une valeur CSS valide et connue pendant la compilation. Prévoyez une valeur de base ou un repli pour les conditions facultatives.

## Lire les attributs

`data-unit-code` devient `dataset.unitCode`. Les noms utilisent des lettres ASCII minuscules et des chiffres, avec des mots séparés par un tiret et commençant par une lettre. Les valeurs sont des chaînes en lecture seule. Les nombres et les booléens liés avec `:data-...` sont convertis en texte. Une clé absente renvoie une chaîne vide. Modifiez la référence Vue d’origine pour changer la valeur.

Dans un événement, `target` correspond à la cible et `currentTarget` au contrôle qui porte le gestionnaire. Quand on clique sur un texte balisé à l’intérieur d’un bouton, utilisez `currentTarget.dataset` pour récupérer les données du bouton. Au clavier, le contrôle actif est la cible. Une référence d’élément accepte aussi `button.value.dataset.unitCode`.

## Limites

- Jusqu’à 12 étapes par sélecteur, 64 préfixes distincts avant un combinateur `+` ou `~` par application et 32 combinaisons par déclaration avec `var()`. Les groupes `:is`, `:not` et `:where` acceptent des sélecteurs composés sans combinateur à l’intérieur. Les chemins de `:has()` partagent 64 étapes. `::before` et `::after` sont refusés.
- Seuls les attributs acceptés par l’élément et les attributs `data-*` sont disponibles. Préférez `.active` ou `[class~="active"]` pour les listes de classes réactives.
- La réserve d’attributs personnalisés est allouée seulement quand elle est utilisée. Avec une capacité compilée de `N` éléments, elle contient au plus `4 × N` attributs et `4096 + 16 × N` unités de texte UTF-16, terminateurs compris. Un dépassement produit un diagnostic.
