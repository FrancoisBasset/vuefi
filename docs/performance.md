# Mesurer le rendu et la mémoire

Lancez `npm run benchmark` dans un clone après `npm ci`, avec FFmpeg, QEMU et OVMF. Fermez les autres machines virtuelles pour faciliter la comparaison. Le test démarre une [application de mesure](../test/fixtures/performance.vue) depuis son ISO. Il n’installe aucun pilote sur le poste hôte.

## Ce que mesure le test

- Le premier écran simule un petit compteur animé. Le second ajoute le film de `cinema` affiché sur 800 × 450 pixels, sans sortie audio. `F3` anime deux surfaces de 210 × 210 pixels, un SVG et un Canvas. `F4` les anime en même temps que le film.
- Pour un essai HD, utilisez `VUEFI_BENCH_HD=1 npm run benchmark`. Le test prépare un carré mobile sur deux aplats de couleur, encodé en 1280 × 720 à 30 images par seconde et lu depuis un fichier VFM externe. L’affichage reste de 800 × 450 pixels.
- Après 500 ms de démarrage, l’application compte ses appels à `onFrame` pendant au moins 4 secondes. Elle cumule les millisecondes réellement écoulées et mémorise le plus grand intervalle observé. Les barres de résultat indiquent le nombre d’appels, les centièmes de seconde, le plus long intervalle en millisecondes et les Mio de pages conventionnelles libres et le nombre de changements d’indice d’image vidéo augmenté de un. Le test [lit ces mesures à l’écran](../test/performance.js) via QMP.
- Le nombre d’appels par seconde inclut la reconstruction de l’interface, le dessin et l’attente du firmware. La minuterie demande un réveil toutes les 20 ms. Le clip standard est converti à 24 images par seconde. Le compteur séparé de changements d’indice relève la propriété `currentFrame` à chaque appel et compte au maximum un changement par appel. Il ne mesure pas directement le signal envoyé à un écran physique. L’interface peut recevoir plusieurs appels pendant la durée d’une même image vidéo.
- Pour l’aperçu, le test mesure 180 appels au même code compilé en WebAssembly avec un pas de 20 ms après 30 appels de chauffe. Ce temps inclut la génération des pixels. Le transfert final sur le Canvas du navigateur est mesuré séparément si vous utilisez les outils du navigateur.
- Le poids du fichier EFI et le champ PE `SizeOfImage` distinguent les données distribuées de l’espace réservé pour le code et les données en mémoire. Les tampons de l’écran, les fichiers et le pilote audio demandent des allocations supplémentaires.

## Comparer la cadence du son et de l’image

Dans un clone avec QEMU et OVMF, exécutez `npm run benchmark:sync` pour compiler [Signal check](testcard.md) et démarrer son ISO avec Intel HD Audio puis AC97. Si vous avez déjà décompressé le [kit](kit.md), `npm run benchmark:sync -- ./kit/testcard.iso` lit cette image directement. La machine virtuelle utilise une sortie WAV temporaire. Elle n’ouvre ni microphone ni haut-parleur sur l’hôte.

Le [test](../test/sync.js) échantillonne les couleurs de la mire et vérifie l’alternance des deux canaux. Comme la première image est déjà éclairée en pause, il écarte la première impulsion. Il suit les douze suivantes et vérifie l’ordre des six repères sur deux passages. Chaque impulsion lumineuse dure trois images, soit 125 ms.

- `QMP` donne le temps observé entre le premier et le douzième éclair retenus, environ 11 000 ms. Le test place le début de l’éclair au milieu de l’intervalle entre les captures sombre et claire. `widest sampling bracket` donne la plus grande largeur de ces intervalles.
- `WAV` donne la même durée dans le signal PCM enregistré sur la carte virtuelle, à 48 kHz. `max relative drift` indique le plus grand écart entre les temps écoulés depuis le premier repère de chaque série.
- Cet écart inclut le temps de rendu et l’incertitude de capture. Il ne mesure pas le décalage initial entre les sorties, le retard d’un moniteur ou celui des haut-parleurs. Un hôte occupé peut manquer un éclair ou perdre des échantillons. Fermez les autres VM et les compilations avant de comparer plusieurs mesures.

