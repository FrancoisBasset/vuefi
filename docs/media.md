# Vidéo et son dans une application EFI

[Sous-titres](captions.md) · [Lecteur audio](audio.md) · [Lecteur AVI](avi.md) · [Lecteur MP4](mp4.md) · [Images du disque](images.md) · [Médiathèque](../examples/library/App.vue)

Le modèle [cinema](../examples/cinema/App.vue) lit un court métrage original avec une piste sonore, des sous-titres WebVTT et un effet sonore WAV indépendant. L’animation, le poster et les sons sont reproductibles avec [le générateur](../tools/make-film.js).

## Premier essai

Installez FFmpeg et ffprobe **sur le poste de développement** pour la conversion par `src` ou `vuefi media`. Avec `direct` ou `:file`, le lecteur embarqué se charge du décodage. Essayez la [mire prête à compiler](testcard.md) si vous n’avez pas FFmpeg. Sous Debian ou Ubuntu, les deux sont fournis par `sudo apt install ffmpeg`. Sous Arch Linux, utilisez `sudo pacman -S ffmpeg`. La CLI recherche les exécutables dans le PATH. On peut aussi définir `VUEFI_FFMPEG` et `VUEFI_FFPROBE` avec leurs chemins absolus.

```sh
npx vuefi doctor
npx vuefi new projection -t cinema -y
cd projection
npx vuefi dev
```

Cliquez sur **Play film** dans l’aperçu. Le navigateur a besoin d’une interaction pour autoriser le son. Testez ensuite avec `npx vuefi run` ou créez l’ISO et l’EFI avec `npx vuefi build`. Dans ce modèle, les fichiers vidéo, audio et les sous-titres sont intégrés dans l’EFI. Il suffit de déplacer cet exécutable. Aucune installation de codec sur la machine cible.

## Conserver le fichier original

| Votre objectif | Exemple | Préparation |
| --- | --- | --- |
| Charger une URL à la demande | `<video src="https://media.example.org/intro.mp4" controls />` | [Plages HTTP, connexion et formats](streaming.md). |
| Lire une vidéo locale sans choisir de codec | `<video src="./intro.webm" controls />` | Conversion automatique sur le poste de développement. |
| Livrer un MP4 tel quel, y compris dans un seul EFI | `<video direct src="./intro.mp4" controls />` | Vérification du lecteur natif. Aucune conversion. |
| Jouer un son court tel quel | `<audio direct src="./clic.wav" controls />` | Le lecteur WAV est compilé avec l’application. |
| Choisir un fichier pendant l’exécution | `<video :file="path" formats="mp4" controls />` | Le sélecteur ou votre propre interface fournit le chemin UEFI. |

