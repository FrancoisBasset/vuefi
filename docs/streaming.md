# Lire de la vidéo et du son sur le réseau

[Screening room](../examples/streaming/App.vue) télécharge un catalogue JSON, affiche les miniatures et démarre le film choisi. L’application fonctionne en natif sur un firmware disposant des [pilotes réseau](network.md) nécessaires.

1. Lancez `npx vuefi network --demo` dans un terminal du poste de développement.
2. Dans un autre terminal, lancez `npx vuefi new theatre -t streaming` puis `cd theatre`.
3. Exécutez `npx vuefi run --network nat --audio hda`. Vous pouvez aussi utiliser `npx vuefi dev`.
4. Appuyez sur **Get films** puis **Cove**. Déplacez le curseur temporel. **Catalog** arrête le lecteur et libère son cache. Ouvrez ensuite **Signal** pour tester les impulsions stéréo.

Sur un PC physique, vous pouvez créer le même projet avec `vuefi new salle -t streaming --network wifi` ou `--network usb`. Préparez [la connexion correspondante](network.md#choisir-la-connexion-à-la-création-du-projet) puis indiquez une URL accessible par le PC.

### Lire votre propre film

Si vous avez déjà une URL directe, saisissez-la à la place du catalogue et choisissez **Play URL**. Le serveur doit renvoyer le film, avec le profil de lecture et les plages HTTP décrits plus bas. Utilisez des URL publiques sans identifiants. Une page de partage ou de lecteur web ne convient pas.

Pour un fichier déjà présent sur votre PC de développement, fermez le serveur précédent. [Contrôlez son format](large-video.md) avant de le proposer à la machine virtuelle.

```sh
npx vuefi media "./Mon film.mp4" --inspect
npx vuefi network --demo --video "./Mon film.mp4"
```

Dans le modèle `streaming` sous QEMU, gardez l’adresse de départ, cliquez sur **Get films** puis **Your film**. Cette entrée utilise une vignette d’exemple. Vous pouvez aussi saisir `http://10.0.2.2:8181/featured.mp4` et cliquer sur **Play URL**. Adaptez l’extension pour un MOV ou un M4V. Dans l’aperçu, utilisez `127.0.0.1` à la place de `10.0.2.2`.

Le serveur lit directement le fichier choisi, par plages, sans l’ajouter à l’ISO. La CLI vérifie le nom, la taille et la signature du conteneur. Elle ne convertit pas les pistes. Si le fichier est déplacé ou modifié, redémarrez le serveur. Seul le fichier indiqué s’ajoute aux exemples. Le chemin local reste sur le poste de développement. Les autres processus de cette machine et les VM ayant accès à sa boucle locale peuvent lire le fichier jusqu’à l’arrêt du serveur par **Ctrl+C**. Utilisez un film que vous pouvez partager dans cet environnement.

### Fournir son propre catalogue

Le serveur local est joignable depuis l’aperçu à `http://127.0.0.1:8181/videos` et dans QEMU NAT à `http://10.0.2.2:8181/videos`. Sur PC, saisissez l’URL d’un serveur accessible depuis cette machine. Le modèle accepte une à quatre fiches avec trois propriétés texte.

```json
{
  "videos": [
    {
      "title": "Cove",
      "url": "https://media.example.org/cove.mp4",
      "thumbnail": "https://media.example.org/cover.png"
    }
  ]
}
```

## Lire directement un fichier

```vue
<script setup>
const film = ref(null)
const source = ref('http://10.0.2.2:8181/cove.mp4')
const message = ref('En attente')
</script>

<template>
  <main>
    <video ref="film" :src="source" formats="mp4" width="544" height="306"
           controls preload="none"
           @buffering="message='Chargement'"
           @canplay="message='Prêt'"
           @error="message=$event.error" />
    <p>{{ message }} · {{ film.currentTime }} / {{ film.duration }} s</p>
    <p>{{ film.bufferedBytes / 1024 }} Kio en mémoire</p>
    <button @click="film.value.play()">Lire</button>
    <button @click="film.value.seekMs(9000)">Aller à 9 s</button>
  </main>
</template>
```

Une URL littérale avec extension suffit aussi, par exemple `<audio src="http://10.0.2.2:8181/coast.ogg" controls />`. Une URL calculée utilise `:src`. Avec `formats="mp4"`, un service comme `https://media.example.org/watch?id=8` n’a pas besoin d’une extension. Si plusieurs formats sont déclarés, l’extension du chemin avant les paramètres sélectionne le lecteur. Une source vide arrête le transfert. Le lecteur ne passe jamais une URL au pilote de disque.

| Attribut | Comportement |
| --- | --- |
| `preload="auto"` | Prépare les index et la première image, puis anticipe la page suivante pendant la lecture. Valeur par défaut. |
| `preload="metadata"` | Ouvre les index et valide les pistes. Cette étape peut lire des paquets audio. Le rendu commence à la lecture ou au premier saut. |
| `preload="none"` | Attend une commande de chargement, de lecture ou un saut. `autoplay` demande la lecture immédiatement. |
| `controls` | Ajoute les commandes natives du [lecteur](media.md). Le clavier reste disponible pendant les transferts. |
| `poster` | Image locale affichée avant la lecture. |
| `formats` | Sélectionne à la compilation les décodeurs nécessaires aux URL dynamiques. Un seul format permet une URL sans extension. |

Les propriétés `buffering`, `ready`, `bytesLoaded`, `totalBytes`, `bufferedBytes`, `loadedMiB` et `progress` complètent la référence du lecteur. Les compteurs en octets renvoient `-1` au-delà de 2 147 483 647. Utilisez `sizeMiB` pour la taille et `loadedMiB` pour le volume transféré. `bytesLoaded` inclut les nouvelles lectures d’une page évincée. `bufferedBytes` mesure les données en cache. `progress` mesure en pourcentage la partie reçue de façon continue depuis le début. Un saut au dernier chapitre n’implique donc pas 100 %.

- `@progress` signale de nouveaux octets. Lisez `$event.bytesLoaded`.
- `@loadedmetadata` indique que la chronologie est connue. `@load` indique que le lecteur est prêt une première fois.
- `@buffering` signale une attente. Le temps de lecture et les échantillons de ce lecteur sont suspendus. `@canplay` signale la disponibilité des données.
- `@seeking` puis `@seeked` délimitent un changement de position. `@error` signale une erreur de transfert, de décodage ou une sortie audio indisponible. `load()` réouvre la source. Une panne de son laisse la vidéo et le clavier utilisables.

## Choisir un encodage et un serveur

Pour les gros fichiers, utilisez un MP4, MOV ou M4V **non fragmenté** avec une piste [H.264 Baseline ou Motion JPEG](mp4.md) et éventuellement AAC-LC. M4A accepte une piste AAC-LC. Les limites de [durée et de dimensions](large-video.md) du lecteur natif s’appliquent. Voici une conversion possible sur le poste de développement si vous avez FFmpeg avec libx264.

```sh
ffmpeg -i source.mkv -map 0:v:0 -map '0:a:0?' -vf 'scale=1280:720:force_original_aspect_ratio=decrease:force_divisible_by=2,fps=24' -c:v libx264 -profile:v baseline -pix_fmt yuv420p -g 48 -bf 0 -c:a aac -ac 2 -ar 48000 -movflags +faststart film.mp4
```

Les index MP4 sont lus par plages à l’ouverture. Ils doivent tenir dans le cache partagé et l’analyse est limitée à 128 tentatives. Une coupure détectée par le pilote peut relancer une même plage jusqu’à deux fois si la reconnexion automatique est active. Un serveur qui change de version provoque une erreur. Consultez les règles de [cache, plages HTTP et CORS](remote.md) et de [validation TLS](https.md). Pour une vidéo sur clé USB, utilisez le [lecteur de fichiers](large-video.md).

Le WAV PCM, le VFM et le MP4 utilisent des lectures à la demande. MP3, AAC brut, Ogg Vorbis et AVI demandent un parcours complet pour l’indexation et sont limités à 16 Mio par URL. Dans l’aperçu, deux Ogg distants peuvent être ouverts simultanément. Les manifestes VFS sont réservés aux volumes locaux. Les URL ne déclenchent aucune conversion FFmpeg. Les listes HLS, DASH, les contenus chiffrés et les flux de durée inconnue ne sont pas acceptés par ce lecteur de fichiers. Pour un flux MP3 en direct, utilisez [useRadio](radio.md).

## Reproduire les mesures

Dans le dépôt, `npm run test:fetch -- --stream-only --capture` lance les tests locaux avec QEMU et OVMF, dont le catalogue et un MP4 de test de plus de 4 Gio. Une zone vide place des paquets réels de part et d’autre de la limite. Le test retarde une réponse et vérifie que le clavier réagit, que le saut revient à la bonne image et que des échantillons sortent sur le contrôleur audio émulé.

Ajoutez `--volume` pour fabriquer dans le dossier temporaire un MOV de plus de 1 Gio entièrement rempli de paquets JPEG. Prévoyez 1,6 Gio libres. Le test vérifie la lecture et le saut à la dernière image. Les mesures dépendent notamment du processeur, du contrôleur réseau et du débit du serveur. Ces essais utilisent la boucle locale et des pilotes émulés.

Pour reproduire le test H.264 de plus de 5 Gio, exécutez `npm run test:fetch -- --reel-only --capture` avec FFmpeg et libx264. Le [générateur](../test/reel.js) encode une seconde en 1280 × 720 à 24 images/s, construit un index `co64` et répète les paquets en mémoire à la demande du serveur. Tous les octets sont lisibles sans réserver 5 Gio sur disque. Le test vérifie les pixels de la première et de la dernière image et le retour au début. Il affiche la taille, la durée logique, le nombre d’images, le temps de déplacement en millisecondes, les octets transférés et le nombre de requêtes. Il ne chronomètre pas la lecture intégrale.

Sur une exécution locale dans QEMU avec 256 Mio de RAM, le fichier représentait 5 384 793 832 octets et 112 128 images. Cinq requêtes ont transféré 2 191 080 octets pour atteindre la fin et revenir. Le regroupement des plages dépend des délais du serveur et de la machine.

### Vérifier une lecture continue

Le [test de lecture continue](../test/endurance.qemu.js) sert une séquence de test en HTTPS depuis la boucle locale. Il n’effectue aucun déplacement dans le film. Il vérifie la couverture de toutes les pages demandées, la progression continue, la limite de cache à l’arrivée et les pixels de la dernière image dans l’EFI. L’application tourne dans QEMU avec 256 Mio de mémoire. Le film est une répétition de la seconde de test sans piste audio. Le serveur génère à la demande les octets demandés. Il ne faut donc pas 5 Gio de disque pour le grand essai.

| Commande dans le dépôt | Essai |
| --- | --- |
| `npm run test:fetch -- --endurance-only --sample --capture` | 40 secondes de vidéo en 720p. Prévoyez plusieurs minutes avec l’émulation logicielle. |
| `npm run test:fetch -- --endurance-only --capture` | Plus de 5 Gio de vidéo, entièrement lus en HTTPS. Réservez plusieurs heures avec QEMU en mode TCG. |

Les mesures incluent la génération du binaire et le démarrage de la VM. `fromFirstRequest` indique les secondes depuis la première requête. Le test vérifie la continuité des données et la fin de la vidéo. Il ne garantit ni l’affichage de chaque image intermédiaire ni le respect de la cadence nominale. L’option `--capture` enregistre des vues dans `dist/captures`.
