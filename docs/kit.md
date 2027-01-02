# VueFI · Kit de démarrage x64

**Vous pouvez démarrer les quatre applications sans installer Node.js ni FFmpeg.** Ces images exécutent le code natif d’une application VueFI sur un firmware UEFI x86-64 doté d’un affichage GOP. Elles ne contiennent aucun système d’exploitation.

Pour essayer plusieurs interfaces réseau avec une seule clé, utilisez le [PC Kit](pc-kit.md). Son archive est distincte du kit de démarrage.

## Premier essai dans une machine virtuelle

Dans VirtualBox, créez une machine x64 avec EFI activé, 512 Mio de mémoire et un contrôleur graphique compatible EFI. Activez la sortie audio et sélectionnez Intel HD Audio ou ICH AC97. Il n’est pas nécessaire de créer un disque dur. Montez `testcard.iso` comme DVD virtuel et démarrez la machine. Pour essayer une autre application, éteignez la machine puis remplacez le DVD par `studio.iso`.

| Fichier | Parcours |
| --- | --- |
| `testcard.iso` | **V** démarre la vidéo. L’aiguille fait un tour en six secondes. Réglez le volume à un niveau faible et pressez **L**, **R** ou **B** pour vérifier les sorties gauche, droite ou les deux. Déplacez le pointeur et observez les coordonnées et les clics. [Signal check](https://github.com/FrancoisBasset/vuefi/blob/master/docs/testcard.md) |
| `studio.iso` | **F1** lance le film. Déplacez la tête de lecture sur la forme d’onde. **F2** crée un repère, **Entrée** enregistre son nom en mémoire. **F3** et **F4** changent d’image. **F5** ouvre le plein écran. [Cue Studio](https://github.com/FrancoisBasset/vuefi/blob/master/docs/studio.md) |
| `audio-test.iso` | **N** change de sortie, **M** coupe le son, **L**, **R** et **B** envoient un signal de 0,6 s. **F5** relance la détection. |
| `devices.iso` | **← →** affiche les cartes. **F6** choisit un volume. **F7** deux fois écrit un [rapport de diagnostic](https://github.com/FrancoisBasset/vuefi/blob/master/docs/devices.md) sur une clé de test inscriptible. |
| `testcard.efi`, `studio.efi`, `devices.efi` et `audio-test.efi` | Les mêmes applications en exécutables autonomes, avec leurs médias. Utilisez un lanceur UEFI ou l’option de démarrage depuis un fichier du firmware. |
| `vuefi-0.100.0.tgz` | Paquet du framework et des 49 modèles pour créer votre propre application. |
| `SHA256SUMS` | Empreintes des fichiers décompressés. Depuis le répertoire du kit sous Linux, vérifiez-les avec `sha256sum -c SHA256SUMS`. |
| `LICENSE` et `THIRD_PARTY.md` | Licence du framework et notices des dépendances. Les sources et licences complémentaires figurent dans l’archive npm. |

Les images ne sont pas signées. Sur PC, les possibilités d’amorçage, d’entrée et de son dépendent du firmware et du matériel. La lecture vidéo continue sans sortie audio compatible. Consultez le [guide UEFI](https://github.com/FrancoisBasset/vuefi/blob/master/docs/uefi.md) avant de préparer une clé. Écrire une image disque sur un support efface son contenu.

## Créer une application à partir du kit

Sur le poste de développement, installez Node.js 20.19 ou plus récent avec npm. La première installation récupère les dépendances, y compris le compilateur. Dans le dossier décompressé, exécutez les commandes suivantes.

```sh
mkdir atelier
cd atelier
npm init -y
npm install --include=optional ../vuefi-0.100.0.tgz
npx vuefi doctor
npx vuefi new mire -t testcard -y
cd mire
npx vuefi check
npx vuefi build
```

Le résultat se trouve dans `dist/EFI/BOOT/BOOTX64.EFI` et `dist/mire.iso`. Essayez `npx vuefi dev` pour modifier `App.vue` avec un aperçu local ou `npx vuefi run --audio hda` avec QEMU et OVMF installés. Une installation globale est également possible depuis la racine du kit avec `npm install --global --include=optional ./vuefi-0.100.0.tgz`.

## Retrouver les fichiers sur GitHub

Ouvrez une [exécution réussie de VueFI](https://github.com/FrancoisBasset/vuefi/actions/workflows/ci.yml?query=branch%3Amaster+is%3Asuccess). Dans la section **Artifacts**, téléchargez `vuefi-starter-kit-x64` puis décompressez l’archive. Le [téléchargement sur GitHub](https://docs.github.com/fr/actions/how-tos/manage-workflow-runs/download-workflow-artifacts) nécessite une connexion et les fichiers ont une durée de conservation limitée. Le kit est produit par la tâche `compiler (24)`. La galerie complète se trouve dans `vuefi-showcase-x64`.

Pour reproduire le kit depuis un clone avec FFmpeg et ffprobe, exécutez `npm ci` puis `npm run test:package -- --export ./kit` dans le dépôt. Choisissez un dossier de destination inexistant. Le test vérifie l’installation locale et globale dans des dossiers temporaires, puis exporte les fichiers testés. Depuis le dépôt, `npm run test:kit -- ./kit` démarre les huit fichiers EFI et ISO avec QEMU et OVMF. GitHub effectue aussi cette vérification avant de proposer le téléchargement.
