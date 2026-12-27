# Écouter du son

Créez un projet `npx vuefi new radio -t audio`. Après `cd radio`, exécutez `npx vuefi dev` et cliquez sur un paysage sonore. Dans [Field radio](../examples/audio/App.vue), **Espace** lit ou suspend la piste, **N** change de piste, **M** coupe le son et **L** bascule la répétition. Quand la répétition est désactivée, l’événement de fin lance la piste suivante.

Pour tracer la forme d’onde d’un morceau sur un Canvas, consultez [Cue Studio et `peakAt`](studio.md). Les niveaux instantanés `peakLeft` et `peakRight` dépendent du volume, de la balance et de la lecture en cours.

## Un lecteur de fichiers WAV, MP3, AAC, M4A et Ogg Vorbis

Cette application lit directement depuis le disque, sans étape de conversion et sans FFmpeg. Pour l’essayer dans l’aperçu, copiez un WAV, un MP3, un AAC, un M4A ou un Ogg Vorbis dans le projet et [ajoutez-le en pièce jointe](images.md#fournir-les-fichiers-de-départ). Choisissez ensuite le répertoire EFI dans le sélecteur. Dans le firmware, le sélecteur accède aussi aux autres volumes montés.

```vue
<script setup>
const file = ref('')
const sound = ref(null)
const balance = ref(0)
</script>
<template>
  <main>
    <h1>Écoute</h1>
    <input type="file" accept=".wav,.mp3,.aac,.m4a,.mp4,.m4v,.mov,.ogg,.oga" v-model="file" />
    <audio ref="sound" :file="file" :balance="balance" autoplay controls />
    <label for="pan">Balance {{ balance }}</label>
    <input id="pan" type="range" min="-100" max="100" step="5" v-model="balance" />
    <p v-if="sound.error">{{ sound.error }}</p>
    <p v-else>{{ sound.currentTime }} / {{ sound.duration }} s</p>
    <progress :value="sound.peakLeft" max="100" />
    <progress :value="sound.peakRight" max="100" />
    <button @click="sound.value.stop()">Arrêter</button>
    <p v-if="!uefi.audio">Aucune sortie compatible</p>
  </main>
</template>
<style>
main { padding: 20px; gap: 12px; accent-color: #106589; }
audio { width: 460px; }
</style>
```

- `:file` accepte les chemins absolus vers un WAV RIFF, un MP3, un AAC-LC (ADTS, M4A, MP4, M4V ou MOV), un Ogg Vorbis ou un VFM contenant du son. Pour les WAV, choisissez un ou deux canaux, entre 8 et 96 kHz et une durée maximale de 240 secondes. Le lecteur ignore les blocs de métadonnées inconnus dans la limite de 256 blocs examinés.
- Le lecteur lit par blocs, rééchantillonne à 48 kHz par interpolation linéaire et duplique un canal mono sur les deux sorties. Pour de la musique ou un taux non entier, privilégiez la conversion au build pour bénéficier du rééchantillonneur de FFmpeg.
- `peakLeft` et `peakRight` renvoient le pic de chaque canal sur 10 ms autour de la position de lecture, en pourcentage après application du volume et de la balance. Ce sont les données décodées du lecteur. Une absence de sortie matérielle reste signalée par `uefi.audio` et `@error`.
- `play()`, `stop()`, `pause()`, `seekMs()`, `setVolume()`, la vitesse, les raccourcis et les événements sont identiques à ceux du [lecteur vidéo](media.md#programmer-les-commandes). Le volume est un entier entre 0 et 100.

## Précision des fichiers WAV

Une prise de son 24 bits ou un export flottant 32 bits peut rester dans son format d’origine sur la clé. Avec `:file`, le [décodeur](../runtime/wave.h) lit une fenêtre de 64 Kio du fichier à la fois et convertit les échantillons à la demande. Ces formats sont aussi acceptés pour la piste audio d’un [AVI Motion JPEG](avi.md).

| Encodage du fichier | Conversion vers le mixeur 16 bits |
| --- | --- |
| PCM 8 bits non signé | Le niveau 128 correspond au silence. |
| PCM 16, 24 ou 32 bits signé | Le lecteur conserve les 16 bits de poids fort. |
| IEEE 754 simple ou double précision (32 ou 64 bits) | Le lecteur arrondit au niveau le plus proche. Les valeurs au-delà de −1 et +1 sont écrêtées. Les valeurs infinies ou indéfinies donnent du silence. |

Les mots sont en petit-boutiste. En plus de [WAVEFORMATEX](https://learn.microsoft.com/en-us/windows/win32/api/mmreg/ns-mmreg-waveformatex), le lecteur comprend [WAVEFORMATEXTENSIBLE](https://learn.microsoft.com/en-us/windows/win32/api/mmreg/ns-mmreg-waveformatextensible) avec un sous-format PCM ou flottant. Il tient compte des bits utiles alignés à gauche, par exemple pour 20 bits dans 24. Un conteneur flottant doit utiliser tous ses bits. Le mixage et la sortie restent stéréo 16 bits.

## Ouvrir un MP3 depuis une clé

Copiez un fichier MP3 dans un dossier de la clé, puis sélectionnez-le dans le lecteur ci-dessus. Il peut aussi être livré avec le projet. Si vous ajoutez `<link rel="attachment" href="./test.mp3" />` sous `main`, le chemin du fichier livré est `\EFI\TEST.MP3`. En l’absence de source à convertir, aucun outil audio n’est nécessaire au build.

- Le chemin `:file` utilise [minimp3](../runtime/vendor/README.md#minimp3) et un index construit à l’ouverture. VueFI lit les en-têtes de tout le fichier avant de démarrer. Sur une clé lente, cette opération peut retarder la première lecture. Les échantillons sont décodés à la demande.
- Sont acceptés les flux MPEG-1, 2 et 2.5 Layer III d’au plus 16 Mio et 240 secondes, mono ou stéréo, à débit constant ou variable. Le nombre de canaux et la fréquence, de 8 à 48 kHz selon le profil MPEG, doivent rester constants. Le mode à débit libre, les fichiers concaténés et les métadonnées APE ne sont pas pris en charge.
- Une balise [ID3v2](https://id3.org/id3v2.4.0-structure) initiale et une balise ID3v1 finale sont ignorées. Les indications de délai et de fin de LAME et de FFmpeg dans un en-tête Xing ou Info servent à retirer le décalage d’encodage. Sans cette information le lecteur conserve toutes les trames sonores, y compris un éventuel silence.
- Chaque lecteur MP3 ouvert dans le firmware réserve environ 295 Kio supplémentaires pour le décodeur et les 64 trames décodées les plus récentes. Le changement de fichier ou la suppression du lecteur rend cette mémoire au firmware. Un saut décode aussi quelques trames antérieures afin de reconstituer le début du son.
- En cas d’erreur de structure, `@error` et `sound.error` signalent `Invalid or unsupported MP3`. Vérifiez le format puis essayez le même fichier en `src` pour le convertir sur la machine de développement.

## Ouvrir un M4A

Sélectionnez un fichier `.m4a`, `.mp4`, `.m4v` ou `.mov` dans le lecteur ci-dessus. Il lit la première piste audio AAC-LC. Par exemple, pour écouter le commentaire d’un film, vous pouvez ouvrir le MP4 directement avec `<audio :file="file" controls />`. Les images restent sur le volume. Pour afficher les images et lire le son ensemble, utilisez [le lecteur vidéo](mp4.md). Pour embarquer le son du fichier, utilisez `<audio src="./film.mp4" controls />`.

- Le [lecteur du conteneur](../runtime/isom.h) vérifie que les paquets appartiennent aux blocs locaux de données et enregistre leurs positions. Les tables peuvent précéder ou suivre le contenu. La lecture audio utilise une fenêtre de 64 Kio, y compris si le film est entrelacé avec le son.
- La première piste audio doit être au format `mp4a`, AAC-LC à 1 024 échantillons par trame, mono ou stéréo, aux fréquences indexées de 7 350 à 96 000 Hz. Le fichier est limité à 256 Mio et la piste lue à 240 secondes. Le lecteur accepte les positions de paquets sur 32 ou 64 bits.
- Une [liste de montage](https://developer.apple.com/standards/qtff-2001.pdf) peut retarder le son, retirer la latence de l’encodeur et couper le remplissage de fin. VueFI accepte une seule plage à vitesse normale, précédée éventuellement d’un silence. Le [test de boucle](../test/m4a.test.js) vérifie même un extrait de 80 échantillons.
- Les fichiers fragmentés, chiffrés, avec références externes, pistes ALAC ou montages complexes produisent une erreur explicite. Pour un autre codec pris en charge par FFmpeg, utilisez `src` à la compilation.

## Ouvrir un Ogg Vorbis

Copiez un fichier `.ogg` ou `.oga` sur un volume monté et choisissez-le dans le lecteur ci-dessus. Pour l’inclure dans une ISO, déclarez par exemple `<link rel="attachment" href="./vagues.ogg" />`. Le fichier apparaît sous `\EFI\VAGUES.OGG` et conserve ses octets compressés.

- Le [lecteur natif](../runtime/vendor/README.md#stb_vorbis) accepte un seul flux Vorbis mono ou stéréo de 8 à 96 kHz, jusqu’à 240 secondes et 16 Mio. Les fichiers chaînés, multiplexés, Opus et Theora ne sont pas pris en charge par ce lecteur. Pour d’autres codecs, utilisez `src` avec FFmpeg sur la machine de développement.
- À l’ouverture, VueFI lit le fichier compressé en entier, vérifie les pages et leurs sommes de contrôle puis décode le son à la demande. L’attente initiale dépend donc de la taille du fichier et de la vitesse du support. Utilisez des médias de confiance.
- Chaque piste Vorbis ouverte dans le firmware ajoute environ 2,52 Mio pour le décodeur et le cache, en plus du fichier compressé. Changer de piste ou démonter le lecteur libère les deux réserves. Dans l’aperçu, les réserves sont statiques.
- Un flux incompatible ou incomplet déclenche `@error` et renseigne `sound.error`. Pour valider le codec réel d’un fichier, exécutez `ffprobe vagues.ogg` sur la machine de développement et cherchez `Audio: vorbis`.

## Ouvrir un AAC depuis une clé

Copiez un fichier `.aac` sur la clé et ouvrez-le depuis la bibliothèque. Pour joindre le fichier à une application, ajoutez `<link rel="attachment" href="./bip.aac" />` dans le template. La copie du projet se trouve alors dans `\\EFI\\BIP.AAC` (chaîne JavaScript). Le lecteur utilise les octets d’origine.

- Le chemin `:file` accepte les flux [ADTS](https://ffmpeg.org/doxygen/trunk/adts__header_8c_source.html) avec un bloc AAC-LC par trame, sans CRC, en mono ou stéréo, aux fréquences indexées de 7 350 à 96 000 Hz. Limites de 16 Mio et 240 secondes. Le lecteur accepte une étiquette ID3v2 au début et une étiquette ID3v1 à la fin.
- Chaque bloc contient 1 024 échantillons par canal. ADTS conserve le délai de l’encodeur et le bourrage final. Une tonalité de cinq secondes à 44,1 kHz peut ainsi durer 5 039 ms. Pour une boucle à l’échantillon près, préférez un WAV ou un M4A avec les informations de montage.
- Le lecteur indexe les trames à l’ouverture. Lors d’un saut, le [décodeur](../runtime/aac.h) reconstitue la fin de la trame précédente puis la trame visée. Chaque lecteur actif ajoute environ 670 Kio à la mémoire de lecture dans le firmware. L’application continue à répondre si le fichier est rejeté.
- Pour HE-AAC ou une autre configuration de canaux, utilisez le chemin `src` pour convertir le son sur le poste de développement. Un fichier incompatible sur disque est signalé par `@error` et `sound.error`. Voir aussi la [bibliothèque et sa licence](../runtime/vendor/README.md#miniaac).

## Balance et boucles

Glissez le curseur vers la gauche ou la droite. Dans le modèle Field radio, le bouton qui affiche la position rétablit le centre. La balance varie de −100 (gauche) à 100 (droite). Au centre, les deux canaux conservent leur niveau. À 50, le canal gauche passe à la moitié de son amplitude et le droit reste intact. Les indicateurs et le mixeur utilisent les mêmes gains.

Vous pouvez aussi écrire `sound.value.balance = -60` ou appeler `sound.value.setBalance(-60)`. `@volumechange` fournit `$event.balance`, `$event.volume` et `$event.muted`. Les valeurs dynamiques sont bornées.

Le mixeur suit la durée en centièmes d’échantillon à 48 kHz. Un son de 80 échantillons par canal se répète toutes les 1,667 ms environ. Son affichage `durationMs` est arrondi à 2 ms. Aucun silence ne complète cette boucle jusqu’à 2 ms. L’interpolation tient compte de la vitesse, y compris au retour au début du son. Si le média comprend aussi de la vidéo, la piste la plus longue détermine la durée. Préparez des extrémités compatibles pour éviter un clic entre deux valeurs d’amplitudes très différentes.

## Un son embarqué

Utilisez `<audio ref="effect" src="./switch.wav" />` avec `const effect = ref(null)`. Un gestionnaire appelant `effect.value.stop()` puis `effect.value.play()` relance l’effet depuis le début. Un élément sans `controls` peut rester invisible. Plusieurs éléments peuvent jouer simultanément. Le mixeur additionne les valeurs des pistes puis limite les valeurs extrêmes. Laissez de la marge sur le volume pour éviter la saturation.

Avec `<audio direct src="./tone.wav" controls />`, VueFI peut intégrer le fichier audio d’origine dans l’EFI. Le [modèle testcard](testcard.md) inclut une application complète avec les deux canaux. Les [limites du lecteur](media.md#conserver-le-fichier-original) sont identiques à celles du lecteur `:file` pour le même format.

Pour WAV, MP3, AAC, M4A, Ogg, Opus ou FLAC fournis via `src` sans `direct`, VueFI lance FFmpeg à la compilation. `:src` accepte des alternatives littérales. Les sons courts restent dans le fichier EFI avec le réglage automatique. Voir les [formats et limites](media.md#compatibilité-et-limites) et la [médiathèque](../examples/library/App.vue).

## Écouter en UEFI

Le choix de la carte se fait au lancement de QEMU.

| Commande | Effet attendu |
| --- | --- |
| `npx vuefi run` | Détection automatique des besoins de l’application. Une carte AC97 est ajoutée si elle utilise le son. |
| `npx vuefi run --audio ac97` | Contrôleur AC97 et sortie stéréo à 48 kHz. |
| `npx vuefi run --audio hda` | Contrôleur Intel HD Audio et codec de sortie. |
| `npx vuefi run --audio none` | Test de l’application en l’absence de matériel compatible. |

Pour VirtualBox, activez la sortie et choisissez **Intel HD Audio** ou **ICH AC97**. Vérifiez le nom du périphérique dans `uefi.audioDevice`. Les valeurs sont `Intel HD Audio`, `AMD HD Audio`, `AC97`, `UEFI Audio I/O`, `USB Audio`, `Web Audio` en prévisualisation ou `Unavailable`. Le volume du lecteur est appliqué au mixage. Si l’image avance sans le son, vérifiez l’icône muette, le volume, la sortie de l’émulateur et, dans l’aperçu, cliquez une première fois sur la page.

Sur PC, le pilote analogique est expérimental. La détection d’un contrôleur ne garantit pas la présence d’une sortie audible. Le pilote ne lit aucune entrée micro. Voir [les configurations vérifiées et leurs limites](media.md).

## Vérifier les sorties

Essayez `vuefi new sound -t audio-test` puis `cd sound` et `vuefi run --audio hda`. Vous pouvez aussi démarrer `audio-test.iso` depuis le [kit](kit.md). Commencez à faible volume. Le modèle démarre à 35 %. **L** envoie le signal à gauche, **R** à droite, **B** des deux côtés. **M** coupe le son. **N** passe à la sortie suivante. Après avoir branché un casque analogique, **F5** relance la détection.

![Canal gauche en cours de test dans une machine OVMF équipée d’un contrôleur HDA](images/sound-check.png)

Le [composant complet](../examples/audio-test/App.vue) utilise `const sound = uefi.audio`. Dans une condition, `uefi.audio` conserve sa valeur booléenne.

| API | Utilisation |
| --- | --- |
| `sound.status` | `Ready` si une sortie a été ouverte, `Simulated output` dans l’aperçu ou la raison de l’indisponibilité. Consultez aussi `sound.usbStatus`. |
| `sound.testTransferMs` | Avancée mesurée sur le contrôleur pendant le dernier test, de 1 à 600 ms. −1 si aucune mesure n’est disponible. Réinitialisée par un nouveau test, un changement de sortie ou **F5**. |
| `sound.usbStatus` | Résultat de la détection USB, y compris si aucun transfert audio n’est possible. |
| `sound.available`, `sound.devices`, `sound.selected` | Disponibilité, sorties du contrôleur choisi et indice actif, ou −1 en l’absence de sortie. |
| `sound.devices[i]` | `name`, `driver`, `rate` (Hz), `pin` (nœud HDA), `active`, `present` (détection positive de prise lorsque disponible). Les haut-parleurs fixes peuvent ne pas déclarer de présence. |
| `sound.select(i)`, `sound.refresh()` | Sélectionner une sortie ou fermer le pilote et relancer sa détection. Les réglages du codec sont restaurés avant le changement. |
| `sound.setVolume(n)`, `sound.volume` | Gain logiciel de 0 à 100 appliqué à la somme des lecteurs. La valeur initiale du moteur est 100. |
| `sound.setMuted(bool)`, `sound.muted` | Couper la sortie sans arrêter la vidéo. |
| `sound.test()`, `sound.test(channel)`, `sound.testing` | Signal à 600 Hz pendant 600 ms. Canal 0 pour les deux, 1 pour la gauche, 2 pour la droite. Le gain et la sourdine s’appliquent aussi au test. |

### Si le firmware fournit déjà une sortie

VueFI cherche d’abord le [protocole Audio I/O révision 4](https://github.com/acidanthera/OpenCorePkg/blob/1.0.8/Include/Acidanthera/Protocol/AudioIo.h). S’il est utilisable, le pilote du firmware garde le contrôle du matériel. VueFI choisit la première interface proposant une sortie PCM 16 bits à 48 ou 44,1 kHz. Les haut-parleurs sont prioritaires. **N** permet de choisir une autre sortie, y compris une sortie numérique ou HDMI si le pilote la déclare. Ici `pin` est l’indice du port du pilote. Le protocole ne renseigne pas la présence d’une fiche.

Le [lecteur asynchrone](../runtime/audioio.h) conserve son tampon jusqu’à l’arrêt confirmé. L’horloge du mixeur commande les transitions. Selon le contrôleur, des coupures de quelques dizaines de millisecondes peuvent s’entendre entre les blocs de 1,5 s. Le [test sous OVMF](../test/audioio.qemu.js) charge dans une VM de test le pilote AudioDxe d’OpenCorePkg 1.0.8 et mesure la sortie analogique émulée. La sortie HDMI et les haut-parleurs physiques restent à vérifier. Les applications distribuées n’installent et ne chargent aucun pilote externe. Si le protocole est absent, VueFI essaie directement AC97 puis HD Audio.

### Casque et haut-parleurs USB

Branchez le périphérique, lancez le modèle `audio-test` et appuyez sur **F5**. Si une sortie native est déjà disponible, utilisez **N** pour atteindre **USB speakers**. La présence d’un périphérique USB compatible dans Linux ne prouve pas qu’il soit utilisable avant le démarrage.

- `No USB audio interface` indique l’absence d’interface AudioStreaming publiée par le firmware.
- `Needs USB Audio 1, stereo 48 kHz` signale un profil hors du sous-ensemble testé. Le [pilote expérimental](../runtime/usbaudio.h) demande une interface inactive USB 1.x à configuration unique, [Audio Class 1](https://www.usb.org/sites/default/files/audio10.pdf), sortie PCM Type I 16 bits stéréo à fréquence fixe de 48 kHz, paquets de 192 octets chaque milliseconde sans retour d’horloge. Les micros, les profils composés avec réglage de fréquence et les interfaces déjà réservées sont ignorés.
- `USB audio needs isochronous I/O` signifie que l’interface a été reconnue, mais que l’envoi de son demande un transfert que le firmware ne fournit pas. Le [pilote USB d’EDK II](https://github.com/tianocore/edk2/blob/master/MdeModulePkg/Bus/Usb/UsbBusDxe/UsbBus.c#L489-L537) renvoie `EFI_UNSUPPORTED`. C’est le cas observé dans OVMF avec le casque virtuel de QEMU.
- `USB audio ready` n’apparaît qu’après l’envoi réussi d’un paquet silencieux. Le lecteur transmet ensuite le PCM au rythme des attentes de l’interface. Une opération de dessin ou de lecture lente peut créer des coupures. Débranchez le casque après l’arrêt du son. Relancez la détection avec **F5** en cas de changement.

Le test [sous OVMF](../test/devices.qemu.js) vérifie la détection, le refus et le retrait. Le chemin de lecture positive a été testé avec un [double de protocole](../test/usbaudio.c) qui vérifie les échantillons stéréo, l’ordre des changements d’interface et la déconnexion. Aucune sortie USB physique n’a été validée.

### Comprendre le résultat de Sound check

Les boutons **L**, **R** et **B** déclenchent un essai à gauche, à droite ou sur les deux canaux. Le message `Controller advanced 600 ms during the test` signifie que le compteur matériel HD Audio ou AC97 a avancé pendant les 600 ms du signal. Pour l’USB, la mesure porte sur les paquets acceptés. En cas d’attente prolongée, une partie de la durée peut échapper à la mesure. L’aperçu et le protocole Audio I/O n’exposent pas de compteur matériel.

La progression peut être positive même si la sourdine, une mauvaise sortie ou un amplificateur éteint empêchent d’entendre le signal. Elle sert à distinguer un flux actif d’un contrôleur bloqué. Si plusieurs cartes sont présentes, ouvrez le [rapport complet](devices.md) pour lire chaque état.

| Message | Interprétation et vérification |
| --- | --- |
| `No PCI audio controller` | Aucune carte audio reconnue dans l’inventaire PCI de l’EFI. Examinez le diagnostic USB en bas de l’écran. |
| `No compatible PCI audio driver` | Une carte est visible, sans pilote compatible dans cette application. Une fonction HDMI peut être distincte du codec analogique. |
| `PCI handle in use` | Le firmware n’accorde pas l’accès au contrôleur. Vérifiez la présence d’un pilote Audio I/O compatible. |
| `Command rings in use`, `Controller interrupts enabled`, `DMA position buffer in use`, `Stream already running` | Le contrôleur a déjà une configuration active. Attendez la fin d’un éventuel son de démarrage avant de réessayer avec **F5**. |
| `No free output stream` | Toutes les sorties matérielles sont réservées. Le pilote conserve les réglages existants. |
| `No free output tag` | Les quinze numéros de sortie sont déjà attribués. VueFI évite de transmettre le son à un convertisseur déjà configuré. |
| `No compatible analog path` | Le pilote n’a pu relier une broche analogique à un convertisseur PCM pris en charge. Notez le codec du rapport. |
| `HD Audio codec refused power state D0` | Le codec signale un refus de réveil. Essayez une autre sortie ou une interface gérée par le firmware. |
| `HD Audio codec wake timeout` | Le composant reste en veille après le délai de réveil. Le pilote abandonne la mise en route et tente de restaurer les réglages précédents. |
| `HD Audio setup or DMA stalled` | La configuration du signal ou le mouvement du tampon audio a échoué. Utilisez **F5** pour relancer la détection. |

### Si le PC reste silencieux

1. Lancez `vuefi audio` sur l’ordinateur Linux. Repérez la carte et le codec, puis démarrez le [diagnostic UEFI](devices.md). Relevez l’étape atteinte et comparez les identifiants.
2. Essayez **F5** avec et sans casque, puis **N** pour parcourir les sorties. Un contrôleur occupé, un codec piloté par DSP ou un amplificateur dépendant d’un pilote constructeur peuvent empêcher le son.
3. En cas d’échec, conservez le rapport et précisez la sortie utilisée. Le rapport ne mesure pas ce que l’on entend.

Sur un contrôleur HD Audio libre, VueFI cherche un flux de sortie sans descripteur réservé. Il ignore un flux configuré pour un son de démarrage et refuse un contrôleur en activité. Plusieurs convertisseurs peuvent écouter la même sortie. Pour choisir le [numéro de flux](https://www.intel.fr/content/dam/www/public/us/en/documents/product-specifications/high-definition-audio-specification.pdf#page=45), VueFI évite les numéros retenus par des descripteurs de sortie et les convertisseurs des codecs détectés, même numériques. Le numéro 0 indique une sortie non affectée. Si le firmware a laissé des adresses de commandes dans les registres de files DMA, VueFI conserve ces adresses. L’application peut alors essayer l’[interface de commande immédiate, section 3.4](https://www.intel.fr/content/dam/www/public/us/en/documents/product-specifications/high-definition-audio-specification.pdf#page=52) si les deux moteurs de commandes sont arrêtés. Le rapport affiche `Ready (immediate commands)` lorsque ce chemin est choisi. Ce mécanisme facultatif a été vérifié avec un [jeu de registres simulé](../test/hda.c). La restitution PCM utilise le DMA dans les deux cas.

Avant la lecture, VueFI demande au groupe audio et aux composants du trajet sélectionné de passer dans l’état actif D0. Il vérifie la réponse immédiatement, puis attend au besoin. Le pilote accepte les réveils lents jusqu’à 200 ms d’attente cumulée par composant, y compris au dernier contrôle. Il distingue le bit d’erreur d’alimentation du délai de transition. Ce délai tient compte du [réveil depuis D3cold](https://www.intel.fr/content/dam/www/public/us/en/documents/product-specifications/high-definition-audio-specification.pdf#page=156). Ce mécanisme exige un codec qui répond déjà aux commandes sur la liaison audio.

Le [pilote](../runtime/hdacodec.h) parcourt les broches analogiques de sortie et jusqu’à quatre mélangeurs ou sélecteurs vers un convertisseur PCM stéréo. Il écarte les chemins qui ne peuvent pas isoler les autres entrées du mélangeur. Il privilégie un casque détecté, puis les haut-parleurs. Le nombre de sorties exposées est limité à 16 sur le premier contrôleur compatible. Les commandes inverses sont conservées pour le changement de sortie et la fermeture. Le [test du codec ALC255](../test/routes.c) reproduit les registres de deux chemins analogiques. La capture stéréo réelle des [tests OVMF](../test/devices.qemu.js) concerne des cartes émulées. La restitution physique reste à confirmer.
