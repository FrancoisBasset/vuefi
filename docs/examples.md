# Applications pour apprendre

Pour les essais sur un ordinateur physique, le [PC Kit](pc-kit.md) associe quinze programmes à trois modes de connexion dans un même projet.

## Les 48 applications sur une seule ISO

Pour essayer la galerie sans la compiler, décompressez l’archive `vuefi-showcase-x64` depuis [GitHub Actions](kit.md#retrouver-les-fichiers-sur-github). Pour une seule application, le [kit de démarrage](kit.md) contient les ISO de Cue Studio et de Signal check.

Depuis le dépôt, exécutez `npm ci` puis `npm run showcase` avec FFmpeg et ffprobe installés. L’image hybride se trouve dans `tools/showcase/dist/showcase.iso`. Pour la lancer sur une clé USB virtuelle dans QEMU avec OVMF, utilisez `npm run showcase -- --run`. Le dossier `tools/showcase/dist/EFI` peut aussi être copié **en entier** sur un volume FAT32 préparé pour [le démarrage UEFI](uefi.md). Il contient le menu, les 48 applications, six utilitaires et les ressources de la bibliothèque.

Dans [le menu](../tools/showcase/App.vue), choisissez un onglet avec **F1**, **F2**, **F3**, **F6**, **F7**, **F8** ou **F9**, puis une application avec **1** à **8**. Les flèches changent de page. **F4** ouvre directement [Cue Studio](studio.md) depuis chaque page. **F5** ouvre la [mire de diagnostic](testcard.md). Tab et Entrée ou la souris fonctionnent aussi. **Échap** revient au menu quand aucun dialogue ni écran plein format n’est ouvert. Essayez **F1 puis 2** pour la vidéo, **F1 puis 3** pour le son et **F1 puis 7** pour le jeu.

![La galerie principale sous OVMF, onglet des médias et jeux](images/showcase.png)

Avec **F9**, ouvrez Waypost (**1**) ou Facet (**2**). Les quatre [exemples de modules](modules.md#exemples-et-périmètre-des-paquets) sont séparés de la galerie. Ils permettent d’essayer des paquets npm ou des imports HTTPS depuis les sources du dépôt.

## Modèles de départ

Lancez `npx vuefi new --list` pour parcourir les dix catégories dans le terminal. Utilisez ensuite le **nom** du modèle, par exemple `npx vuefi new signal -t testcard`. Dans l’assistant interactif, vous pouvez également saisir le numéro affiché.

| Modèle | À essayer |
| --- | --- |
| [three](../examples/three/App.vue) | [Facet](three.md) propose un cube, un système solaire et un cristal glTF. **P** suspend la rotation, les flèches font pivoter l’objet. |
| [router](../examples/router/App.vue) | Ouvrez une carte, changez d’onglet et revenez au sentier précédent. Le [guide du routage](routing.md) explique `pages/`, les liens et l’historique. |
| [tailwind](../examples/tailwind/App.vue) | Découvrez [Tailwind CSS](tailwind.md), passez au thème sombre et affichez les dimensions de l’écran. |
| [tw-wifi](../examples/tw-wifi/App.vue) | Lancez un scan sur le PC, sélectionnez un réseau et testez HTTPS. Voir le [guide Wi-Fi](wifi.md). |
| [tw-calculator](../examples/tw-calculator/App.vue) | Calculez avec les boutons ou les touches numériques. La division donne un entier. |
| [tw-explorer](../examples/tw-explorer/App.vue) | Ouvrez un dossier, sélectionnez un fichier puis changez de volume avec **F6**. |
| [tw-boot](../examples/tw-boot/App.vue) | Démarrez une des deux applications EFI associées avec **F1** ou **F2**. |
| [tw-gallery](../examples/tw-gallery/App.vue) | Faites défiler les paysages et passez au noir et blanc. |
| [tw-player](../examples/tw-player/App.vue) | Regardez le court métrage et changez de sous-titres ou de mode de lecture. FFmpeg et ffprobe sont nécessaires à la compilation. |
| [large-video](../examples/large-video/App.vue) | **M** saute au milieu du film. Ouvrez un fichier MP4 ou une [vidéo de plusieurs Go](large-video.md) depuis une clé. |
| [network](../examples/network/App.vue) | Essayez `vuefi run --network nat`. **D** déconnecte et **R** redemande une adresse. Voir [le guide réseau](network.md). |
| [wifi](../examples/wifi/App.vue) | Consultez les points d’accès du firmware. **F5** charge le profil privé puis **F6** teste HTTPS après connexion. [Configurer le Wi-Fi](wifi.md). |
| [http-client](../examples/http-client/App.vue) | Lancez `vuefi network --demo` puis **Send** pour lire un [message JSON](fetch.md). |
| [weather](../examples/weather/App.vue) | Choisissez une ville pour appeler Open-Meteo ou **Local sample** avec `vuefi network --demo`. [HTTPS et certificats](https.md). |
| [remote-gallery](../examples/remote-gallery/App.vue) | Lancez `vuefi network --demo`, ouvrez **Open collection** puis choisissez une image. [Ressources distantes](remote.md). |
| [streaming](../examples/streaming/App.vue) | Démarrez `vuefi network --demo`, utilisez **Get films** et lancez la [lecture à distance](streaming.md). |
| [radio](../examples/radio/App.vue) | Écoutez un flux MP3 en continu avec **Listen**. Le serveur `vuefi network --demo` diffuse de la [pluie synthétique](radio.md). |
| [downloads](../examples/downloads/App.vue) | Inspectez la taille, testez sans écrire ou confirmez [une copie sur un volume](downloads.md). |
| [connected-dashboard](../examples/connected-dashboard/App.vue) | Cliquez sur **Check** pour mesurer une requête. [Simulez une coupure](network.md#tester-un-réseau-lent-ou-interrompu) en mode développement. |
| [usb-network](../examples/usb-network/App.vue) | Branchez un adaptateur [USB RNDIS](network.md#adaptateur-usb-rndis), utilisez **C** pour obtenir une adresse puis **T** pour tester HTTPS. |
| [audio-test](../examples/audio-test/App.vue) | **N** change la sortie, **L**, **R** ou **B** testent le canal choisi. [Diagnostic sonore](audio.md). |
| [devices](../examples/devices/App.vue) | **← →** parcourt les cartes PCI. [Enregistrez un rapport](devices.md) sur une clé de test. |
| [testcard](../examples/testcard/App.vue) | **V** lance la mire. Testez chaque canal avec **L** et **R**, les deux avec **B**. [Vérifiez aussi votre souris et le clavier](testcard.md). Sans FFmpeg. |
| [studio](../examples/studio/App.vue) | **F1** lit le film. Déplacez la tête de lecture sur la forme d’onde, appuyez sur **F2**, nommez un repère puis validez avec Entrée. [Guide du studio](studio.md). FFmpeg requis. |
| [minimal](../examples/minimal/App.vue) | Un champ, un bouton, un titre réactif et aucun CSS. |
| [departure](../examples/departure/App.vue) | **F4** passe ou rejoue l’introduction, **M** active le son si disponible. Choisissez ensuite un des deux utilitaires EFI. FFmpeg requis. |
| [pulse](../examples/pulse/App.vue) | **Espace** fige la courbe des intervalles de rendu. Cliquez sur un point pour le mesurer. **R** remet les mesures à zéro. |
| [lantern](../examples/lantern/App.vue) | **Espace** lance la partie ou fait une pause. Guidez la barque avec les flèches ou le pointeur et attrapez les lucioles. **R** recommence. |
| [editor](../examples/editor/App.vue) | **F6** mémorise une version dans la session. Copiez, collez, annulez et déposez un extrait depuis la barre latérale. [Clavier et pointeur](input.md). |
| [widgets](../examples/widgets/App.vue) | **F1 à F8** pour parcourir les contrôles, **F6** pour le tableau éditable, **F7** pour le dessin, **F8** pour les médias. FFmpeg requis. [État et vues dynamiques](reactivity.md). |
| [motion](../examples/motion/App.vue) | **Entrée** pour lancer ou suspendre la course. [Transitions, transformations et accélération](motion.md). |
| [setup](../examples/setup/App.vue) | **R** rétablit les préférences d’affichage de la session. [Grilles et thèmes](styles.md). |
| [orbits](../examples/orbits/App.vue) | **Espace** pour démarrer, **→** pour avancer, **R** pour revenir au début. [Dessin, SVG et formules](graphics.md). |
| [sketch](../examples/sketch/App.vue) | **B** choisit le pinceau, **E** la gomme, **Ctrl Z** échange le dessin avec la dernière sauvegarde en mémoire. [Canvas et pixels](canvas.md). |
| [fieldbook](../examples/fieldbook/App.vue) | **N** pour ajouter une étape, **R** pour réinitialiser. [Tableaux, texte et slots](documents.md). |
| [forms](../examples/forms/App.vue) | Préparez un vol avec validation locale et [formulaires](forms.md). |
| [cinema](../examples/cinema/App.vue) | Lancez un film sous-titré et un son. [Superposez deux voix avec WebVTT](captions.md). [FFmpeg et audio stéréo](media.md). |
| [audio](../examples/audio/App.vue) | **N** change de paysage sonore, **L** agit sur la boucle. [Lire et mixer du son](audio.md). FFmpeg requis. |
| [viewer](../examples/viewer/App.vue) | **Z** agrandit, **R** tourne, **S** lance le diaporama et **G** ouvre ou suspend le GIF animé du disque. [Ouvrir une photo](images.md). |
| [library](../examples/library/App.vue) | **F2**, **F3** et **F4** ouvrent respectivement la vidéo, la photo et le son du disque. **F5** actualise les entrées, **F6** change de volume. **F7** ouvre [Cove, un MP4 avec son AAC-LC](mp4.md) depuis le volume. Le lecteur accepte aussi les [AVI Motion JPEG](avi.md). La version fournie a besoin de FFmpeg pour le film de **F2**. |

## Essayer un modèle

Les noms de modèles sont ceux de `npx vuefi new mon-projet -t modèle`. Dans un clone du dépôt, partez de `npm ci` puis utilisez directement `node bin/vuefi.js dev examples/dashboard` ou `node bin/vuefi.js run examples/dashboard`. Les illustrations proviennent des tests sous QEMU et OVMF.

## Galerie légère de huit applications sans FFmpeg

Avec [QEMU et OVMF](uefi.md), lancez `npm run gallery -- --run` à la racine du dépôt. Dans la [galerie écrite en VueFI](../tools/gallery/App.vue), tapez un chiffre de 1 à 8 ou choisissez un bouton avec Tab et Entrée. Échap quitte l’application en cours et ramène au menu qui l’a lancée. Une seconde pression depuis la galerie rend la main au firmware.

`npm run gallery` prépare `tools/gallery/dist/gallery.iso` et le dossier `tools/gallery/dist/EFI`. Ce volume contient onze exécutables autonomes, dont la galerie, les huit modèles et les deux outils du menu de démarrage. Le [script d’assemblage](../tools/gallery.js) utilise les sources des exemples directement. L’option `--run` démarre l’ISO comme clé USB virtuelle. Pour un support physique, suivez le [guide de démarrage USB](uefi.md#démarrer-sur-une-clé-usb).

![Galerie native des huit applications sous OVMF](images/gallery.png)

## 1. Hello UEFI · `hello`

[Lire le composant](../examples/hello/App.vue). Saisissez votre prénom et appuyez sur Entrée. Recommencez avec un prénom accentué. Le champ conserve son contenu quand la vue change. Le logo est un PNG compilé dans l’application.

![Champ de saisie et logo de VueFI](images/hello.png)

## 2. Compteur · `counter`

[Lire le composant](../examples/counter/App.vue). Ajoutez des points, utilisez Gauche et Droite, puis passez une dizaine. Le compteur combine `ref`, `computed`, conditions, classes dynamiques et boucle sur dix indicateurs. Pour un premier exercice, changez le seuil et le nombre de segments ensemble.

![Compteur après une activation au clavier et un clic USB](images/counter-click.png)

## 3. Tableau de bord · `dashboard`

[Vue principale](../examples/dashboard/App.vue) · [Carte Metric](../examples/dashboard/Metric.vue). Observez le temps de session, puis activez « View devices ». Les cartes réutilisent des propriétés typées. Le décor est dessiné en pixel art dans [tools/art.js](../tools/art.js). L’heure vient du firmware et la mémoire correspond aux pages conventionnelles disponibles au lancement.

![Tableau de bord sous OVMF](images/dashboard.png)

## 4. Calculatrice · `calculator`

[Lire le composant](../examples/calculator/App.vue). Tapez `24*3=`, puis `C` pour effacer. Testez `8/0=` pour afficher l’erreur. Vous pouvez aussi sélectionner les touches graphiques. Cette calculatrice traite jusqu’à neuf chiffres, exécute les opérations dans l’ordre de saisie et tronque les divisions vers zéro.

![Calculatrice entière et clavier graphique](images/calculator.png)

## 5. Explorateur · `explorer`

[Lire le composant](../examples/explorer/App.vue). Dans QEMU, entrez dans `EFI` puis `BOOT` et sélectionnez `BOOTX64.EFI` pour lire sa taille. « Up » remonte d’un dossier. Les pages affichent six entrées à la fois. **F6** passe au volume suivant. Dans l’aperçu, le premier volume propose `EFI` et `README.TXT`, le second contient `NOTES.TXT` et `BACKUP.EFI`.

![Taille du fichier BOOTX64.EFI obtenue par Simple File System](images/explorer-file.png)

## 6. Diagnostic · `diagnostics`

[Lire le composant](../examples/diagnostics/App.vue). Lisez le fournisseur et la révision UEFI, la résolution, les pages conventionnelles disponibles et l’horloge. « Inspect volume » teste une nouvelle lecture du répertoire. La présence d’une interface de pointeur n’atteste pas qu’une souris est physiquement branchée.

![Rapport du firmware](images/diagnostics.png)

## 7. Night Shift · `game`

[Lire le composant](../examples/game/App.vue). Éteignez les neuf fenêtres. Chaque action inverse la case sélectionnée et ses voisines orthogonales. Un entier stocke les neuf bits de la grille. Le chronomètre démarre au premier coup et s’arrête à la victoire. Quatre tableaux sont disponibles. Pour le premier, essayez les trois cases de la diagonale descendante.

![Premier niveau de Night Shift](images/game.png)

## 8. Menu de démarrage · `boot`

[Menu](../examples/boot/App.vue) · [Bouton réutilisable](../examples/boot/LaunchButton.vue) · [Moniteur](../examples/boot/apps/Monitor/App.vue) · [Mire](../examples/boot/apps/Signal/App.vue). Démarrez avec `npx vuefi run`. Entrée lance un programme distinct. Revenez au menu et essayez la mire. La commande `build` prépare automatiquement les deux EFI enfants. Pour ajouter un troisième choix, suivez le [guide des services UEFI](uefi.md).

![Menu et sélection du premier exécutable](images/boot.png)