L’attribut booléen `direct` accepte un `src` local, un `:src` conditionnel avec des chemins littéraux et les enfants `<source>`. La première source de format reconnu est retenue. Un fichier reconnu mais endommagé provoque une erreur. Pour des sources conditionnelles, `vuefi check` et `vuefi build` vérifient les deux branches. Les deux commandes ouvrent les index et lisent le début et la fin avec le même code C que le firmware, dans une [instance WebAssembly temporaire](architecture.md#médias-et-contrôles-avant-le-démarrage) qui n’exécute pas votre composant. Cette vérification ne parcourt pas chaque image. Utilisez `@error` pour signaler une erreur de lecture en cours de projection.

Les [formats natifs](compatibility.md#formats) sont les mêmes qu’avec `:file`. Vérifiez le codec interne. Un MP4 en H.264 High demande la conversion normale, un [MP4 Baseline](mp4.md) compatible peut garder ses octets d’origine. Retirez `direct` pour utiliser `fps`, `quality`, `compression` ou `peakAt`. Les niveaux instantanés, les commandes, les références et les sous-titres restent disponibles avec `direct`. Réservez `formats` au lecteur `:file`.

Consultez le [guide des vidéos volumineuses](large-video.md) pour les fichiers de plusieurs Gio, la conversion H.264, le fractionnement FAT32 et les tests.

Le choix `storage` s’applique aussi aux originaux. Par défaut, les premiers 16 Mio de médias peuvent être intégrés. Un fichier qui ne tient pas dans le budget restant passe sur le volume. Au-delà de 4 Gio moins un octet, VueFI découpe les films MP4, MOV et M4V en parties de 1 Gio. `embedded` limite l’ensemble intégré à 48 Mio. `external` ajoute les originaux dans `dist/EFI` avec une empreinte et leur extension. Copiez le dossier complet ou utilisez l’ISO. Le budget de 256 Mio concerne les pièces jointes, les conversions en VFM et les originaux courts. Les grands films sont traités séparément. Les autres limites dépendent du [lecteur vidéo](mp4.md) ou du [lecteur audio](audio.md). Un même original utilisé comme film et comme piste sonore avec le même réglage de stockage tient en un seul exemplaire.

## Choisir la qualité

`width` et `height` dimensionnent le lecteur à l’écran. `quality` et `fps` règlent la conversion du fichier source pendant le build.

```html
<video src="./intro.mp4" quality="high" fps="30"
  width="800" height="450" autoplay controls loop muted />
```

| `quality` | Taille maximale en paysage | Usage |
| --- | --- | --- |
| `compact` | 320 × 180 | Petites vignettes, support lent ou budget limité. |
| `standard` | 480 × 270 | Réglage par défaut. |
| `high` | 800 × 450 | Interface avec une zone vidéo importante. |
| `hd` | 1280 × 720 | Séquences détaillées, sur une machine suffisamment rapide. |
| `fullhd` | 1920 × 1080 | MP4 H.264 externe. Évaluez la cadence sur la machine cible. |

La conversion conserve les proportions, tient compte des pixels non carrés et des rotations par quarts de tour. Les deux limites sont inversées pour le portrait. Les petites images à pixels carrés ne sont pas agrandies pendant la conversion. Un profil haut ne crée aucun détail absent de l’original.

`fps` est un entier de 1 à 50, avec 24 par défaut. Ce nombre précise la cadence des images stockées. Le lecteur suit son horloge et saute les images en retard si le processeur, l’accès au support ou le transfert vidéo ne suit pas. Commencez par le réglage standard. Pour une scène qui ne se compresse presque pas, prévoyez environ 6 Mio/s en standard à 24 images/s et 53 Mio/s en HD à 30 images/s. Le poids réel varie selon le contenu. Les aplats et les images répétées coûtent beaucoup moins.

Pour préparer une ressource à ouvrir plus tard, exécutez `npx vuefi media intro.mp4 --quality hd --fps 30`. Les attributs du template s’utilisent avec `src` ou `source`. Les fichiers lus par `:file` ont déjà leur résolution et leur cadence. Recompilez les applications plus anciennes avant d’ouvrir un fichier préparé avec les nouveaux réglages.

## Réduire la taille d'un film

Le réglage par défaut `compression="adaptive"` conserve les pixels RGB565. C'est un bon point de départ pour les interfaces, illustrations et écrans avec du petit texte.

Pour une vidéo détaillée, essayez `compression="jpeg"`. Chaque image devient un JPEG indépendant. Cela facilite le déplacement dans le film et réduit souvent la quantité de données lues sur la clé. La conversion perd de la précision, surtout aux contours colorés. Le décodage demande plus de calcul. Les zones très répétitives peuvent prendre plus de place qu'avec le réglage par défaut. Comparez les [mesures sur six scènes](performance.md#taille-des-vidéos) et vérifiez la fluidité sur la machine cible.

```html
<video src="./flight.mp4" compression="jpeg" controls
       storage="external" width="800" height="450" />
```

Dans le projet `projection`, ajoutez simplement `compression="jpeg"` à la balise `<video ref="film" ...>` existante pour conserver les boutons et les sous-titres du modèle. Le build convertit la vidéo avec [l'encodeur MJPEG de FFmpeg](https://ffmpeg.org/ffmpeg-codecs.html#mjpeg). La [lecture native](../runtime/mjpeg.h) utilise le même décodeur JPEG que les photos. On peut conserver la vidéo dans un EFI autonome avec `storage="embedded"`. Le choix de compression ne change ni les échantillons audio ni les sous-titres du lecteur.

Pour ajouter un film après le build, utilisez `npx vuefi media mon-film.mp4 --compression jpeg` et ouvrez le résultat avec un lecteur `:file` compilé à partir de VueFI 0.35. L'attribut `compression` s'applique à la conversion d'une source locale. Il n'est donc pas accepté sur un lecteur de fichiers déjà convertis ou sur un lecteur audio.

## Distribuer les médias

| Choix dans le template | Effet du build |
| --- | --- |
| `storage="auto"` ou rien | VueFI intègre les petits clips dans la limite de 16 Mio cumulés. Ceux qui dépassent ce budget sont placés dans `dist/EFI`. |
| `storage="embedded"` | L’exécutable doit contenir cette ressource. Le build traite les demandes explicites en premier et indique si elles dépassent 48 Mio. |
| `storage="external"` | VueFI place ce clip dans `dist/EFI` au format VFM, MP4 ou dans le format original avec `direct`. Le code natif le lit par blocs. |

`npx vuefi build --media-storage external` force le stockage séparé pour le projet et ses applications secondaires. Les valeurs `auto` et `embedded` fonctionnent aussi. L’option peut être passée à `run`. **L’ISO inclut tous les fichiers générés pour ce build.** Si vous copiez les fichiers sur un volume FAT, copiez le dossier `dist/EFI` entier à la racine. Gardez les noms et les chemins. `--no-iso` conserve les fichiers nécessaires au démarrage.

Pour choisir un média après le démarrage, utilisez `<video :file="path" controls />` ou `<audio :file="path" controls />`. Une chaîne vide met le lecteur en attente. Pour la vidéo, la valeur de `path` doit être un chemin absolu de fichier VFM, [AVI Motion JPEG](avi.md) ou [MP4, M4V ou MOV](mp4.md), éventuellement préfixé par le [volume](uefi.md#parcourir-le-volume), par exemple la valeur de `<input type="file" accept=".avi,.mp4,.mov,.m4v,.vfm" v-model="path" />`. Le lecteur vidéo attend des images et le lecteur audio une piste audio. `<audio :file>` accepte aussi les [WAV entiers ou flottants, MP3, AAC-LC (ADTS, M4A, MP4, M4V, MOV) et Ogg Vorbis](audio.md) du disque, sans étape de conversion. Avec `npx vuefi media mon-film.mp4`, créez un fichier `mon-film.vfm` près du fichier original pour un volume de test. Cette commande refuse d’écraser un fichier existant. Les sources `src` du template ne nécessitent aucune commande supplémentaire.

Un fichier manquant, illisible ou mal formé déclenche `@error` et renseigne `$event.error`. Les autres contrôles restent utilisables. Remettez le fichier au bon endroit et appelez `player.value.load()` pour réessayer. L’aperçu inclut dans sa mémoire les fichiers externes déterminés au build et les présente dans son faux répertoire `\\EFI`. Il ne découvre aucun volume de la machine hôte.

## Choisir les décodeurs

Un lecteur sans `formats` accepte par défaut tous les formats de fichiers prévus pour sa balise. Si votre application ne lit qu’un type de fichier, indiquez-le dans le template pour limiter la taille de l’exécutable et la mémoire de l’aperçu. Voici un lecteur WAV autonome.

```vue
<script setup>
const chemin = ref('')
const lecteur = ref(null)
</script>
<template>
  <main>
    <h1>Écouter un WAV</h1>
    <label for="piste">Choisir une piste</label>
    <input id="piste" type="file" accept=".wav" v-model="chemin" />
    <audio ref="lecteur" :file="chemin" formats="wav" controls autoplay />
    <p v-if="lecteur.error">{{ lecteur.error }}</p>
    <button v-if="chemin" @click="chemin = ''">Fermer le fichier</button>
  </main>
</template>
<style>
main { padding: 20px; gap: 12px; }
audio { width: 440px; }
</style>
```

- `accept` filtre le sélecteur. `formats` limite les extensions autorisées par ce lecteur, y compris si un autre lecteur de la même application ouvre d’autres formats.
- Pour l’audio, choisissez parmi `wav, mp3, aac, m4a, mp4, m4v, mov, ogg, oga, vfm`. Pour la vidéo, utilisez `vfm, avi, mp4, m4v, mov`. Les majuscules et le point initial sont facultatifs. `formats=".OGG, .OGA"` inclut les deux extensions, avec un seul décodeur Vorbis.
- La liste est littérale. Sa modification demande une nouvelle compilation. Une extension inconnue, répétée ou absente est signalée à la compilation. Un chemin exclu déclenche `@error` et le message cite les extensions admises. Le décodeur vérifie aussi le contenu réel.
- L’attribut s’utilise exclusivement avec `:file`. Pour `src` et `:src`, VueFI connaît déjà les médias du projet et sélectionne automatiquement le code utile. Les [mesures de taille](performance.md#sélection-des-décodeurs) montrent le gain sur un lecteur de fichiers.

## Compatibilité des fichiers VFM

Les lecteurs construits avec VueFI 0.35 acceptent VFM1, VFM2 et VFM3. Le format VFM3 est réservé à `compression="jpeg"` et ne peut pas être combiné avec `--vfm1`. VueFI 0.25 à 0.34 accepte VFM1 et VFM2. Par défaut, la conversion compare plusieurs encodages de chaque image et ne passe à VFM2 que si des instructions étendues gagnent de la place. Le build automatise le choix, que le média soit incorporé à l’exécutable ou livré sur le disque. La conversion en RGB565 conserve 5 bits de rouge, 6 de vert et 5 de bleu. La compression supplémentaire préserve exactement ces pixels.

Pour alimenter une application déjà installée, `vuefi media` affiche le format choisi, la durée, la taille et les caractéristiques du résultat. Un ancien lecteur ne reconnaît pas VFM2. Pour une application construite avec VueFI 0.12 à 0.24, utilisez la commande ci-dessous. Conservez les dimensions et la cadence par défaut pour les lecteurs antérieurs à 0.23. La commande refuse de remplacer un fichier existant.

```sh
npx vuefi media presentation.mp4 --vfm1
```

[Mesures et protocole de compression](performance.md#taille-des-vidéos) · [Disposition des fichiers VFM](vfm.md)

## Intégrer un lecteur

Copiez les fichiers du modèle dans le dossier du composant. Le chemin doit être relatif au composant et rester dans le projet.

```vue
<script setup>
const film = ref(null)
const finished = ref(false)
const level = ref(70)
</script>
<template>
  <main>
    <video ref="film" width="480" controls :volume="level" poster="./dawn.png"
      @ended="finished = true" @play="finished = false">
      <source src="./flight.mp4" type="video/mp4" />
      <track src="./sky.vtt" kind="captions" srclang="en" label="English" default />
      <track src="./ciel.vtt" kind="captions" srclang="fr" label="Français" />
    </video>
    <button @click="film.value.play()">Lire</button>
    <button @click="film.value.pause()">Pause</button>
    <button @click="film.value.currentTimeMs = 1500">Aller à 1,5 s</button>
    <button @click="film.value.nextCaptionTrack()">Sous-titres</button>
    <p>Piste {{ film.captionTrack >= 0 ? film.captionLabel : 'désactivée' }}</p>
    <p v-if="finished">Fin</p>
    <p v-if="!uefi.audio">Pas de sortie audio compatible.</p>
    <audio controls src="./switch.wav" />
  </main>
</template>
```

Utilisez un `src` direct ou une liste de `<source>`. Si vous proposez plusieurs fichiers, le compilateur utilise la première source locale reconnue par ffprobe. `:src="intro ? './intro.mp4' : './loop.mp4'"` prépare les deux. Un `v-if` qui retire un lecteur arrête la lecture et libère son état. Pour une liste, donnez à chaque ligne une [clé stable](#lecteurs-dans-une-boucle).

| Attribut | Comportement |
| --- | --- |
| `controls` | Barre de lecture native. Sans cet attribut, pilotez le lecteur par sa référence. Un lecteur audio sans commandes ne dessine rien. |
| `autoplay`, `loop`, `muted` | Présence de l’attribut ou liaison booléenne. Le démarrage automatique se décide au chargement du clip. |
| `volume`, `playback-rate` | Entiers en pourcentage. Volume de 0 à 100 et vitesse de 25 à 400. La vitesse modifie aussi la hauteur du son. |
| `balance` | Position stéréo de −100 à 100. Le centre vaut zéro. [Régler chaque canal](audio.md#balance-et-boucles). |
| `width`, `height` | Pixels, les propriétés CSS ont priorité. La vidéo conserve ses proportions et utilise des bandes noires. |
| `poster` | PNG local affiché avant le démarrage ou après `stop()`. |
| `preload="auto"`, `playsinline` | Les métadonnées sont lues à la création du lecteur. La lecture commence dans la page. |
| `<track>` | Piste WebVTT de type `subtitles` ou `captions`. La piste marquée `default` est active au départ, à défaut la première. |
| `caption-track` | Indice à partir de zéro, ou `-1` pour masquer les sous-titres. Prioritaire sur `default`. Accepte une liaison numérique. |

Les commandes au clavier s’appliquent lorsque le lecteur a le focus. **Espace** ou **Entrée** bascule entre lecture et pause, **S** arrête, **M** coupe le son, les flèches horizontales déplacent la tête de lecture et les flèches verticales ajustent le volume. **F** bascule en plein écran. **Échap** quitte d’abord le plein écran. **Tab** passe au contrôle suivant. Cliquez ou faites glisser la tête de lecture ou le volume. La barre affiche le temps et la durée à partir de 380 pixels de large. Les petits lecteurs masquent certains boutons.

Pour remplir une vignette carrée de 180 pixels en gardant la partie gauche du film, utilisez `video { width: 180px; aspect-ratio: 1; object-fit: cover; object-position: left; }` et laissez la hauteur automatique. Avec `contain`, la vidéo reste entière et les marges libres suivent la position choisie. Le même placement s’applique à l’affiche. Le plein écran reprend le film entier centré. Voir les [dimensions CSS](styles.md#dimensions-et-calculs).

### Sous-titres

Quand le lecteur a le focus, **C** passe à la langue suivante, désactive les sous-titres après la dernière piste puis revient à la première. Le bouton **CC** offre le même parcours à partir de 320 pixels de largeur. La vidéo et le son continuent sans interruption. En pause, le texte suit immédiatement un changement de langue ou de position.

Chaque piste est un fichier local UTF-8. Voici un exemple avec deux lignes et un identifiant facultatif.

```text
WEBVTT

vent
00:00.500 --> 00:01.750
[Le vent se lève]
Au-dessus des collines
```

Le début de chaque intervalle est inclus, sa fin est exclue. VueFI accepte les horodatages `mm:ss.mmm` et `hh:mm:ss.mmm`, les blocs `NOTE` et les entités `&amp;`, `&lt;`, `&gt;` et `&nbsp;`. Une vidéo accepte 8 pistes de 64 Kio chacune et jusqu’à 512 entrées par piste, classées par début. Utilisez jusqu’à quatre répliques en même temps. Le texte de chaque réplique est limité à 160 unités UTF-16 et trois lignes. Le lecteur tient compte des sauts de ligne et de la largeur. Préférez des textes courts, les lignes au-delà de la troisième ou de la place disponible sont coupées. Le [guide WebVTT](captions.md) explique le placement, les couleurs, la mise en forme et l’identification des voix.

Sur une référence vidéo, `captionCount` donne le nombre de pistes et `captionTrack` l’indice courant. Utilisez `film.value.captionTrack = 1`, `film.value.setCaptionTrack(1)` ou `film.value.nextCaptionTrack()`. Une valeur dynamique hors limites désactive les sous-titres. `captionLanguage` correspond à `srclang`, `captionLabel` à `label` ou à la langue si le libellé manque. `cueText` contient le texte courant, ou une chaîne vide entre deux interventions. `cueCount` indique le nombre de répliques actives. `cueVoice`, `cueId`, `cueStartMs` et `cueEndMs` décrivent la première. Les événements `@trackchange` et `@cuechange` se déclarent sur `video` et exposent ces propriétés sur `$event`.

### Programmer les commandes

Dans le script, utilisez `film.value.play()`. Dans le template, `film.play()` est également accepté.

- `play()`, `pause()`, `toggle()`, `stop()`, `load()`, `requestFullscreen()`, `exitFullscreen()`.
- `setBalance(n)` ou `film.value.balance = n` ajuste la balance. `@volumechange` transmet la valeur retenue. La propriété CSS `accent-color` personnalise les barres de lecture et de volume.
- `seek(s)` et `seekMs(ms)` déplacent la tête de lecture. `currentTime` est en secondes entières et `duration` est arrondie à la seconde supérieure. Utilisez `currentTimeMs` et `durationMs` pour la précision.
- `volume`, `muted`, `loop`, `playbackRate`, `currentTime` et `currentTimeMs` sont modifiables. Les quatre premiers disposent aussi de `setVolume(n)`, `setMuted(bool)`, `setLoop(bool)` et `setPlaybackRate(n)`.
- `videoWidth`, `videoHeight`, `frameRate` et `frameCount` décrivent les images du lecteur. `frameRateNumerator` et `frameRateDenominator` permettent de retrouver la cadence exacte des AVI et la cadence moyenne du [lecteur MP4](mp4.md). Pour une cadence variable, `currentFrame` suit la table des durées. `currentFrame` est l’indice courant, à partir de zéro. Ces propriétés en lecture seule renvoient zéro en l’absence de vidéo chargée.
- `playing`, `paused`, `ended`, `fullscreen`, `duration`, `durationMs`, `audioAvailable` et `error` sont en lecture seule.
- `peakAt(i, colonnes, 'left')` lit la crête d’une portion de la piste préparée à la compilation. Contrairement aux indicateurs instantanés `peakLeft` et `peakRight`, cette valeur sert à dessiner la piste entière même à l’arrêt. [Forme d’onde et repères dans Cue Studio](studio.md).
- Événements disponibles `@loadedmetadata`, `@play`, `@pause`, `@ended`, `@timeupdate`, `@seeking`, `@seeked`, `@volumechange`, `@ratechange` et `@error`. Par exemple, `@timeupdate="ms = $event.currentTimeMs"` met à jour une ref environ quatre fois par seconde. Les événements identiques sont regroupés par rendu. En boucle, la lecture repart sans événement de fin.

## Lecteurs dans une boucle

Utilisez `ref([])` pour obtenir les lecteurs d'une boucle `v-for` et `ref(null)` pour une référence individuelle. Voici une petite boîte à sons à essayer dans le modèle `cinema`. Les deux boutons jouent le même échantillon à des vitesses et sur des canaux différents. Cliquez sur **Inverser** pour changer l'ordre.

```vue
<script setup>
const pads = ref([])
const sounds = reactive([
  { name: 'Gauche', side: -100, rate: 75 },
  { name: 'Droite', side: 100, rate: 125 }
])
const last = ref('Aucun')

function trigger(i) {
  pads.value[i].stop()
  pads.value[i].play()
}
</script>
<template>
  <main>
    <p>{{ pads.length }} sons · Dernier bouton · {{ last }}</p>
    <div v-for="(sound, i) in sounds" :key="sound.name">
      <audio ref="pads" src="./switch.wav"
        :balance="sound.side" :playback-rate="sound.rate"
        @play="last = sound.name" />
      <button @click="trigger(i)">{{ sound.name }}</button>
    </div>
    <button @click="sounds.reverse()">Inverser</button>
    <p v-if="pads.length">Premier canal · {{ pads[0].balance }}</p>
    <p v-if="!uefi.audio">Pas de sortie audio compatible.</p>
  </main>
</template>
```

- La référence expose `.length` et les indices entiers. Elle suit l'ordre du dernier rendu, à partir de `onMounted`. Après une modification de la liste, attendez le rendu suivant avant de lire les nouveaux indices. Testez la longueur avant une lecture dans le template. La liste des lecteurs est en lecture seule. Modifiez le tableau de données pour ajouter, déplacer ou retirer des éléments.
- La clé `:key` identifie la piste, indépendamment de sa position. En conservant la clé et la source, un tri garde la position, le volume, la lecture en cours et le focus. Sans clé, l'indice sert d'identité. Une clé en double produit une erreur.
- Les lecteurs individuels ont chacun un emplacement réservé. Les boucles se partagent les emplacements restants sur les 16 disponibles, audio, vidéo et GIF compris. Un lecteur retiré pendant le rendu libère sa place et son fichier. `v-show` conserve le lecteur. Pour parcourir une longue collection, utilisez un lecteur commun et des boutons de sélection.

## Compatibilité et limites

- **QEMU** propose `vuefi run --audio hda`, `--audio ac97` ou `--audio none`. Le choix par défaut `auto` ajoute AC97 si un des exécutables utilise le son. Dans une VM manuelle, exposez `AC97` ou un contrôleur `intel-hda` avec un codec `hda-output`. Vérifiez aussi la sortie de QEMU sur l’hôte.
- **VirtualBox** demande d’activer la sortie dans les paramètres audio de la machine. Les deux contrôleurs **Intel HD Audio** et **ICH AC97** ont été vérifiés sous VirtualBox 7.2. Le test lit les échantillons stéréo produits par la carte virtuelle et contrôle une tonalité de 600 Hz sur les deux canaux. Aucun micro ni haut-parleur physique n’est utilisé.
- **PC physique** reste à valider. Le pilote accepte Intel AC’97 `8086:2415` ou un contrôleur Intel ou AMD HD Audio libre de classe 040300 avec une sortie analogique stéréo directe ou passant par des mélangeurs et sélecteurs standards. Les chemins nécessitant un DSP ou une configuration propriétaire, les sorties HDMI et les casques USB restent hors périmètre. Sans périphérique compatible, la vidéo avance, l’icône du son est barrée et `@error` permet d’afficher un message. `uefi.audio` signale la disponibilité du périphérique et `uefi.audioDevice` son nom. [Tester et diagnostiquer le son](audio.md).
- **Aperçu**. Le même décodeur et le même mixeur sont compilés en WebAssembly. Web Audio transmet les échantillons au navigateur après interaction. Le matériel du poste de développement est indépendant du contrôleur disponible au démarrage.
- Avec `src` sans `direct`, les conteneurs MP4, MOV, WebM, MKV, AVI, GIF, Ogg, WAV, FLAC, AAC, M4A, Opus et MP3 passent par les codecs installés sur le poste de développement. Première piste vidéo et première piste audio, sans flux réseau, listes de lecture, DRM ou capture micro. Le moteur accepte jusqu’à 16 lecteurs, selon la mémoire disponible. Le format VFM accepte 240 secondes et le budget classique atteint 256 Mio, dont 48 Mio maximum intégrés. Pour les [films plus volumineux](large-video.md), utilisez la conversion automatique H.264 ou le profil natif MP4. Une scène photographique détaillée peut occuper environ 6 Mio par seconde au profil standard. Essayez `compression="jpeg"` ou réduisez sa résolution ou sa durée. Les projets sans médias restent indépendants de FFmpeg.
- Le compilateur prépare des [images à la résolution choisie](#choisir-la-qualité) et du PCM stéréo 16 bits à 48 kHz. Un index localise chaque image RGB565. Lors d’un saut, le décodeur lit au plus une image complète puis huit mises à jour. La fluidité réelle dépend de la vitesse du GOP et du processeur. En cas de cadence insuffisante, réduisez les dimensions affichées ou le profil de conversion.

## Pourquoi cette architecture

[La conversion](../src/media/convert.js) et l’indexation ont lieu pendant le build. Le build applique [l’orientation de la source](https://ffmpeg.org/ffmpeg.html#Video-Options) et [convertit la cadence](https://ffmpeg.org/ffmpeg-filters.html#fps-1). La position initiale de chaque piste est lue avec ffprobe. Le convertisseur rétablit le délai relatif par du silence ou des images noires avant la première image. La précision est d’un échantillon pour le son et d’une image pour la vidéo. Le compilateur C fourni lit les octets avec `#embed`. Pour une chaîne système, utilisez une version de Clang qui gère C23 et cette directive. [Le lecteur](../runtime/player.h) ne conserve qu’une image de travail. [Le mixeur](../runtime/media.h) additionne les pistes puis sature la sortie sur 16 bits.

Pour les médias séparés, [le lecteur VFM](../runtime/stream.h) vérifie la taille, les dimensions, les horodatages et les positions avant décodage. Pour les images, le moteur réserve 2 octets par pixel pour le décodage et jusqu’à 3 octets par pixel plus 8 octets pour la lecture par paquets. La marge passe à 4 Kio si le lecteur prend en charge VFM3. Ces tampons sont partagés par les lecteurs et dimensionnés sur la plus grande image du projet. Un `<video :file>` réserve la capacité HD, environ 4,4 Mio pour les deux tampons. Chaque flux ouvert ajoute une fenêtre de lecture de 64 Kio et environ 47 Kio d’index. Un [fichier MP3 ouvert directement](audio.md#ouvrir-un-mp3-depuis-une-clé) ajoute le décodeur et son cache. Pour un [Ogg Vorbis](audio.md#ouvrir-un-ogg-vorbis), prévoyez aussi la taille du fichier compressé. Un Canvas qui utilise `drawImage` depuis une vidéo demande aussi une copie RGBA partagée. Les accès utilisent [EFI_FILE_PROTOCOL](https://uefi.org/specs/UEFI/2.11/13_Protocols_Media_Access.html) en lecture seule. La mémoire du build et de l’aperçu inclut les octets compressés complets.

[Le pilote AC’97](../runtime/ac97.h) utilise [PCI I/O](https://uefi.org/specs/UEFI/2.10/14_Protocols_PCI_Bus_Support.html) pour réserver et mapper la mémoire DMA. La tête de lecture audio cadence le changement d’image quand le contrôleur est actif. Le pilote arrête la lecture et restitue les ressources à la sortie et avant de lancer une autre application. Les structures et registres ont été vérifiés avec [EDK II](https://github.com/tianocore/edk2/blob/master/MdePkg/Include/Protocol/PciIo.h) et [l’émulation AC’97 de QEMU](https://github.com/qemu/qemu/blob/master/hw/audio/ac97.c).

[Le pilote HD Audio](../runtime/hda.h) utilise le même protocole PCI I/O. Il suit les registres et les commandes de la [spécification Intel HD Audio 1.0a](https://www.intel.com/content/dam/www/public/us/en/documents/product-specifications/high-definition-audio-specification.pdf), en particulier les sections 3 et 7. La détection utilise les files CORB et RIRB (2, 16 ou 256 entrées indépendamment), avec une commande à la fois et un délai d’attente borné. L’interface de commande immédiate facultative n’a donné que des réponses nulles lors de nos essais sous VirtualBox. Le moteur réserve un seul flux de sortie. Il ignore les contrôleurs occupés, refuse les adresses DMA incompatibles et ne modifie les réglages du codec qu’au premier son. Les fréquences de sortie prises en charge sont 48 kHz et 44,1 kHz. Un bloc du mixeur contient 960 échantillons par canal. À 44,1 kHz, le pilote le ramène à 882 par interpolation linéaire en conservant la même durée de 20 ms.

Le protocole [Audio I/O d’OpenCore](https://github.com/acidanthera/OpenCorePkg/blob/master/Include/Acidanthera/Protocol/AudioIo.h) fournit aussi une API de lecture asynchrone quand son pilote est déjà chargé. Les machines de test démarrent VueFI directement. Le choix de PCI I/O permet de fonctionner sans exiger l’installation d’un autre environnement de démarrage. VueFI ne dépend pas du code de ces pilotes externes.

Les [tests de sortie](../test/firmware.qemu.js) couvrent les contrôleurs AC97, ICH6 et ICH9 de QEMU. Les [essais VirtualBox](../test/virtualbox.js) contrôlent le flux de sortie du pilote virtuel avec le mécanisme de diagnostic de [VirtualBox](https://github.com/mirror/vbox/blob/master/src/VBox/Main/src-client/ConsoleImplConfigCommon.cpp). Les [tests du tampon audio](../test/audio.c) vérifient également le retour en début de tampon, le comportement en cas de retard ou d’erreur et l’ordre de libération des ressources.
