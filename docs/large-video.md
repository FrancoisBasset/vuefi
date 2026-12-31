# Lire des vidéos de plusieurs Go

## Ouvrir un film depuis une clé

```sh
vuefi new player -t large-video
cd player
npx vuefi build
```

Démarrez `dist/player.iso` ou copiez le dossier **`dist/EFI` entier** sur un [support de test UEFI](uefi.md). Le [lecteur](../examples/large-video/App.vue) ouvre une courte mire fournie. Sélectionnez ensuite votre film avec le bouton de fichier. **J** et **L** reculent et avancent de dix secondes. **K** commande la lecture. **M** saute à mi-parcours. Les contrôles natifs permettent aussi de déplacer la tête de lecture.

Pour commencer, prenez un MP4 H.264 Baseline sans images B, avec une piste AAC-LC stéréo, ou une vidéo Motion JPEG compatible. Vérifiez le [profil exact du lecteur](mp4.md). Si le fichier est en H.265, AV1, VP9, H.264 High ou dans un conteneur différent, passez par la conversion ci-dessous. Elle utilise les décodeurs installés sur l’ordinateur de développement.

## Vérifier son fichier avant de le copier

```sh
vuefi media "Mon film.mp4" --inspect
```

La commande accepte les MP4, M4V et MOV sans conversion. Elle lit le fichier par plages, analyse les index et vérifie le décodage de la première et de la dernière image avec le lecteur de VueFI. Elle affiche le codec vidéo, les dimensions, le nombre d’images, la durée, la piste audio, la taille et la nécessité éventuelle de découper le film. Elle ne modifie pas le fichier et ne requiert ni FFmpeg ni projet ouvert.

Ce contrôle ne parcourt pas toute la vidéo et ne mesure pas la vitesse de lecture du PC cible. Il peut donc manquer un paquet défectueux au milieu d’un film. Utilisez `--inspect` seul. Lancez ensuite `--split` pour le découpage FAT32 ou `--compression h264` pour convertir une source incompatible.

## Compiler son propre film

Dans le projet, placez le média près de `App.vue`. Choisissez une seule des trois variantes.

| Besoin | Balise |
| --- | --- |
| Conserver le fichier compatible et vérifier ses pistes sans FFmpeg | `<video direct src="./film.mp4" controls />` |
| Préparer un MP4 externe avec FFmpeg et libx264 | `<video src="./film.mkv" quality="hd" compression="h264" controls />` |
| Choisir un fichier pendant l’exécution | `<video :file="path" formats="mp4,mov,m4v,vfs" controls />` |

`path` suit les [règles du sélecteur](files.md). Déclarez par exemple `const path = ref('')` et liez `<input type="file" accept=".mp4,.mov,.m4v,.vfs" v-model="path" />`. Les autres fichiers de la machine hôte restent inaccessibles à la prévisualisation.

Si le son commence avant la première image, la conversion H.264 maintient cette image à l’écran pendant le décalage initial. Les images suivantes restent synchronisées avec le son. Cette correction s’applique aussi à une balise `<source>` dans `<video>`. L’option `direct` et la commande `--inspect` lisent toujours le fichier d’origine sans le convertir.

- **Conversion automatique**. Un `src` ordinaire utilise le MP4 externe quand la source dépasse 256 Mio ou 240 secondes, si son volume brut estimé dépasse le budget de conversion adaptative, ou avec `quality="fullhd"`. Le profil par défaut est 480 × 270 à 24 images/s. Les choix `hd` et `fullhd` vont jusqu’à 1280 × 720 et 1920 × 1080. Pour les machines lentes, commencez avec `quality="standard" fps="15"`. Le décodeur est logiciel. Aucune cadence matérielle n’est garantie.
- **Réutilisation**. Les MP4 convertis se trouvent dans `.vuefi/films` à côté du fichier source. Gardez cette arborescence hors de Git. Après la fermeture du serveur de développement, vous pouvez effacer ce cache pour libérer de l’espace ou forcer une nouvelle conversion.
- **Installation**. L’application EFI contient le lecteur natif. Un grand film reste externe. Copiez le dossier complet ou utilisez l’ISO. Prévoyez la place pour la source, la conversion, les fichiers de sortie et l’ISO. `vuefi build --no-iso` économise la dernière copie. `storage="embedded"` refuse les grands films. Le budget des ressources intégrées est de 48 Mio.
- **Aperçu**. Pour un grand film, `vuefi dev` lit sur le serveur local des plages du fichier déclaré dans la version courante. L’aperçu peut attendre le disque pendant une lecture. Les appels au serveur de développement sont absents de l’EFI.