Le [test déterministe](../test/direct.test.js) parcourt également les 144 images dans l’aperçu à horloge contrôlée. Il contrôle la pointe de l’aiguille, l’allumage du centre et les deux canaux audio à chaque image, y compris au retour en début de boucle.

## Un exemple de comparaison

Médianes de trois passages alternés par version sur le même poste Linux x64, QEMU 11.2 TCG, OVMF, 256 Mio, 1280 × 800, Node 24. Le même test a été exécuté avec le moteur 0.16.0 et avec le nouveau chemin de transfert et de mise à l’échelle de 0.17.0 en cours de développement. Aucune autre compilation n’était lancée en parallèle. Ces résultats illustrent le coût de cette scène dans cette VM. La cadence sur une autre machine dépend de son matériel et de son firmware.

| Mesure | 0.16.0 | Avec les optimisations de 0.17.0 |
| --- | ---: | ---: |
| Mises à jour de l’interface par seconde, compteur | 8,7 | 49,9 |
| Mises à jour de l’interface par seconde, film | 5,1 | 49,9 |
| Médiane des trois intervalles maximaux, film | 215 ms | 23 ms |
| Appel WebAssembly médian, compteur | 6,75 ms | 1,11 ms |
| Appel WebAssembly médian, film | 13,33 ms | 1,63 ms |
| Pages libres au démarrage de la mesure | 196 Mio | 192 Mio |
| `SizeOfImage` du modèle `counter` | 999 424 octets | 548 864 octets |

Les extrêmes légèrement au-dessus de 50 appels/s proviennent de la granularité de l’horloge et de la barre des centièmes de seconde. Pour reproduire la comparaison, utilisez le même fichier de test et le même composant de mesure dans les deux copies du dépôt.

## Lecture HD depuis une ISO

Trois passages alternés sur le même poste Linux x64, QEMU TCG, OVMF, 256 Mio, surface GOP de 1280 × 800. La seule différence entre les deux exécutables de test était le traitement des blocs de pixels du [décodeur](../runtime/frames.h). Les appels de l’interface et les changements de l’indice vidéo sont comptés séparément. Voici les médianes de ces essais.

| Mesure pendant la lecture | Boucle scalaire | Blocs SSE2 de 32 pixels |
| --- | ---: | ---: |
| Appels de l’interface par seconde | 37,2 | 44,4 |
| Changements d’indice vidéo par seconde | 30,0 | 29,9 |
| Plus long intervalle entre deux appels | 35 ms | 26 ms |
| Mémoire conventionnelle libre au démarrage | 192 Mio | 192 Mio |
| Espace réservé par le PE | 5 111 808 octets | 5 111 808 octets |

