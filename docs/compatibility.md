# Compatibilité native

[HTML](#html) · [Champs](#champs) · [CSS](#css) · [Tailwind CSS](tailwind.md) · [Sélecteurs](#sélecteurs) · [Vue](#vue) · [Événements](#événements) · [Formats](#formats) · [SVG](#svg) · [MathML](#mathml) · [Matériel](#matériel)

Chaque ligne porte sur le comportement décrit. Par exemple, un formulaire valide les valeurs et appelle votre fonction locale. Il n’ouvre aucune connexion HTTP. La colonne **État** décrit le moteur utilisé dans l’EFI et dans l’aperçu. Les différences matérielles sont indiquées en fin de page.

| État | Signification |
| --- | --- |
| ✅ | Comportement indiqué implémenté et testé. |
| 🟡 | Sous-ensemble ou adaptation qui change sensiblement l’usage habituel. |
| 🔴 | Indisponible. |
| ⚠️ | Dépend des services ou périphériques exposés par le firmware. |
| 🧪 | Expérimental, à vérifier sur la cible avant diffusion. |

## HTML

Les balises de structure créent des boîtes dans l’arbre de rendu. D’autres, comme `head` ou `source`, sont traitées à la compilation. Les balises réservées à un parent doivent être placées dans son contexte, par exemple `tr` dans `tbody`. [Composer un document](documents.md).

| Balises | État | Comportement et référence |
| --- | --- | --- |
| `html`, `body` | ✅ | Conteneurs du document. La langue de la racine alimente `uefi.document.lang`. |
| `head`, `title`, `meta` | 🟡 | Métadonnées statiques accessibles par [`uefi.document`](documents.md#fichiers-et-métadonnées). |
| `base`, `link` | 🟡 | Dossier des ressources du projet et import d’une feuille de style locale. |
| `script`, `style` | 🟡 | Compilation de `script setup`, données JSON statiques et CSS local. |
| `noscript` | ✅ | Affiche son contenu, aucun interpréteur JavaScript dans l’application. |
| `template`, `slot` | ✅ | Composant, fragments conditionnels ou répétés, [emplacements nommés, paramètres scalaires et repli](documents.md#composants-et-emplacements). |
| `main`, `div`, `section`, `article`, `aside` | ✅ | Boîtes de mise en page, styles hérités et propagation des événements. |
| `header`, `footer`, `nav`, `hgroup`, `search` | ✅ | Regroupements. Le développeur définit l’action de recherche et les liens. |
| `h1`, `h2`, `h3`, `h4`, `h5`, `h6` | ✅ | Titres de taille décroissante. |
| `p`, `span`, `br`, `wbr`, `hr` | ✅ | [Paragraphes composés](documents.md#composer-une-ligne), sauts, coupures facultatives et filets. |
| `b`, `strong`, `i`, `em`, `u`, `s`, `small` | ✅ | Graisse, italique, soulignement, texte barré et corps réduit. |
| `mark`, `ins`, `del`, `sub`, `sup` | ✅ | Surlignage, modifications, indices et exposants. |
| `pre`, `code`, `kbd`, `samp`, `var` | ✅ | Espaces préservés, pas fixe ou italique. Un bloc `pre` long peut défiler. |
| `blockquote`, `q`, `cite`, `address`, `dfn`, `abbr` | ✅ | Retrait, guillemets, typographie et infobulles avec `title`. |
| `data`, `time` | 🟡 | Texte et valeur machine accessible via `$event.target.value`. Aucune conversion de fuseau. |
| `bdi`, `bdo` | 🟡 | [Direction automatique, isolation et ordre forcé](documents.md#sens-de-lecture). Composition bidirectionnelle Unicode incomplète. |
| `ruby`, `rt`, `rp` | 🟡 | Une annotation par base et parenthèses de secours masquées. |
| `ul`, `ol`, `li`, `menu` | ✅ | [Listes imbriquées](lists.md), puces, numérotation, départ, inversion et valeur individuelle. |
| `dl`, `dt`, `dd` | ✅ | Termes et descriptions indentées. |
| `a` | 🟡 | Ancre, [fichier du projet dans un cadre nommé](navigation.md), changement de vue ou lancement local d’un EFI. [Navigation](links.md). |
| `table`, `caption`, `thead`, `tbody`, `tfoot` | ✅ | [Tableaux](table.md) à légende, groupes et en-têtes fixes. |
| `tr`, `th`, `td` | ✅ | Lignes dynamiques, alignement, `colspan` et `rowspan`. Fusions limitées au groupe. |
| `colgroup`, `col` | 🟡 | Largeur et nombre de colonnes, jusqu’à 64 par tableau. |
| `form`, `fieldset`, `legend` | 🟡 | [Validation, soumission et réinitialisation locales](forms.md), groupe et titre. |
| `button`, `label` | ✅ | [Action, soumission, remise à zéro, association par imbrication ou identifiant](button.md). |
| `input` | ✅ | [22 types statiques](#champs), contraintes et modèle Vue. |
| `textarea` | ✅ | [Édition multiligne](textarea.md), sélection, défilement et presse-papiers interne. |
| `select`, `optgroup`, `option` | ✅ | [Choix simple ou multiple](choices.md), groupes, listes visibles avec `size`, valeurs et styles dynamiques. |
| `selectedcontent` | 🟡 | [Menu à choix unique](choices.md#personnaliser-le-choix-affiché). Reprise du texte, du style, des images et du SVG dans le bouton du `select`. Contenu non interactif. |
| `datalist` | ✅ | Propositions accessibles par `list`, avec saisie libre. |
| `output`, `progress`, `meter` | ✅ | [Résultat, progression déterminée ou animée et jauge à seuils](indicators.md). |
| `details`, `summary` | ✅ | [Panneau repliable](details.md), état ouvert et événement `toggle`. |
| `dialog` | ✅ | [Ouverture simple ou modale](dialog.md), retour du focus, annulation et fermeture. |
| `img` | 🟡 | [Images locales](images.md), SVG local ou [préparé par HTTPS](remote.md#svg-et-polices-hors-ligne) et [lecture sur disque ou par HTTP(S)](remote.md) de BMP, PNG, GIF et JPEG. |
| `picture`, `source` | 🟡 | [Sélection selon la fenêtre ou première source média locale reconnue](documents.md#images-et-navigation). |
| `figure`, `figcaption` | ✅ | Illustration et légende. |
| `map`, `area` | ✅ | Cibles rectangulaires, circulaires, polygonales ou par défaut en coordonnées d’origine. |
| `canvas` | 🟡 | [Contexte 2D](canvas.md), chemins, images, texte, transformations et pixels. Pas de WebGL. |
| `svg` | 🟡 | [Formes, groupes et tracés réactifs](#svg). |
| `math` | 🟡 | [MathML de présentation](#mathml). |
| `video` | 🟡 | [Lecture native](media.md) d’un média préparé, d’un [AVI Motion JPEG](avi.md) ou d’un [MP4, M4V ou MOV](mp4.md) sur disque. |
| `audio` | ⚠️ | [Lecteurs et mixage](audio.md), [crêtes des pistes préparées avec `peakAt`](studio.md). La sortie dépend d’un contrôleur compatible. |
| `track` | 🟡 | Jusqu’à 8 pistes WebVTT locales, sélection, langue et libellé. [Quatre répliques simultanées, styles, position et voix](captions.md). |
| `iframe` | 🟡 | [Vue ou ressource locale](navigation.md) avec événements isolés et remplacement du contenu par un lien. Mémoire partagée avec l’application. |
| `embed`, `object`, `param` | 🟡 | Texte, image, vue ou média local, repli sans `data` et paramètres de composant. Aucun greffon. |

## Champs

La colonne de gauche désigne l’attribut `type` de `input`. Les champs texte reconnaissent un [sous-ensemble de `pattern`](validation.md#formats-reconnus-par-pattern). Pour les contraintes, les raccourcis et les types de valeurs, voir [Formulaires](forms.md#les-22-types-dinput).

| Types | État | Valeur ou action |
| --- | --- | --- |
| `text`, `tel`, `search` | ✅ | [Texte, numéro de téléphone libre ou recherche avec effacement](fields.md). |
| `password` | 🟡 | Masquage visuel uniquement. N’y stockez pas de secret. |
| `email`, `url` | 🟡 | Vérification locale simplifiée. Listes d’adresses avec `multiple`. |
| `number`, `range` | 🟡 | Entier signé, bornes et pas. Curseur déplaçable pour `range`. |
| `checkbox`, `radio` | ✅ | Booléen, tableau de valeurs ou bouton de groupe. |
| `color` | ✅ | [Palette et mélangeur RVB](pickers.md), chaîne `#rrggbb`. |
| `date`, `month`, `week` | ✅ | Calendrier et chaînes ISO, semaines du lundi au dimanche. |
| `time`, `datetime-local` | ✅ | Horloge et calendrier, heure locale sans fuseau. |
| `file` | ⚠️ | [Choix d’un chemin](files.md) sur les volumes UEFI en lecture seule. |
| `hidden` | ✅ | Valeur conservée sans affichage ni focus. |
| `button`, `submit`, `reset`, `image` | ✅ | Action, validation, remise à zéro ou soumission par image locale. |

## CSS

La référence des [styles](styles.md) donne les valeurs admises, les unités et les limites. Sauf mention contraire, le moteur arrondit les longueurs au pixel. Le compilateur refuse les propriétés inconnues et les valeurs non prises en charge.

| Propriétés | État | Périmètre |
| --- | --- | --- |
| `display` | 🟡 | `block`, `flex`, `inline-flex`, `grid`, `inline-grid`, `inline`, `inline-block`, `none`. `inline-flex` peut se réduire au contenu. Le contenu en `inline-block` reste groupé dans un paragraphe. |
| `width`, `height`, `min-width`, `min-height`, `max-width`, `max-height` | 🟡 | Longueurs, pourcentages décimaux jusqu’à 500 %, `auto`, [tailles intrinsèques](flex.md) et [calculs et comparaisons de longueurs](responsive.md). |
| `box-sizing` | ✅ | `content-box` et `border-box`. Les anciens styles gardent leurs dimensions par défaut. |
| `aspect-ratio` | ✅ | Rapport positif pour la dimension automatique des conteneurs et médias. |
| `margin`, `margin-top`, `margin-right`, `margin-bottom`, `margin-left` | 🟡 | Longueurs, pourcentages signés, `auto`. Pas de fusion. |
| `padding`, `padding-top`, `padding-right`, `padding-bottom`, `padding-left` | ✅ | Une à quatre longueurs positives ou nulles. Pourcentages relatifs à la largeur. |
| `gap`, `row-gap`, `column-gap` | ✅ | Espacements par axe, en longueurs ou pourcentages. Sur hauteur indéterminée, pourcentage vertical nul. |
| `flex-direction`, `flex-wrap`, `flex-flow` | ✅ | Deux axes, sens inversés, retour à la ligne et ordre inversé des lignes. |
| `flex`, `flex-grow`, `flex-shrink`, `flex-basis`, `order` | 🟡 | [Base numérique ou liée au contenu](flex.md), minimum automatique, redistribution des tailles et ordre visuel. Axes horizontaux et verticaux fixes. |
| `justify-content`, `align-content`, `place-content` | ✅ | Placement des groupes de boîtes ou des pistes, [`safe` et `unsafe`](alignment.md). |
| `align-items`, `align-self`, `justify-items`, `justify-self`, `place-items`, `place-self` | 🟡 | Alignement des cellules et éléments, `self-start` et `self-end`. [Première ou dernière ligne de base en flex et grille](sizing.md). |
| `grid-template`, `grid-template-columns`, `grid-template-rows` | 🟡 | [Grilles](grid.md) à pistes fixes, relatives et fractionnaires, `repeat`, `minmax`, `min-content`, `max-content` et `fit-content()`. |
| `grid-auto-columns`, `grid-auto-rows`, `grid-auto-flow` | ✅ | Placement implicite ou dense par ligne ou colonne. |
| `grid-template-areas`, `grid-area` | ✅ | Rectangles nommés ou placement numérique. |
| `grid-column`, `grid-column-start`, `grid-column-end`, `grid-row`, `grid-row-start`, `grid-row-end` | ✅ | Départs, fins, indices négatifs et étendues. |
| `position`, `inset`, `left`, `right`, `top`, `bottom` | 🟡 | `static`, `relative`, `absolute`, `fixed` ou `sticky`, décalages fixes ou calculés par axe. [Placement hors flux dans les rangées flex, blocs et grilles](position.md). |
| `z-index` | 🟡 | Ordre entre frères, dialogues modaux prioritaires. |
| `overflow`, `overflow-x`, `overflow-y` | ✅ | Découpage et [défilement sur les deux axes](table.md). |
| `content` | 🟡 | [Chaînes, attributs et boîtes vides](generated.md) dans les pseudo-éléments. |
| `user-select` | 🟡 | [Sélection](selection.md) au pointeur par groupes, mots et paragraphes. Presse-papiers local. |
| `visibility`, `pointer-events` | 🟡 | Visible, caché ou [replié sur l’axe flex](alignment.md). Interactions activées ou neutralisées. |
| `cursor` | ✅ | [Formes natives, image et point actif](input.md#souris-et-tactile). |
| `list-style`, `list-style-type` | 🟡 | Marqueurs géométriques, lettres, nombres, chiffres romains ou aucun. |
| `border-spacing`, `vertical-align`, `empty-cells`, `caption-side` | ✅ | Espacements, alignement, masquage des cellules vides et légende au-dessus ou au-dessous du tableau. |
| `table-layout`, `border-collapse` | 🟡 | [Colonnes automatiques ou fixes et fusion des traits](timetable.md). La résolution des conflits porte sur les bordures des cellules. |
| `color`, `background-color` | ✅ | Hexadécimal, noms usuels, RGB, HSL et canal alpha. |
| `accent-color` | 🟡 | Couleur opaque ou `auto` pour les cases, radios, curseurs, jauges et lecteurs. |
| `background`, `background-image` | 🟡 | Couleur ou une seule couche, image, dégradé linéaire ou radial centré. |
| `background-repeat` | 🟡 | Une image répétée sur les deux axes, un seul ou aucun. |
| `background-size`, `object-fit` | ✅ | `fill`, `contain`, `cover`, `scale-down` ou `none`. |
| `object-position`, `background-position` | 🟡 | Mots-clés et pourcentages, sans décalages en pixels. |
| `opacity` | 🟡 | [Opacité du groupe](opacity.md) après composition des enfants. Les menus et barres de défilement ont leur propre passe. |
| `box-shadow`, `text-shadow` | 🟡 | Une ombre de boîte et une ombre de texte. |
| `border`, `border-width`, `border-style`, `border-color` | ✅ | Aucun trait, continu, double, pointillé ou tirets. |
| `border-top`, `border-right`, `border-bottom`, `border-left` | ✅ | Épaisseur, style et couleur d’un côté. |
| `border-top-width`, `border-right-width`, `border-bottom-width`, `border-left-width` | ✅ | Épaisseurs indépendantes jusqu’à 32 pixels. |
| `border-top-style`, `border-right-style`, `border-bottom-style`, `border-left-style` | ✅ | Motif indépendant par côté. |
| `border-top-color`, `border-right-color`, `border-bottom-color`, `border-left-color` | ✅ | Couleur indépendante par côté. |
| `border-radius`, `border-top-left-radius`, `border-top-right-radius`, `border-bottom-right-radius`, `border-bottom-left-radius` | 🟡 | Rayons circulaires par angle, arrondi maximal avec `50%`. |
| `outline`, `outline-width`, `outline-color`, `outline-offset`, `outline-style` | 🟡 | Indicateur de focus ou contour explicite. |
| `font-family`, `font-size`, `font-weight`, `font-style` | 🟡 | [Polices locales](styles.md#polices-locales), deux graisses, italique synthétique, 10 à 128 px et [pictogrammes monochromes](unicode.md). |
| `text-decoration-color`, `text-decoration-style`, `text-decoration-thickness`, `text-underline-offset` | 🟡 | Couleur, motif, épaisseur du trait et décalage du soulignement. |
| `text-decoration`, `text-decoration-line`, `text-transform` | 🟡 | Trait supérieur, médian ou inférieur et changement de casse latine. |
| `direction` | 🟡 | `ltr`, `rtl` sur les axes horizontaux, sens du texte, flex et grille. [Limites de la composition](documents.md#sens-de-lecture). |
| `text-align`, `line-height`, `letter-spacing` | ✅ | Alignement, hauteur des lignes et espacement entre caractères. |
| `white-space`, `text-overflow` | 🟡 | `normal`, `pre`, `pre-wrap`, `nowrap` et ellipse sur une ligne. |
| `transform`, `transform-origin` | 🟡 | [Transformations et centre en 2D](motion.md) avec coordonnées de pointage inversées. |
| `filter`, `backdrop-filter` | 🟡 | Filtres logiciels, coût proportionnel au nombre de pixels. |
| `transition`, `animation`, `animation-play-state` | 🟡 | [Transitions et images clés](motion.md) de propriétés interpolables sur horloge monotone. |
| `float`, `clear`, `perspective` | 🔴 | Hors du moteur 2D actuel. |

## Sélecteurs

Les règles restent locales à chaque composant. [Guide avec un thème interactif](selectors.md).

| Syntaxe | État | Portée |
| --- | --- | --- |
| `*`, `div`, `.classe`, `#id`, `[attr]` | ✅ | Balises, classes, identifiants, présence et comparaisons d’attributs. |
| Espace, `>`, `+`, `~`, virgule | ✅ | Descendants, enfants directs, frères suivants et listes. |
| `:root`, `:empty`, `:first-child`, `:last-child`, `:only-child`, `:nth-child`, `:nth-last-child` | ✅ | Éléments dans l’ordre du template courant. Les éléments masqués par `v-show` comptent. |
| `:first-of-type`, `:last-of-type`, `:only-of-type`, `:nth-of-type`, `:nth-last-of-type` | ✅ | Indices au sein d’une même balise. |
| `:hover`, `:active`, `:focus`, `:focus-visible`, `:focus-within` | ✅ | Survol, pression et navigation. |
| `:enabled`, `:disabled`, `:checked`, `:valid`, `:invalid`, `:required`, `:optional`, `:read-only`, `:read-write`, `:open` | ✅ | États des contrôles. |
| `:is`, `:not`, `:where` | 🟡 | Listes sans combinateur interne. |
| `--nom`, `var()`, `!important` | 🟡 | Cascade, héritage, repli et variantes connues du compilateur. |
| `@media`, `@font-face`, `@keyframes` | 🟡 | Dimensions, rapport largeur/hauteur et orientation de la surface, alternatives séparées par une virgule, polices locales et animations. |
| `:has` | 🟡 | [Relations entre éléments](relations.md), quatre combinateurs, 64 étapes par application, sans imbrication. |
| `:in-range`, `:out-of-range`, `:placeholder-shown` | ✅ | [Bornes des champs et affichage de l’aide](relations.md#états-utiles). |
| `::before`, `::after` | 🟡 | [Contenu généré](generated.md) sur les boîtes et libellés, hors éléments remplacés et structures spécialisées. |

## Vue

VueFI vérifie les expressions avant d’appeler le compilateur natif. Consultez la [syntaxe](syntax.md) et les [exemples de réactivité](reactivity.md).

| Directives et API | État | Périmètre |
| --- | --- | --- |
| Imports JS, TS, JSON, npm, HTTPS | 🟡 | [Fonctions et exports compilables, adaptateurs partiels et cache](modules.md). |
| `requestAnimationFrame` et `cancelAnimationFrame` | 🟡 | [Rappels synchrones](three.md#un-cube-dans-appvue), annulés à la sortie de la vue. |
| `three` | 🟡 | [Rastérisation CPU et géométries natives](three.md). Aucun contexte WebGL. |
| `v-if`, `v-else-if`, `v-else` | ✅ | Branches adjacentes dans une racine stable. |
| `v-show`, `v-text`, `v-pre` | ✅ | Visibilité, texte calculé ou accolades littérales. |
| `v-for`, `:key` | 🟡 | Compteur, tableau typé, liste de fichiers ou de volumes et clé scalaire. |
| `v-bind`, `:class`, `:style` | 🟡 | Liaison typée, noms statiques, tableaux, objets et conditions. Raccourci `:`. |
| `v-on` | 🟡 | Noms statiques, objet de gestionnaires et modificateurs documentés. Raccourci `@`. |
| `v-model` | 🟡 | [Contrôles](forms.md) et modèles de composants nommés. `.trim`, `.number`, `.lazy` selon le champ. |
| `v-slot` | 🟡 | Défaut, noms statiques et valeurs scalaires. Raccourci `#`. |
| `ref`, `reactive`, `computed` | 🟡 | Valeurs typées, objets et tableaux bornés, références d’éléments, [listes de lecteurs](media.md#lecteurs-dans-une-boucle) et expressions calculées. |
| `watch`, `watchEffect` | 🟡 | Références, dépendances lues et effets synchrones. |
| `onMounted`, `onUnmounted`, `onTick`, `onFrame`, `requestAnimationFrame` | 🟡 | [Cycle de vie](graphics.md#cycle-de-vie), horloge et rappels de dessin. |
| `defineProps`, `defineEmits` | 🟡 | [Propriétés obligatoires](syntax.md#composants-et-événements) scalaires ou listes en lecture seule, déclarées par nom ou par type. Un événement peut transmettre une valeur scalaire. |
| `RouterView`, `RouterLink` | 🟡 | [Pages natives](routing.md), vues imbriquées, classes actives, dispositions et transitions `out-in`. |
| `useRouter`, `useRoute`, `definePageMeta` | 🟡 | [Paramètres, requêtes, fragments et gardes synchrones](routing.md). Historique de 64 visites. |
| `component`, `Transition` | 🟡 | Alternatives connues à la compilation et [transition d’un enfant natif](motion.md). |
| `v-html`, `v-once`, `v-memo`, `v-cloak`, `Teleport`, `Suspense`, `KeepAlive` | 🔴 | Pas de HTML injecté à l’exécution ni de ces directives ou composants intégrés. |

## Événements

Ajoutez le préfixe `@`. Les [gestes et raccourcis](input.md) dépendent du pilote d’entrée. [Champs et modificateurs](forms.md#événements) · [Temps et événements du lecteur](media.md#programmer-les-commandes).

| Événements | État | Déclenchement |
| --- | --- | --- |
| `click`, `dblclick` | 🟡 | Activation à l’appui, double-clic selon délai et position. |
| `contextmenu`, `wheel` | ⚠️ | Bouton secondaire et molette si le protocole remonte ces données. |
| `focus`, `blur`, `select` | ✅ | Focus, départ du champ et sélection de texte. |
| `input`, `change` | ✅ | Mise à jour et validation d’une valeur de contrôle. |
| `submit`, `reset`, `invalid` | ✅ | [Validation](validation.md) et traitement local du formulaire. |
| `toggle`, `close`, `cancel` | ✅ | Ouverture de panneau, fermeture et annulation de dialogue. |
| `keydown`, `keypress`, `keyup` | ⚠️ | Appui, caractère et relâchement. Relâchement estimé si le firmware transmet seulement les frappes. |
| `mouseenter`, `mouseleave`, `mouseover`, `mouseout`, `mousemove`, `mousedown`, `mouseup` | ✅ | Survol, mouvement et boutons dans les coordonnées de l’écran ou du contrôle. |
| `pointerenter`, `pointerleave`, `pointermove`, `pointerdown`, `pointerup`, `pointercancel` | 🟡 | Un pointeur actif. Annulation d’un glissement. |
| `touchstart`, `touchmove`, `touchend` | ⚠️ | Un seul contact absolu. |
| `copy`, `cut`, `paste` | 🟡 | Presse-papiers de la session, distinct de celui du poste hôte. |
| `dragstart`, `drag`, `dragenter`, `dragover`, `dragleave`, `drop`, `dragend` | 🟡 | Glissement local et données texte. |
| `scroll` | ✅ | Position après le déplacement et la mise en page. |
| `animationstart`, `animationiteration`, `animationend`, `transitionstart`, `transitionend` | ✅ | Notifications des animations et transitions natives. |
| `draw` | ✅ | Fonction synchrone de dessin du Canvas. |
| `load`, `error` | 🟡 | Chargement d’une image, d’un cadre ou d’un lecteur. Erreur sur une image ou un lecteur. |
| `buffering`, `canplay`, `progress` | 🟡 | [Attente, disponibilité et octets reçus](streaming.md) pour les lecteurs audio et vidéo en réseau. |
| `loadedmetadata`, `play`, `pause`, `ended`, `timeupdate` | ✅ | Métadonnées, lecture, fin sans boucle et position périodique. |
| `cuechange`, `trackchange` | ✅ | Texte en cours et sélection de la piste sur `video`. |
| `seeking`, `seeked`, `volumechange`, `ratechange` | ✅ | Déplacement, volume, sourdine et vitesse. |
| `online`, `offline` | 🔴 | Pour les changements de connexion, utilisez les fonctions [onOnline et onOffline](network.md#réactivité) dans le script. |
| `popstate` | 🔴 | Pas d’historique de navigateur. |

## Formats

Un **`src`** local désigne un fichier du projet à compiler. Une URL ouvre une [ressource distante](remote.md) ou un [média sur le réseau](streaming.md). **`direct src`** conserve [le fichier du projet dans son format original](media.md#conserver-le-fichier-original) et utilise le lecteur natif. **`:file`** lit un chemin pendant l’exécution. Pour un codec non pris en charge par le [lecteur direct](mp4.md), utilisez [`vuefi media`](media.md) pour préparer un fichier VFM à ajouter plus tard. Ni FFmpeg ni un système d’exploitation ne sont nécessaires au démarrage.

| Extensions | État | Chemin de lecture |
| --- | --- | --- |
| `.mp4`, `.mov`, `.m4v` | 🟡 | [Conversion avec FFmpeg](media.md) par `src`. En direct, [H.264 Baseline ou Motion JPEG](mp4.md) avec son AAC-LC facultatif, ou [piste AAC-LC seule](audio.md#ouvrir-un-m4a). |
| `.webm`, `.mkv`, `.ogv` | ✅ | [Conversion vidéo avec FFmpeg](media.md) par `src`, lecture des images compressées dans le firmware. |
| `.gif` | ✅ | Conversion vidéo par `src`, [animation et transparence sur disque](images.md#animer-un-gif-depuis-une-clé) avec `<img :file>`. |
| `.mp3` | ✅ | Conversion par `src` ou [décodage natif à partir du disque](audio.md#ouvrir-un-mp3-depuis-une-clé) par `:file`. [Radio en direct](radio.md) par `useRadio()`. |
| `.ogg`, `.oga` | ✅ | Conversion par `src` ou [lecture native de Vorbis](audio.md#ouvrir-un-ogg-vorbis) par `:file`. |
| `.aac` | ✅ | Conversion par `src` ou [lecture native AAC-LC dans ADTS](audio.md#ouvrir-un-aac-depuis-une-clé) par `:file`. |
| `.m4a` | ✅ | Conversion par `src` ou [lecture directe de la première piste AAC-LC](audio.md#ouvrir-un-m4a) par `<audio :file>`. |
| `.opus`, `.flac` | ✅ | [Conversion audio avec FFmpeg](audio.md) par `src`. |
| `.wav` | ✅ | Conversion par `src` ou [lecture native](audio.md#précision-des-fichiers-wav) par `:file`, mono ou stéréo, entier 8 à 32 bits ou flottant 32 et 64 bits. |
| `.avi` | 🟡 | Conversion par `src` ou [lecture directe](avi.md) des AVI Motion JPEG avec piste PCM facultative. |
| `.vfm` | ✅ | Lecture indexée VFM1, VFM2 et [VFM3 avec images JPEG](media.md#réduire-la-taille-dun-film) par `:file` ou distribution externe sur l’ISO. |
| `.vtt` | 🟡 | Jusqu’à 512 intervalles et 3 lignes par entrée. [Placement et styles horizontaux](captions.md). |
| `.png` | ✅ | [PNG avec transparence](images.md) par `src` ou `:file`. |
| `.jpg`, `.jpeg` | ✅ | Conversion par `src` ou [lecture native sur un volume](images.md) par `:file`. |
| `.webp` | ✅ | Image fixe locale convertie avec FFmpeg. |
| `.bmp` | ✅ | Conversion ou [ouverture native après le démarrage](images.md). |
| `.svg` | 🟡 | Fichier vectoriel autonome et statique. Pour les liaisons, utilisez le SVG en ligne. |
| `.ttf`, `.otf`, `.woff` | 🟡 | [Polices locales](styles.md#polices-locales) préparées avec un sous-ensemble de glyphes. |
| `.woff2`, `.pdf`, `.m3u8` | 🔴 | Pas de décodeur pour ces formats. |

La présence d’une extension dans ce tableau ne garantit pas la disponibilité de tous les codecs de ce conteneur dans votre installation de FFmpeg. La commande `vuefi doctor` aide à vérifier les outils installés.

## SVG

[Exemple interactif, projections et masques](svg.md) · [Formes, remplissage et tracés](graphics.md#svg).

| Balises | État | Périmètre |
| --- | --- | --- |
| `svg`, `g`, `defs`, `symbol`, `use` | 🟡 | Projection, groupes, définitions et références locales. |
| `rect`, `circle`, `ellipse`, `line`, `polyline`, `polygon` | ✅ | Géométrie, remplissage, traits et événements. |
| `path` | 🟡 | [Courbes, arcs et pointillés réactifs](svg.md). La suite des commandes reste connue à la compilation. |
| `text`, `title`, `desc` | 🟡 | Texte simple, titre et description à la racine. |
| `image` | 🟡 | Ressource locale pour un SVG écrit dans le template. |
| `linearGradient`, `radialGradient`, `stop` | ✅ | Dégradés, foyer, rayons, transformation et répétition. |
| `clipPath`, `mask` | 🟡 | Découpage et masques locaux par alpha ou luminance. |
| `animate`, `filter`, `foreignObject` | 🔴 | Utilisez les liaisons Vue pour piloter une forme. |

## MathML

[Exemple de formule réactive](math.md).

| Balises | État | Périmètre |
| --- | --- | --- |
| `math`, `mrow`, `mstyle`, `mi`, `mn`, `mo`, `mtext`, `ms` | 🟡 | Présentation des groupes et jetons. Aucun calcul symbolique. |
| `mfrac`, `msqrt`, `mroot`, `msub`, `msup`, `msubsup`, `munder`, `mover`, `munderover` | ✅ | Fractions, racines, indices, exposants et limites. |
| `mtable`, `mtr`, `mtd` | 🟡 | Matrices simples par le moteur de tableaux. |
| `semantics`, `annotation` | 🟡 | Affichage de la première expression. Les annotations textuelles restent hors du rendu. |

## Matériel

| Cible | État | Validation et limites |
| --- | --- | --- |
| Aperçu de développement | ✅ | Même moteur C compilé en WebAssembly. Volumes de démonstration et sortie Web Audio après interaction. |
| QEMU et OVMF x64 | ✅ | [Démarrages et interactions automatisés](../test/firmware.qemu.js), comparaison de pixels, fichiers, vidéo et captures PCM. |
| VirtualBox EFI x64 | ✅ | [Lecture vidéo et vérification des deux canaux](../test/virtualbox.js) sur Intel HD Audio et AC97. |
| PC physique UEFI x64 | ⚠️ | [Procédure d’essai](uefi.md). Les nouveaux pilotes et le rendu sur matériel réel restent à valider. |
| USB Audio Class 1 | 🧪 | [Sous-ensemble stéréo 48 kHz](audio.md#casque-et-haut-parleurs-usb). Émission vérifiée par double de protocole. OVMF refuse le transfert isochrone. |
| Audio I/O du firmware | 🧪 | [Révision 4](audio.md#si-le-firmware-fournit-déjà-une-sortie), stéréo 16 bits à 48 ou 44,1 kHz. Mesure analogique sous OVMF avec AudioDxe 1.0.8. |
| Audio Intel HD Audio et AC97 | 🧪 | [Pilotes natifs](audio.md) vérifiés sur contrôleurs émulés. En l’absence de sortie, les interactions et la vidéo restent disponibles. |
| Écran tactile et souris physiques | ⚠️ | Protocole absolu, relatif ou souris USB HID accessible. Le firmware détermine les données disponibles. |
| BIOS classique, UEFI IA32 ou ARM64 | 🔴 | Les images ciblent x86-64 UEFI. |

Le [test de cohérence](../test/compatibility.test.js) vérifie que les entrées reconnues par le compilateur ont un statut dans ces tableaux. Les tests de comportement sont distincts. Voir les [commandes de validation](../CONTRIBUTING.md) et les [mesures de performances](performance.md).
