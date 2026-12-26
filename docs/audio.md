# Écouter du son

Créez un projet `npx vuefi new radio -t audio`. Après `cd radio`, exécutez `npx vuefi dev` et cliquez sur un paysage sonore. Dans [Field radio](../examples/audio/App.vue), **Espace** lit ou suspend la piste, **N** change de piste, **M** coupe le son et **L** bascule la répétition. Quand la répétition est désactivée, l’événement de fin lance la piste suivante.

## Un lecteur de fichiers WAV

Cette application lit directement depuis le disque, sans étape de conversion et sans FFmpeg. Pour l’essayer dans l’aperçu, copiez un WAV dans le projet et [ajoutez-le en pièce jointe](images.md#fournir-les-fichiers-de-départ). Choisissez ensuite le répertoire EFI dans le sélecteur. Dans le firmware, le sélecteur accède aussi aux autres volumes montés.

```vue
<script setup>
const file = ref('')
const sound = ref(null)
</script>
<template>
  <main>
    <h1>Écoute</h1>
    <input type="file" accept=".wav" v-model="file" />
    <audio ref="sound" :file="file" autoplay controls />
    <p v-if="sound.error">{{ sound.error }}</p>
    <p v-else>{{ sound.currentTime }} / {{ sound.duration }} s</p>
    <progress :value="sound.peakLeft" max="100" />
    <button @click="sound.value.stop()">Arrêter</button>
    <p v-if="!uefi.audio">Aucune sortie compatible</p>
  </main>
</template>
<style>
main { padding: 20px; gap: 12px; }
audio { width: 460px; }
</style>
```

- `:file` accepte les chemins absolus vers un WAV RIFF PCM ou un VFM contenant du son. Pour le [PCM](https://learn.microsoft.com/en-us/windows/win32/api/mmreg/ns-mmreg-waveformatex), choisissez un ou deux canaux, 8 bits non signés ou 16 bits signés, entre 8 et 96 kHz et une durée maximale de 240 secondes. Le lecteur accepte aussi l’en-tête extensible avec ce sous-format. Il ignore les blocs de métadonnées inconnus dans la limite de 256 blocs examinés.
- Le lecteur lit par blocs, rééchantillonne à 48 kHz par interpolation linéaire et duplique un canal mono sur les deux sorties. Pour de la musique ou un taux non entier, privilégiez la conversion au build pour bénéficier du rééchantillonneur de FFmpeg.
- `peakLeft` et `peakRight` renvoient le pic de chaque canal sur 10 ms autour de la position de lecture, en pourcentage après application du volume. Ce sont les données décodées du lecteur. Une absence de sortie matérielle reste signalée par `uefi.audio` et `@error`.
- `play()`, `stop()`, `pause()`, `seekMs()`, `setVolume()`, la vitesse, les raccourcis et les événements sont identiques à ceux du [lecteur vidéo](media.md#programmer-les-commandes). Le volume est un entier entre 0 et 100.

## Un son embarqué

Utilisez `<audio ref="effect" src="./switch.wav" />` avec `const effect = ref(null)`. Un gestionnaire appelant `effect.value.stop()` puis `effect.value.play()` relance l’effet depuis le début. Un élément sans `controls` peut rester invisible. Plusieurs éléments peuvent jouer simultanément. Le mixeur additionne les valeurs des pistes puis limite les valeurs extrêmes. Laissez de la marge sur le volume pour éviter la saturation.

Pour WAV, MP3, AAC, M4A, Ogg, Opus ou FLAC fournis via `src`, VueFI lance FFmpeg à la compilation. `:src` accepte des alternatives littérales. Les sons courts restent dans le fichier EFI avec le réglage automatique. Voir les [formats et limites](media.md#compatibilité-et-limites) et la [médiathèque](../examples/library/App.vue).

## Écouter en UEFI

Le choix de la carte se fait au lancement de QEMU.

| Commande | Effet attendu |
| --- | --- |
| `npx vuefi run` | Détection automatique des besoins de l’application. Une carte AC97 est ajoutée si elle utilise le son. |
| `npx vuefi run --audio ac97` | Contrôleur AC97 et sortie stéréo à 48 kHz. |
| `npx vuefi run --audio hda` | Contrôleur Intel HD Audio et codec de sortie. |
| `npx vuefi run --audio none` | Test de l’application en l’absence de matériel compatible. |

Pour VirtualBox, activez la sortie et choisissez **Intel HD Audio** ou **ICH AC97**. Vérifiez le nom du périphérique dans `uefi.audioDevice`. Les valeurs sont `Intel HD Audio`, `AC97`, `Web Audio` en prévisualisation ou `Unavailable`. Le volume du lecteur est appliqué au mixage. Si l’image avance sans le son, vérifiez l’icône muette, le volume, la sortie de l’émulateur et, dans l’aperçu, cliquez une première fois sur la page.

Sur PC, le chemin Intel HD Audio est expérimental. Un codec avec une sortie analogique stéréo reliée directement à un convertisseur PCM est requis. La détection d’un contrôleur ne garantit pas la présence d’une sortie audible. Le pilote ne lit aucune entrée micro. Voir [les configurations vérifiées et leurs limites](media.md).
