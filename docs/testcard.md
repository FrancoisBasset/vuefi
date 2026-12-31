# Tester un PC avec Signal check

Le [modèle testcard](../examples/testcard/App.vue) réunit une mire vidéo, trois commandes stéréo et les mesures de la souris et du clavier. Son MP4 et son WAV sont inclus tels quels dans l’exécutable. Une installation de VueFI suffit pour le construire.

```sh
npx vuefi new signal -t testcard -y
cd signal
npx vuefi build
```

Lancez `npx vuefi dev` pour un premier essai. Utilisez `npx vuefi run --audio hda` avec [QEMU et OVMF](uefi.md). Dans VirtualBox, montez `dist/signal.iso` comme DVD d’une machine x64 avec EFI et Intel HD Audio. Sur une clé, suivez le [guide de démarrage](uefi.md#démarrer-sur-une-clé-usb). Dans la [galerie complète](examples.md), la touche **F5** ouvre cette application.

![Signal check en cours de lecture sur le contrôleur Intel HD Audio de QEMU](images/testcard.png)

## Ce que vous pouvez vérifier

1. **V** démarre ou suspend le film. La mire contient 144 images à 24 images par seconde. L’aiguille fait un tour en six secondes. À chaque seconde, la zone centrale s’éclaire et le son alterne entre gauche et droite. Le film repart automatiquement. **Full screen** agrandit la vidéo et **Échap** revient à la mire.
2. **L** envoie un signal à gauche, **R** à droite et **B** aux deux sorties. Chaque touche suspend le film et lance une tonalité de 600 Hz pendant une seconde et demie. Commencez à faible volume sur les enceintes. Si la sortie est indisponible, les trois boutons se désactivent et la vidéo reste utilisable. L’aperçu indique Web Audio. Il ne teste pas le contrôleur du PC en mode UEFI.
3. Déplacez le pointeur lentement au centre puis sur les bords. Vérifiez que X et Y suivent le déplacement et que les clics gauche et droit changent les compteurs. **Wheel** cumule les déplacements de la molette, y compris les retours. **Key** indique le code de la dernière frappe. **Moves** compte les événements reçus par cette vue.
4. Adaptez **Mouse speed** si les déplacements relatifs sont trop lents ou trop rapides. Ce réglage reste local à la session. Un périphérique absolu fournit directement ses coordonnées. **Reset** rétablit 100 %, remet les compteurs à zéro et arrête les médias. **Échap** ferme l’application quand la vidéo n’est plus en plein écran.

Le premier nombre avant **/ 24 fps** estime les changements d’image observés par l’application sur environ une seconde. Il revient à zéro en pause. Un retard à l’affichage peut faire sauter des images. Cette estimation n’indique ni la fréquence de l’écran ni une mesure électrique du décalage entre le son et l’image.

La présence d’un nom de contrôleur confirme sa détection. La sortie analogique, les haut-parleurs internes et les événements de souris dépendent du matériel et du firmware. Les essais automatisés utilisent des machines virtuelles. Une carte physique individuelle reste à vérifier. Pour signaler une difficulté, notez le modèle du PC, la résolution affichée, le mode de démarrage, le nom de la sortie et les compteurs qui répondent. Voir les [limites de l’audio](audio.md) et les [réglages du pointeur](input.md).

Pour vérifier la mire avec QEMU et comparer douze éclairs au son produit par les cartes émulées, utilisez [`npm run benchmark:sync`](performance.md#comparer-la-cadence-du-son-et-de-limage) depuis un clone du dépôt.

## Intégrer la mire dans une application

Pour essayer les deux lecteurs dans un composant minimal, gardez `card.mp4` et `tone.wav` dans le dossier du modèle et remplacez `App.vue` par ce code.

```vue
<script setup>
const film = ref(null)
const signal = ref(null)

function gauche() {
  film.value.pause()
  signal.value.stop()
  signal.value.play()
}
</script>

<template>
  <main>
    <video ref="film" direct src="./card.mp4" controls loop />
    <audio ref="signal" direct src="./tone.wav" balance="-100" />
    <p>Image {{ film.currentFrame + 1 }} sur {{ film.frameCount }}</p>
    <button @click="film.value.toggle()">Lecture / pause</button>
    <button :disabled="!uefi.audio" @click="gauche">Test gauche</button>
    <p v-if="!uefi.audio">Sortie audio indisponible</p>
  </main>
</template>
```

`direct` conserve les fichiers d’origine. Pour d’autres profils vidéo, retirez cet attribut afin d’utiliser la [conversion automatique](media.md#conserver-le-fichier-original). Les contributeurs peuvent recréer les deux ressources avec `node tools/make-testcard.js` et FFmpeg doté de libx264.
