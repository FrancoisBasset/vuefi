# Clavier, texte et pointeurs

Pour une expérience complète, essayez `npx vuefi new carnet -t editor`. Le [carnet Daybook](../examples/editor/App.vue) conserve un historique de douze modifications et un point de restauration en RAM. La touche F6 capture la version courante. Ctrl+Z annule et Ctrl+Y rétablit. Les données disparaissent en quittant l’application.

## Sélection et presse-papiers

Pour sélectionner les caractères affichés dans les paragraphes, les titres et les tableaux, essayez la [carte de vol](selection.md). Faites glisser sur plusieurs lignes, puis utilisez **Ctrl+C**. Dans un champ de texte, **Ctrl+V** colle ces lignes. Un champ simple remplace les sauts de ligne par des espaces.

```vue
<script setup>
const note = ref('Sélectionnez un mot.')
const field = ref(null)
const status = ref('Prêt')
function first() {
  field.value.setSelectionRange(0, 12)
  field.value.copy()
}
</script>

<template>
  <main>
    <textarea ref="field" rows="4" maxlength="1023" v-model="note" autofocus
      @select="status = $event.target.selectionEnd - $event.target.selectionStart + ' caractères'"
      @paste="status = 'Collage'" />
    <p>{{ status }}</p>
    <button @click="first">Copier le premier mot</button>
    <button @click="field.paste()">Coller</button>
    <output>{{ uefi.clipboard }}</output>
  </main>
</template>
```

| Action | Geste ou raccourci |
|---|---|
| Déplacer le point d’insertion | Clic, flèches, Début ou Fin. Ctrl+Gauche et Ctrl+Droite passent d’un mot à l’autre. |
| Sélectionner | Maintenir Maj pendant un déplacement, faire glisser la souris ou double-cliquer sur un mot. Ctrl+A sélectionne tout. |
| Copier, couper, coller | Ctrl+C, Ctrl+X, Ctrl+V. Ctrl+Inser, Maj+Suppr et Maj+Inser sont aussi disponibles. |
| Parcourir une zone de texte | Haut, Bas, Page précédente et Page suivante. Ctrl+Début et Ctrl+Fin visent le document entier. |
| Changer de contrôle | Tab ou Maj+Tab. Les flèches servent aussi à naviguer lorsque le contrôle ne les utilise pas. |

Les champs masqués par `type="password"` refusent copie et coupe. `readonly` autorise la sélection et la copie. Le presse-papiers est local à l’application, y compris dans l’aperçu. Il ne communique pas avec celui du poste de développement. `uefi.copy(texte)` le remplit et `uefi.clipboard` en lit le contenu.

Une référence vers un champ donne `selectionStart` et `selectionEnd`, en unités de texte, fin exclue. Les méthodes `select()`, `setSelectionRange(début, fin)`, `copy()`, `cut()` et `paste()` s’appliquent après reconstruction de la vue. Les événements `@select`, `@copy`, `@cut` et `@paste` exposent les bornes sur `$event.target`. `.prevent` annule l’opération de presse-papiers.

La capacité courante est de 255 unités par défaut. Un `maxlength` **littéral** compris entre 256 et 4 095 sur un `textarea` augmente les tampons de texte de l’application, y compris ceux des listes, des contrôles et du presse-papiers. La limite de chaque champ est indépendante. Préférez la plus petite capacité adaptée à votre usage.

## Touches et raccourcis

