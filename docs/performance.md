# Mesurer le rendu et la mémoire

Lancez `npm run benchmark` dans un clone après `npm ci`, avec FFmpeg, QEMU et OVMF. Fermez les autres machines virtuelles pour faciliter la comparaison. Le test démarre une [application de mesure](../test/fixtures/performance.vue) depuis son ISO. Il n’installe aucun pilote sur le poste hôte.

## Ce que mesure le test

- Le premier écran simule un petit compteur animé. Le second ajoute le film de `cinema` affiché sur 800 × 450 pixels, sans sortie audio.
- Après 500 ms de démarrage, l’application compte ses appels à `onFrame` pendant au moins 4 secondes. Elle cumule les millisecondes réellement écoulées et mémorise le plus grand intervalle observé. Les barres de résultat indiquent le nombre d’appels, les centièmes de seconde, le plus long intervalle en millisecondes et les Mio de pages conventionnelles libres. Le test [lit ces mesures à l’écran](../test/performance.js) via QMP.
- Le nombre d’appels par seconde inclut la reconstruction de l’interface, le dessin et l’attente du firmware. La minuterie demande un réveil toutes les 20 ms. Le clip est converti à 24 images par seconde. L’interface peut recevoir plusieurs appels pendant la durée d’une même image vidéo.
- Pour l’aperçu, le test mesure 180 appels au même code compilé en WebAssembly avec un pas de 20 ms après 30 appels de chauffe. Ce temps inclut la génération des pixels. Le transfert final sur le Canvas du navigateur est mesuré séparément si vous utilisez les outils du navigateur.
- Le poids du fichier EFI et le champ PE `SizeOfImage` distinguent les données distribuées de l’espace réservé pour le code et les données en mémoire. Les tampons de l’écran, les fichiers et le pilote audio demandent des allocations supplémentaires.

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