Le test utilise une animation synthétique de trois secondes en boucle, sans sortie audio. Ses grands aplats favorisent la compression. Un plan photographique complexe demande plus de lectures sur le disque. La mesure de mémoire au démarrage inclut les réserves du programme et de l’affichage. Elle précède l’ouverture du flux. Les [tampons supplémentaires](media.md#pourquoi-cette-architecture) restent bornés indépendamment de la durée du film.

## Coûts du rendu

Un tampon de 32 bits par pixel contient la scène. Si la mémoire le permet, VueFI en alloue un second pour comparer les rendus complets [par bandes de 16 lignes](../runtime/damage.h). Cela représente 3,91 Mio supplémentaires en 1280 × 800. Les bandes voisines sont regroupées quand le surcoût reste inférieur à 2 048 pixels. Le [transfert GOP](../runtime/scanout.h) saute les images identiques. Le dessin logiciel de la scène et la comparaison gardent un coût même en l’absence de transfert.

Le second tampon est facultatif. Il est limité à 32 Mio et laisse une réserve d’environ 32 Mio au démarrage. VueFI le libère avant le lancement d’une autre application EFI et réaffiche tout l’écran au retour. Si la première allocation de l’écran échoue, l’application rend l’erreur au firmware. En cas d’échec de la seconde, elle continue avec des transferts complets. Un mouvement du pointeur seul reste limité aux deux emplacements successifs du curseur.

L’aperçu réutilise le tableau RGBA du client pour calculer le rectangle modifié. Les navigateurs restent libres d’optimiser leur propre affichage.

## Adapter une application

1. Observez les intervalles réels avec [Frame monitor](../examples/pulse/App.vue). Dans un projet, mesurez les durées reçues par `onFrame(ms => …)`. Basez les déplacements sur le temps écoulé.
2. Préférez un dessin au montage pour un fond Canvas fixe. Un gestionnaire `@draw` est réexécuté lors du rendu.
3. Limitez les grandes zones à dégradé radial, les filtres superposés et les images fréquemment redimensionnées sur un firmware lent.
4. Si le volume ou le temps de chargement devient gênant, utilisez les [médias externes](media.md) et copiez tout `dist/EFI`. L’ISO contient ces ressources.
5. Le compilateur compte les sites de rendu et les multiplicités des boucles statiques. Une boucle de taille inconnue conserve la borne de 512 éléments. Une application sans vidéo écarte le décodeur d’images vidéo et ses tampons. Une application sans son ni consultation du périphérique audio écarte aussi le pilote.

## Taille des vidéos

`npm run benchmark:media` compare l'ancien encodage, la compression adaptative et les JPEG indexés sur les mêmes sources. Le [script](../test/compression.js) utilise le film de `cinema`, une scène générée en RGB et quatre mires de FFmpeg. Il vérifie la durée, le nombre d'images, l'identité des échantillons audio et l'absence de surcoût des données adaptatives par rapport à VFM1. La colonne JPEG mesure une compression avec perte. Le test de fidélité [compare les pixels à une référence indépendante](../test/jpeg.test.js). Les chiffres ci-dessous représentent les octets d'image, hors en-tête, index et PCM. La réduction du poids de l'ISO peut être moindre, notamment à cause de l'alignement des partitions.

| Source | VFM1 | Adaptatif | Gain adaptatif sur VFM1 | JPEG |
| --- | ---: | ---: | ---: | ---: |
| Film du modèle | 2 652 470 | 2 511 946 | 5,3 % | 758 478 |
| Carré sur une trame répétée | 1 891 060 | 70 912 | 96,3 % | 633 398 |
| Barres et compteur | 1 926 726 | 58 312 | 97,0 % | 510 154 |
| Mire mobile | 1 526 402 | 663 662 | 56,5 % | 625 880 |
| Fractale animée | 7 043 364 | 5 203 176 | 26,1 % | 850 700 |
| Dégradé en rotation | 2 269 678 | 394 062 | 82,6 % | 136 244 |

Ces chiffres sont reproductibles sur le poste de mesure. Le résultat varie avec le contenu, le profil et la version de FFmpeg. Une prise de vue bruitée peut n'offrir aucune répétition réutilisable. La conversion compare les candidats sur l'hôte, ce qui ajoute du calcul pendant le build. Les [tests du décodeur](../test/phrases.test.js) vérifient les pixels après retour en arrière et lors de la lecture simultanée de deux vidéos.

## Coût du JPEG sur une scène détaillée

Pour comparer les deux encodages, lancez `VUEFI_BENCH_VIDEO=adaptive npm run benchmark` puis `VUEFI_BENCH_VIDEO=jpeg npm run benchmark`. Le test génère quatre secondes de zoom sur une fractale de Mandelbrot en 480 × 270 à 24 images/s. Le film est lu sur l’ISO, sans périphérique audio. Voici les médianes de trois passages alternés par réglage dans QEMU TCG avec 256 Mio et un affichage de 1280 × 800.

| Mesure | Adaptatif | JPEG |
| --- | ---: | ---: |
| Changements d’image par seconde, film | 24,2 | 24,0 |
| Appels `onFrame` par seconde, film | 44,4 | 28,7 |
| Changements d’image par seconde avec Canvas et SVG animés | 24,0 | 20,0 |
| Place libre relevée par le firmware | 195 Mio | 195 Mio |
| Taille du lecteur EFI sans le film | 163 328 octets | 228 864 octets |
| `SizeOfImage` du lecteur | 1 785 856 octets | 1 867 776 octets |

L’écart de poids du lecteur apparaît une fois par application. Le JPEG réduit nettement les données de cette scène. Sur une machine lente, les mises à jour de la scène graphique et le décodage peuvent dépasser le temps disponible par image. Essayez alors `quality="compact"`, réduisez `fps` ou gardez la compression adaptative lorsque le support est assez rapide.

## Vidéo et tracés simultanés

Les scènes F3 et F4 du [banc d’essai](../test/fixtures/performance.vue) ajoutent des courbes, des pointillés, un dégradé radial et des tracés translucides en mouvement. On compare deux constructions de la version 0.32 avec les mêmes primitives, avant et après optimisation de la rastérisation. Médianes de trois passages alternés sous QEMU TCG, 256 Mio, écran de 1280 × 800, sans sortie audio. Le film synthétique défile à 30 images/s en 1280 × 720.

| Mesure | Avant | Après |
| --- | ---: | ---: |
| Appels `onFrame` par seconde, tracés seuls | 21,4 | 35,1 |
| Appels `onFrame` par seconde, film et tracés | 20,4 | 31,2 |
| Changements d’image vidéo par seconde, film et tracés | 20,4 | 29,9 |
| Mémoire conventionnelle libre au démarrage | 191 Mio | 191 Mio |
| Temps médian par `advance(20)` dans le moteur WebAssembly, film et tracés | 4,80 ms | 3,24 ms |

Le remplissage réutilise les arêtes actives d’une ligne à l’autre. Les couleurs du dégradé sont calculées par plages et les opérations sur les pixels contigus utilisent des copies groupées. Les changements mesurés concernent l’index de l’image dans le lecteur. La fréquence de rafraîchissement physique du moniteur et les performances d’un autre firmware peuvent différer.

## Lecteur GIF à la demande

Les mesures x64 suivantes portent sur le même projet vide contenant un ou quatre `<img :file="''" />` dans `main`. Le compteur est le modèle `counter`. La taille sur disque est celle de `BOOTX64.EFI`. La taille au chargement est `SizeOfImage` dans l’en-tête PE, avant la création du tampon graphique ou l’ouverture de fichiers. Toutes les valeurs sont en octets.

| Composant | 0.40, fichier | 0.41, fichier | 0.40, chargement | 0.41, chargement |
| --- | ---: | ---: | ---: | ---: |
| Compteur | 179 200 | 179 200 | 548 864 | 548 864 |
| Une image de volume | 244 736 | 265 728 | 581 632 | 602 112 |
| Quatre images de volume | 245 248 | 266 240 | 585 728 | 602 112 |

Dans le firmware, le lecteur réserve le décodeur GIF et sa fenêtre de 64 Kio à l’ouverture du fichier. Une première version à quatre décodeurs préalloués occupait 1 126 400 octets au chargement. L’image courante utilise quatre octets par pixel. Le lecteur ne conserve une copie du rectangle modifié que lorsque le mode de disposition demande de rétablir les pixels précédents. Il garde assez de place pour le plus grand rectangle rencontré jusqu’à la fermeture du fichier. L’aperçu WebAssembly utilise des réserves fixes distinctes, sans import de fonction d’allocation.

Le test `node test/gif.test.js` compare chaque pixel des 48 images de [l’animation livrée](images.md#animer-un-gif-depuis-une-clé) à un décodage indépendant par FFmpeg. Il effectue la même comparaison sur leur copie dans un Canvas, puis vérifie le retour à l’image initiale.

## Opacité de groupe

Pour reproduire la scène sur un hôte Linux, lancez `VUEFI_BENCH_HD=1 VUEFI_BENCH_FADE=1 npm run benchmark`. Le test applique `opacity: 0.5` à la boîte du film et des dessins. Il vérifie encore le changement des images et la couleur mélangée d’une forme SVG.

Trois exécutions alternées par variante sur le même poste, sous QEMU TCG avec OVMF, 256 Mio, surface de 1 280 × 800 et sans périphérique sonore. La source est le film de mesure 1 280 × 720 à 30 images/s, affiché sur 800 × 450. Les deux variantes composent le groupe entier. La première utilise le chemin général de rotation et de filtrage. La seconde mélange directement les lignes alignées et préserve les copies de lignes du lecteur vidéo. Le tableau donne les médianes de ces trois passages.

| Scène | Images vidéo différentes/s, chemin général | Images vidéo différentes/s, lignes alignées | Calcul médian d’une image dans l’aperçu, général puis aligné |
| --- | ---: | ---: | ---: |
| Film | 5,7 | 30,0 | 15,21 puis 4,00 ms |
| Film, SVG et Canvas | 4,4 | 25,4 | 18,18 puis 5,86 ms |
| SVG et Canvas seuls | — | — | 4,33 puis 3,02 ms |

Les deux variantes indiquaient 191 Mio disponibles au démarrage. Il s’agit du relevé initial, avant l’activation du groupe. La [réserve de composition](opacity.md) est ensuite dimensionnée à la demande. Les essais natifs couvrent les 256 niveaux d’opacité, les lignes non alignées, la conservation de la surface parente quand la réserve grandit et les refus d’allocation. Les temps dépendent du processeur, du contenu, de la taille des surfaces et du firmware.

## Rechargement de l’aperçu

Exécutez `npm run benchmark:dev` pour quatre projets ou `npm run benchmark:dev -- --all` pour tous les modèles. Le [test](../test/reload.js) crée un dossier temporaire par projet. Il modifie la première couleur de fond cinq fois après le démarrage. Il contrôle ensuite les pixels, le texte et les positions à 800 × 600 et à 1280 × 800, à trois instants. Sur les 25 modèles disponibles au moment de ce relevé (0.44.0), la mise à jour en place et le module lié avec le cache ont donné le même résultat qu’une compilation complète.

Mesures sur Linux x64 avec Node 24, la chaîne native du paquet et FFmpeg. Chaque temps va de l’appel au compilateur jusqu’à la validation du module WebAssembly. Le relevé exclut la détection des fichiers, le réseau local et l’affichage. La colonne **Retouche** donne la médiane des cinq essais. La colonne **Sans cache** reprend la dernière couleur avec une compilation indépendante.

| Projet | Démarrage | Retouche | Sans cache | Table transmise | Code et médias conservés |
| --- | ---: | ---: | ---: | ---: | ---: |
| `counter` | 1424 ms | 31 ms | 1274 ms | 604 o | 526 Kio |
| `audio` | 2449 ms | 52 ms | 2294 ms | 868 o | 10259 Kio |
| `cinema` | 2072 ms | 60 ms | 1963 ms | 524 o | 7191 Kio |
| `studio` | 4822 ms | 66 ms | 4591 ms | 2536 o | 16761 Kio |
| `library` | 7058 ms | 67 ms | 6606 ms | 1692 o | 8535 Kio |

La dernière colonne compte les blocs du fichier objet et les données de conversion conservées. Le processus utilise aussi de la mémoire pour le module courant, le compilateur et ses calculs temporaires. La première ouverture garde le coût de la compilation et de la conversion. Un autre profil vidéo, une police ou un changement du code généré peuvent nécessiter une nouvelle compilation. Les [caches du serveur](architecture.md#serveur-de-développement) ne sont jamais incorporés dans une application EFI.

## Taille des pictogrammes

Sur le même poste, une compilation x64 du compteur avec la version 0.46.0 produit un fichier de 179 200 octets. La version 0.47.0 donne 181 760 octets avec la gestion des caractères supplémentaires et des sélections UTF-16. La taille en mémoire indiquée dans l’en-tête PE passe de 548 864 à 552 960 octets.

Le [journal de vol](unicode.md) compilé en 0.47.0 occupe 957 952 octets, contre 915 968 en remplaçant chacun de ses six pictogrammes par un point d’exclamation. Les masques de ces caractères pour les différentes tailles expliquent les 41 Kio d’écart. Le champ modifiable et les chaînes dynamiques ont chacun besoin des glyphes de base. Les [quatre fichiers WOFF](../src/compiler/fonts/README.md) restent sur le poste de développement.

## Lecteur Ogg Vorbis

Avec Node 24 et le même projet compilé sous Linux x64, voici le poids de `BOOTX64.EFI` en octets, sans compter les fichiers du volume.

| Projet | 0.47.0 | 0.48.0 |
| --- | ---: | ---: |
| `counter` | 181 760 | 181 760 |
| `audio` avec des sources converties | 5 190 144 | 5 190 144 |
| `library` avec `<audio :file>` | 556 544 | 593 408 |

Dans la médiathèque, la différence de 36 Kio couvre le décodeur, sa licence et les nouveaux libellés. Le champ `SizeOfImage` passe de 6 488 064 à 6 524 928 octets. L’ouverture d’un [Ogg Vorbis](audio.md#ouvrir-un-ogg-vorbis) réserve en plus le fichier et le cache du lecteur jusqu’à la fermeture de cette piste.

## Sélection des décodeurs

Sur un lecteur qui ouvre un seul fichier WAV, l’ajout de `formats="wav"` à `<audio :file="file">` a retiré **129 024 octets** de l’EFI et **2 621 440 octets** de la mémoire linéaire de l’aperçu. Ces valeurs comparent deux compilations du même composant sous Linux x64 avec Node 24, dans la version 0.53.0. Les échantillons fournis au mixeur sont identiques.

Reproduisez la comparaison avec `node test/formats.test.js`. Le test compare les octets PE, les licences incluses, la mémoire initiale WebAssembly et le signal stéréo. Les tailles exactes varient selon le compilateur. Les lecteurs qui permettent plusieurs types de fichier partagent la réserve de décodage entre les pistes successives d’un même élément dans l’aperçu. Le firmware réserve la mémoire du format ouvert à chaque changement de source.

## MP4 direct et VFM3 sur un même film

Le film [Cove](mp4.md) pèse 903 271 octets en MP4. Il contient 288 images de 384 × 216 pixels en H.264 Baseline à 24 images/s et du son AAC-LC. Le test affiche une fenêtre de 800 × 450 sur un écran de 1280 × 800. Il utilise un disque optique virtuel en lecture seule et 256 Mio dans QEMU TCG avec OVMF, sans carte son. Les deux variantes lisent le support. Les résultats sont les médianes de trois passages alternés par variante avec d’autres compilations sur l’hôte.

| Mesure | MP4 direct | Conversion en VFM3 |
| --- | ---: | ---: |
| Taille du lecteur EFI seul, en octets | 436 224 | 244 736 |
| Mémoire libre signalée dans la VM, en Mio | 191 | 195 |
| Rappels par seconde pendant le film seul | 37,0 | 28,4 |
| Changements d’image par seconde, film seul | 24,0 | 23,5 |
| Changements d’image par seconde avec Canvas et SVG animés | 21,3 | 20,0 |

Sur un intervalle de quatre secondes, le MP4 atteint sa cadence nominale. Le lecteur VFM3 affiche deux images de moins sur les 96 attendues. Les tracés simultanés font sauter des images. Le résultat varie avec le contenu du film et les ressources de la machine. Un `<video :file>` réserve de quoi lire jusqu’à 720p. Le lecteur de la version convertie connaît la résolution exacte à la compilation. Le compteur, compilé à chaque passage, reste à 181 760 octets.

```sh
VUEFI_BENCH_VIDEO=avc npm run benchmark
VUEFI_BENCH_VIDEO=cove-vfm npm run benchmark
```
