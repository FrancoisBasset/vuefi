# Écouter une radio MP3 en direct

Le modèle [Wideband](../examples/radio/App.vue) lit un flux HTTP ou HTTPS de durée inconnue. Pour l’essayer, utilisez deux terminaux.

```sh
npx vuefi network --demo
```

```sh
npx vuefi new receiver -t radio
cd receiver
npx vuefi run --network nat --audio hda
```

Appuyez sur **Listen**. Le serveur diffuse le son de pluie synthétique du [générateur d’ambiances](../tools/make-ambience.js). Le récepteur attend deux secondes de son avant de démarrer. Surveillez la durée en mémoire, changez le volume puis cliquez sur **Stop**. Remplacez l’adresse par celle d’un flux MP3 que vous êtes autorisé à écouter pour utiliser votre propre station.

![Wideband reçoit Rainfall dans une application EFI sous OVMF](images/radio.png)

En développement, lancez `npx vuefi dev`. Le modèle utilise `127.0.0.1` dans l’aperçu et `10.0.2.2` dans QEMU. Le serveur de démonstration écoute uniquement sur l’ordinateur de développement. Sur un PC physique, fournissez une adresse accessible depuis ce PC. Consultez [le guide réseau](network.md) et [le diagnostic audio](audio.md) en cas de difficulté.

## Ajouter une station à une application

```vue
<script setup>
const radio = useRadio()
const url = ref('http://10.0.2.2:8181/radio')
</script>

<template>
  <main>
    <input v-model="url" aria-label="URL du flux MP3" />
    <button @click="radio.play(url)">Écouter</button>
    <button @click="radio.stop()">Arrêter</button>
    <p>{{ radio.status }} · {{ radio.bufferedMs }} ms</p>
    <p v-if="radio.error">{{ radio.error }}</p>
  </main>
</template>
```

Tous les appels à `useRadio()` désignent la même station dans une application. Les lecteurs classiques peuvent continuer à jouer. La station suit le volume et la sourdine du [mixeur général](audio.md#vérifier-les-sorties).

| Membre | Utilisation |
| --- | --- |
| `play(url)`, `stop()` | Remplacer le flux ou libérer la connexion et les données de lecture. |
| `setVolume(n)`, `volume` | Gain de la station de 0 à 100. Le niveau par défaut est 65. Wideband démarre à 35. |
| `status`, `playing`, `buffering`, `error` | État `idle`, `buffering`, `playing`, `ended` ou `error`, deux indicateurs et le message d’erreur. |
| `bufferedMs`, `seconds`, `receivedKiB` | Temps d’écoute disponible en mémoire, secondes lues et volume de la réponse en Kio. |
| `frequency`, `bitrate`, `peak` | Fréquence source en Hz, débit de la dernière trame en kbit/s et pic du signal en pourcentage après gain de la station. |
| `name`, `title` | Nom de station et titre éventuels transmis en UTF-8 par le serveur. |

## Limites

- Accepte un flux MPEG Layer III mono ou stéréo à fréquence constante de 8 à 48 kHz. Une étiquette ID3 initiale peut mesurer jusqu’à 256 Kio. Le serveur doit répondre en HTTP 200. Si le serveur insère des métadonnées ICY, le lecteur sépare les octets selon `icy-metaint`. Il ne demande pas ces informations au serveur. Un en-tête de statut historique `ICY 200`, une page web, un fichier de liste de lecture, un manifeste HLS ou DASH et un flux AAC ne sont pas pris en charge.
- La lecture directe ne dispose ni de pause ni de retour arrière. Une pénurie d’échantillons replace la radio en attente. En cas de coupure de la connexion ou de délai d’inactivité dépassé, relancez la lecture avec `play`. Pour parcourir une piste enregistrée, préférez le [lecteur indexé](streaming.md).
- Le [lecteur](../runtime/net/radio.h) consomme un des huit canaux HTTP. Il lit par morceaux, limite la file comprimée à 64 Kio et conserve trois secondes de PCM stéréo à 48 kHz. Les sockets et l’aperçu cessent de lire quand la file est pleine. Le corps total peut dépasser la limite de 1 Mio imposée à `fetch()`.
- L’aperçu exige les autorisations CORS du serveur. Un flux HTTPS suit les [règles de vérification des certificats](https.md). Les paquets arrivent directement au firmware sur la cible.

Le [test du lecteur](../test/radio.test.js) vérifie une réponse dépassant 1 Mio, le rééchantillonnage, les métadonnées entrelacées, une interruption et l’arrêt. `npm run test:fetch -- --radio-only` valide [la sortie stéréo dans QEMU](../test/radio.qemu.js) avec une seule requête ouverte.