- Plusieurs gestionnaires du même événement sur un élément s’exécutent dans l’ordre du template si leurs filtres correspondent. Ainsi `@keydown` observe aussi un appui qui active `@keydown.v`. Avec Ctrl+S, les filtres `.s` et `.ctrl.s` correspondent tous les deux. Utilisez `.s.exact` pour réserver le premier à S sans modificateur.
- `.stop` empêche la remontée aux parents. `.once` s’applique à chaque gestionnaire séparément, jusqu’au démontage de l’élément. Masquer avec `v-show` conserve cet état. La limite est de 64 gestionnaires `.once` par élément.
- `@keydown.ctrl.s.exact.prevent="save"` exige Ctrl+S seul. `.shift`, `.ctrl`, `.alt` et `.meta` se combinent avec les filtres de touches. `.exact` écarte les modificateurs supplémentaires.
- `$event.key`, `keyCode`, `shiftKey`, `ctrlKey`, `altKey`, `metaKey` et `repeat` décrivent la frappe. `@keydown.repeat` filtre les répétitions. Les touches F1 à F12 portent les codes 65547 à 65558. Les flèches Haut, Bas, Gauche et Droite vont de 65536 à 65539.
- `uefi.isKeyDown('ArrowLeft')`, `uefi.isKeyDown('w')` ou `uefi.isKeyDown(code)` permettent de consulter les touches maintenues dans une boucle `onFrame`. Le moteur conserve jusqu’à 24 touches.
- La prévisualisation reçoit un relâchement du navigateur et libère les touches quand le canevas perd le focus. Certains raccourcis appartiennent au navigateur ou au système hôte.
- En UEFI, le moteur utilise [Simple Text Input Ex](https://uefi.org/specs/UEFI/2.10/12_Protocols_Console_Support.html) si le firmware le fournit, avec repli sur la console simple. Les modificateurs disponibles dépendent des pilotes. Le protocole fournit des frappes, sans relâchement physique pour chaque touche. VueFI estime `keyup` après 180 ms sans nouvelle frappe de la même touche. Une répétition lente peut donc créer plusieurs appuis. Prévoyez des contrôles à l’écran pour les commandes essentielles.

## Glisser et déposer

```vue
<script setup>
const value = ref('Déposez ici')
const over = ref(false)
function drop(event) {
  value.value = event.dataTransfer.data
  over.value = false
}
</script>

<template>
  <main>
    <button draggable="true" id="a" data-drag="Orion">Orion</button>
    <div :class="{ over }" @dragenter="over = true" @dragover.prevent
      @dragleave="over = false" @drop="drop">{{ value }}</div>
  </main>
</template>

<style>
button { cursor: grab; }
button:active { cursor: grabbing; }
div { padding: 28px; border: 1px solid #888; }
.over { background: #d7ffe8; }
</style>
```

Le déplacement commence à quatre pixels de l’appui. Avant ce seuil, le relâchement sur la source reste un clic. Les événements `dragstart`, `drag` et `dragend` visent la source. `dragenter`, `dragover`, `dragleave` et `drop` visent la destination. Le moteur transmet une copie de la chaîne `data-drag` ou, à défaut, la valeur ou l’identifiant du contrôle. `event.dragId` et `event.dataTransfer.id` identifient la source. Ces données restent dans l’application. Un `@drop` suffit pour recevoir le dépôt. Utilisez `@dragstart.prevent` pour refuser le départ.

## Souris et tactile

`@mousedown.right`, `@mouseup.right` et `@contextmenu` suivent le bouton secondaire quand il est exposé. `button` vaut 0 ou 2. `buttons` vaut 1 pour le bouton principal maintenu et 2 pour le secondaire. La molette produit `wheel` avec `deltaY`. Les mouvements du pointeur principal sont capturés sur la cible pressée. Pour une surface de dessin, utilisez `@pointerdown`, `@pointermove`, `@pointerup` et `@pointercancel`.

Les tablettes et écrans exposés par le protocole UEFI Absolute Pointer sont traités comme un contact unique. `touchstart`, `touchmove` et `touchend` accompagnent les événements de pointeur. `pointerType` vaut `touch` pour ce protocole et `mouse` pour une souris relative. La prévisualisation distingue le tactile et le stylet de la souris. Les gestes multipoints ne sont pas interprétés. La compatibilité d’un pavé tactile ou d’un écran réel reste à vérifier sur la machine cible.

- Dans [Axis](../examples/setup/App.vue), choisissez **Pointer** pour régler les deux curseurs.
- `uefi.setPointerSpeed(150, 50)` règle la sensibilité à 150 % et l’accélération à 50 % pour les souris relatives de cette session. Les intervalles sont respectivement de 10 à 500 et de 0 à 300. À 0, l’accélération est désactivée. Les deux valeurs par défaut sont de 100.
- `uefi.pointerSensitivity` et `uefi.pointerAcceleration` exposent les valeurs courantes. Les coordonnées absolues de l’aperçu, des tablettes et des écrans tactiles restent inchangées.
- La propriété CSS `cursor` accepte `auto`, `default`, `pointer`, `text`, `crosshair`, `move`, `grab`, `grabbing`, `ew-resize`, `ns-resize` et `none`. Pour un dessin local, utilisez `cursor: url("./pen.png") 2 14, crosshair` avec une image d’au plus 60 × 60 pixels. Le point actif doit se trouver dans l’image. Le coin supérieur gauche est utilisé si vous omettez les coordonnées.
