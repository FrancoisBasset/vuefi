# Lire un AVI depuis une clé

Un lecteur `<video :file="path">` peut ouvrir un fichier AVI contenant des images Motion JPEG et, en option, une piste PCM. L'application lit les octets du disque elle-même. La machine de développement peut aussi compiler ce lecteur sans FFmpeg. Pour les MP4, M4V et MOV compatibles, voir le [lecteur H.264 et Motion JPEG](mp4.md). Pour les fichiers WebM ou un autre codec, utilisez [la conversion automatique par `src`](media.md) ou `vuefi media`.

## Premier essai

Placez votre film compatible sous le nom `detail.avi` à côté de `App.vue`. Si vous avez FFmpeg sur votre poste, cette commande permet de fabriquer une mire animée de deux secondes. Elle ne modifie aucun fichier existant.

```sh
ffmpeg -n -f lavfi -i "testsrc2=s=192x108:r=30000/1001:d=2" -threads 1 -c:v mjpeg -q:v 3 detail.avi
```

Copiez le composant ci-dessous dans `App.vue`. Lancez `npx vuefi dev` ou démarrez l'ISO avec `npx vuefi run`. Ouvrez le champ, entrez dans le dossier **EFI** et choisissez **DETAIL.AVI**. Appuyez sur **Tab** puis **Espace** pour démarrer la lecture. La touche **F** bascule en plein écran.

```vue
<script setup>
const path = ref('')
const film = ref(null)
</script>
<template>
  <main>
    <link rel="attachment" href="./detail.avi" />
    <h1>Projection</h1>
    <label for="picker">Film sur le disque</label>
    <input id="picker" type="file" accept=".avi,.vfm" v-model="path" />
    <video ref="film" :file="path" controls width="480" height="270" />
    <p v-if="film.error">{{ film.error }}</p>
    <p v-if="film.frameCount">Image {{ film.currentFrame + 1 }} sur {{ film.frameCount }}</p>
    <button @click="path = ''">Fermer le film</button>
  </main>
</template>
<style>
main { padding: 18px; gap: 8px; }
video { max-width: 100%; }
</style>
```

La ligne `link` copie le film tel quel sur le support et dans le volume de prévisualisation. Retirez cette ligne pour obtenir un lecteur autonome et choisir vos films après le démarrage. L'aperçu ne lit pas les disques physiques. Avec la pièce jointe, conservez tout le répertoire `dist/EFI` ou utilisez l'ISO qui le contient déjà.

## Formats reconnus

- Conteneur [AVI RIFF classique](https://learn.microsoft.com/en-us/windows/win32/directshow/avi-riff-file-reference), un seul segment, une piste vidéo `MJPG` et éventuellement une piste [PCM](audio.md). Les données doivent suivre l'ordre de lecture. Les pistes commencent ensemble.
- Images JPEG séquentielles autonomes, une par paquet, dimensions constantes. Une entrée vidéo vide après la première image répète la précédente. Le décodeur refuse les JPEG progressifs, les trames entrelacées réparties sur deux JPEG et les fichiers nécessitant des tables de décodage externes.
- Au maximum 1280 pixels par côté, 921 600 pixels par image, 1 à 50 images/s, 240 secondes et 256 Mio par fichier. Les indices acceptent au plus 12 000 images, 32 768 blocs sonores et 65 536 entrées RIFF visitées. Le lecteur ne prend pas en charge les fichiers OpenDML à plusieurs segments ni une chronologie définie exclusivement par l'index.
- Une piste mono ou stéréo en [PCM entier ou flottant](audio.md#précision-des-fichiers-wav), de 8 à 96 kHz. Une piste audio compressée dans cet AVI empêche l'ouverture. Utilisez `vuefi media detail.avi` dans ce cas. Le lecteur `audio` seul ouvre des WAV, MP3, Ogg Vorbis et VFM.
- Le lecteur respecte le rapport [`dwRate / dwScale`](https://learn.microsoft.com/en-us/previous-versions/ms779638%28v%3Dvs.85%29) avec un dénominateur maximal de 1 000 000. `frameRate` donne la cadence arrondie. `frameRateNumerator` et `frameRateDenominator` exposent les deux entiers pour les calculs précis.

## Mémoire et erreurs

Le [lecteur AVI](../runtime/avi.h) parcourt les listes à l'ouverture pour construire ses propres index. Cette étape peut prendre du temps sur un support lent. Il ignore les positions de l'index facultatif `idx1`. Les longueurs des images et les positions des blocs audio demandent environ 303 Kio supplémentaires par AVI ouvert. À la lecture, les [images JPEG](../runtime/mjpeg.h) sont décodées directement dans le même tampon que les [films VFM](vfm.md). Les échantillons PCM sont lus par fenêtres de 64 Kio.

Les erreurs de format ou de lecture déclenchent `@error` et renseignent `film.error`. La page reste interactive. Si le codec ne convient pas, essayez la version convertie. La chaîne vide ferme le fichier.
