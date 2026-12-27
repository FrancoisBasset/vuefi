# Lire un MP4 depuis une clé

La [médiathèque](../examples/library/App.vue) propose deux films pour comparer les chemins de lecture.

- **F2** ouvre le film converti par VueFI à la compilation. Utilisez `<video src="./intro.mp4" controls />` pour vos projets. FFmpeg et ffprobe s’exécutent sur le poste de développement. Ils prennent notamment en charge des codecs que le lecteur de fichiers du firmware ne connaît pas.
- **F7** ouvre [Cove](../examples/library/cove.mp4), un fichier MP4 de douze secondes copié tel quel dans le répertoire `EFI`. Avec `<video :file="path" controls />`, le firmware peut ouvrir un autre film compatible ajouté sur la clé après la compilation. Le bouton **Audio only** ouvre uniquement la piste sonore.

![Cove à la sixième seconde, lu depuis le volume USB dans QEMU](images/cove.png)

Pour intégrer ce même film dans l’EFI, utilisez `<video direct src="./cove.mp4" controls />`. Le lecteur prend alors son entrée directement en mémoire. L’exemple [Signal check](testcard.md) utilise cette méthode. Consultez [les choix de stockage](media.md#conserver-le-fichier-original) pour les fichiers volumineux.

## Un lecteur sans outil vidéo à installer

Créez un projet avec `npx vuefi new phare -t library`. Conservez `cove.mp4` et remplacez `phare/App.vue` par le composant ci-dessous. Cette variante utilise uniquement le lecteur de fichiers. Le build fonctionne donc aussi sur un poste sans FFmpeg.

```vue
<script setup>
const chemin = ref('\\EFI\\COVE.MP4')
const film = ref(null)

function milieu() {
  film.value.pause()
  film.value.seekMs(film.value.durationMs / 2)
}
</script>

<template>
  <main>
    <link rel="attachment" href="./cove.mp4" />
    <h1>Le phare</h1>
    <video ref="film" :file="chemin" formats="mp4,m4v,mov"
           width="480" height="270" controls loop />
    <p v-if="film.error">{{ film.error }}</p>
    <p v-else>Image {{ film.currentFrame + 1 }} sur {{ film.frameCount }}</p>
    <div>
      <button @click="film.toggle()">Lecture / pause</button>
      <button @click="milieu">À mi-parcours</button>
      <button @click="film.stop()">Début</button>
    </div>
    <label for="picker">Autre film</label>
    <input id="picker" type="file" accept=".mp4,.m4v,.mov" v-model="chemin" />
  </main>
</template>

<style>
main { padding: 20px; gap: 10px; }
div { display: flex; gap: 8px; flex-wrap: wrap; }
video { max-width: 100%; background: black; }
</style>
```

Dans `phare`, lancez `npx vuefi dev` pour tester l’aperçu ou `npx vuefi run --audio hda` pour démarrer dans QEMU. Cliquez sur **À mi-parcours**. La lecture se met en pause à six secondes, sur l’image 145. **Lecture / pause** reprend le film et **Début** le ramène à sa première image. Avec le focus sur la vidéo, **F** bascule en plein écran.

`link` ajoute une [pièce jointe](images.md#fournir-les-fichiers-de-départ). Gardez ensemble les fichiers de `dist/EFI` ou utilisez l’ISO. Pour obtenir un lecteur à distribuer seul, retirez la ligne `link` et initialisez `chemin` avec `ref('')`. Le sélecteur accède aux volumes montés par le firmware. L’aperçu utilise un volume virtuel et les pièces jointes du projet.

## Choisir un fichier

Les extensions `.mp4`, `.m4v` et `.mov` désignent ici des conteneurs. Pour le lecteur direct, vérifiez aussi les pistes. Si le film est refusé, la [conversion automatique](media.md) par `src` reste la solution la plus simple. Pour conserver un lecteur de fichiers, vous pouvez également lui donner `formats="mp4,mov,m4v,vfm"`, ajouter `.vfm` à `accept` et préparer le film avec `npx vuefi media mon-film.mp4`.

| Partie | Ce que lit `:file` |
| --- | --- |
| Conteneur | Fichier local non fragmenté, jusqu’à six heures et 128 Gio pour le lecteur [de grands fichiers](large-video.md). Le lecteur choisit la première piste vidéo et, si elle existe, la première piste audio. Les données peuvent être entrelacées sur disque. |
| Vidéo H.264 | Profil Baseline, y compris Constrained Baseline, entrée `avc1`, 8 bits 4:2:0, progressif. Une configuration SPS/PPS fixe, au plus quatre images de référence et 250 images entre deux accès indépendants. Pas de profil Main ou High, de trames B ou de réordonnancement. |
| Vidéo Motion JPEG | Portrait ou paysage, une image JPEG séquentielle complète par paquet, entrée `jpeg` ou `mp4v` avec type JPEG. |
| Géométrie | Pixels carrés, sans rotation de piste. Au plus 1 920 pixels par côté, 2 073 600 pixels par image et 8 192 blocs de 16 × 16 pour H.264. La conversion YUV accepte les matrices usuelles BT.601 et BT.709 en plage limitée ou complète. |
| Cadence | Durées fixes ou variables, jusqu’à 50 images par seconde et 12 000 images par piste. Le film commence au temps zéro. Les montages vidéo complexes sont exclus. |
| Son | Aucune piste ou [AAC-LC](audio.md#ouvrir-un-m4a) mono ou stéréo. Les silences initiaux et le retrait du délai d’encodage suivent la liste de montage audio. Une piste incompatible déclenche une erreur même si le volume est à zéro. |

## Pendant la lecture

Le [lecteur](../runtime/movie.h) construit un index des paquets, des instants d’affichage et des images indépendantes. Les données audio et vidéo avancent sur la même horloge. Pour un saut arrière, le [décodeur](../runtime/movie_frame.h) repart de l’image indépendante précédente et reconstruit les références nécessaires. Un film contenant de longues séquences entre deux images indépendantes peut donc réagir moins vite. Pour les commandes de montage, préférez des intervalles courts ou le [format VFM](vfm.md).

Le firmware ne conserve pas le film décompressé en mémoire. Le décodeur H.264 réserve environ 0,77 Mio pour Cove et jusqu’à 17,26 Mio au format 1080p, en plus des index, du son et des surfaces partagées. Le changement de fichier ou la suppression du lecteur libère cet espace. Le rythme obtenu dépend du processeur, du stockage et du firmware. Voir les [mesures](performance.md).

Un fichier absent, une piste incompatible ou une erreur pendant le décodage renseigne `film.error` et déclenche `@error`. La page reste disponible pour choisir un autre fichier. Utilisez des médias locaux de confiance. Les [tests du lecteur](../test/movie.test.js) couvrent les images, le son, les changements de position et les erreurs. Aucun essai sur PC physique n’est revendiqué ici.

Références techniques utilisées pour l’implémentation du lecteur [QuickTime](https://developer.apple.com/standards/qtff-2001.pdf), de la [configuration AVC](https://developer.apple.com/documentation/quicktime-file-format/avc_decoder_configuration_atom), du [décodage H.264](https://www.itu.int/rec/T-REC-H.264/en) et de la [conversion YUV](https://learn.microsoft.com/en-us/windows/win32/medfound/recommended-8-bit-yuv-formats-for-video-rendering). La version et les licences du décodeur figurent dans [les notes de dépendances](../runtime/vendor/README.md#h264bsd).