## Dépasser la limite d’un fichier FAT32

Le format FAT32 limite un fichier à 4 Gio moins un octet. Au-delà, le build découpe automatiquement le film. VueFI écrit une petite description `.VFS` et des parties `.V00`, `.V01`, etc., de 1 Gio au maximum. Déplacez-les **ensemble** dans le même dossier. Le lecteur ouvre le fichier `.VFS` et calcule les noms des parties. Ne choisissez pas directement `.V00`.

Pour préparer un film séparément de l’application, utilisez l’une des commandes suivantes.

```sh
vuefi media film.mp4 --split
vuefi media film.webm --compression h264 --quality hd --fps 24
```

La première vérifie un original compatible et le découpe sans conversion, même sous 4 Gio. La seconde produit `film.vuefi.mp4` ou un ensemble fractionné si nécessaire. Les deux commandes refusent d’écraser des fichiers existants. Un volume pris en charge par le firmware qui sait lire des fichiers de plus de 4 Gio peut aussi fournir un MP4 original via `:file`. La disponibilité des systèmes de fichiers dépend du firmware.

## Ce que le lecteur conserve en mémoire

Les positions de fichier, les champs `co64` et les horodatages de lecture sont sur 64 bits. Le lecteur lit les métadonnées puis les paquets utiles. L’index vidéo réserve 21 octets par image, l’index AAC 10 octets par paquet. Les tampons audio, la fenêtre de lecture vidéo, le décodeur et les surfaces de rendu s’ajoutent aux index. Le décodage reprend depuis l’image de référence précédente lors d’un déplacement. Une séquence longue ou un disque lent peut provoquer un délai.

La limite logicielle est de **six heures** et **128 Gio** pour le lecteur MP4, sous réserve du profil, de la mémoire, du nombre d’images et des capacités du support. L’ISO accepte au total 128 Gio de fichiers. Ces plafonds dépassent les configurations effectivement testées. La référence du lecteur expose notamment `durationMs`, `currentTimeMs`, `sizeMiB` (Mio entiers), `seekMs(n)`, `currentFrame`, `frameCount`, `error` et les [événements de lecture](media.md).

### Validation reproductible

| Essai | Ce qu’il vérifie |
| --- | --- |
| `npm run benchmark:fullhd` | [Test 1080p](../test/fullhd.qemu.js) de six secondes en H.264 Baseline à 12 images/s et AAC. OVMF lit le fichier depuis une clé émulée. Le test vérifie les pixels de début et de fin, le retour au début, le signal stéréo à 600 Hz et indique les temps mesurés. L’image est rendue dans un cadre de 800 × 450. |
| `npm run benchmark:volume` | Un MOV de plus de 1 Gio de paquets JPEG sur un support USB virtuel. Prévoir 3 Gio libres. |
| [Test UEFI](../test/large.qemu.js) | Un vrai MP4 avec un bloc libre creux place les paquets avant et après 4 Gio. Déplacements et son sur USB et CD avec OVMF. |
| `npm run test:fetch -- --reel-only --capture` | [Test H.264](../test/reel.qemu.js) de plus de 5 Gio sur clé USB émulée. Le fichier de test local est creux, avec un groupe complet de 24 images à chaque frontière de 1 Gio. Le test vérifie les pixels après chaque changement de partie et à la fin. Un [second essai par HTTP](streaming.md#reproduire-les-mesures) fournit tous les paquets. |
| [Volumes](../test/large.test.js) | Lecture simultanée d’un MP4 par les balises audio et vidéo avec des blocs creux. Cas de 10, 100, 500, 1 024 et 2 048 Mio. |
| [Horloge](../test/large.test.js) | Film de deux heures, 72 000 images, signal à 1 h 05, dernière image et fin de lecture. Ce test effectue des sauts. |
| [Conversion](../test/large.test.js) | Source MKV 1080p, préparation du MP4, relecture en aperçu et présence dans l’image. |

En cas d’erreur, vérifiez le rapport de `vuefi check`, les noms et la taille des parties, les capacités du [lecteur MP4](mp4.md), puis l’espace libre pour le build. Si l’image passe sans le son, démarrez le [diagnostic audio](audio.md).
