# Télécharger un fichier dans l’environnement UEFI

Le modèle [Downloads](../examples/downloads/App.vue) commence par vérifier la taille du fichier. Vous pouvez ensuite le lire intégralement en mémoire par blocs ou enregistrer une nouvelle copie sur un volume de test.

## Essayer sans rien écrire

Dans un premier terminal, lancez `npx vuefi network --demo`. Dans un deuxième terminal, exécutez les commandes suivantes.

```sh
npx vuefi new receive -t downloads
cd receive
npx vuefi dev
```

Cliquez sur **Inspect** pour demander les en-têtes puis **Verify only** pour lire le corps et vérifier sa longueur. L’aperçu ne donne pas accès aux disques de votre PC. Vous pouvez refaire le même essai sous OVMF avec `npx vuefi run --network nat`. Le lecteur virtuel de cette commande est en lecture seule.

## Enregistrer sur une clé

Démarrez votre application en UEFI avec une connexion réseau disponible et un serveur accessible. Saisissez une URL HTTP ou HTTPS de confiance. La démonstration locale sur `10.0.2.2` est réservée à QEMU NAT. Pour écrire, utilisez une **clé de test FAT identifiée et inscriptible**. Ne sélectionnez pas la partition de démarrage de votre système habituel.

1. Demandez les informations avec **Inspect**. Le serveur doit répondre à HEAD et GET avec un statut 200 et le même `Content-Length`.
2. **F5** détecte les volumes, **F6** parcourt la liste. Vérifiez le nom du volume et l’espace libre.
3. **F7** demande confirmation. Vérifiez une deuxième fois le volume. Un autre **F7** démarre la copie. **Cancel** demande l’arrêt.
4. Attendez l’état **saved** avant de quitter. Le modèle a écrit un fichier `VFD00001.BIN` ou le premier numéro libre jusqu’à 999. Renommez-le selon le format attendu sur l’ordinateur de développement. Vérifiez son origine et son intégrité avant de l’utiliser.

## API

```vue
<script setup>
const file = useDownload()
const source = ref('http://10.0.2.2:8181/cove.mp4')
</script>

<template>
  <main>
    <button @click="file.prepare(source)">Inspecter</button>
    <button :disabled="!file.ready" @click="file.verify()">Lire sans enregistrer</button>
    <button :disabled="!file.active" @click="file.cancel()">Annuler</button>
    <progress :value="file.progress" max="100" />
    <p>{{ file.status }} · {{ file.receivedKiB }} / {{ file.totalKiB }} Kio</p>
    <p v-if="file.error">{{ file.error }}</p>
  </main>
</template>
```

- `useDownload()` partage un transfert entre les composants. `prepare(url)` lance HEAD, avec au plus cinq redirections. `ready` devient vrai si le serveur annonce entre 1 et 4 294 967 295 octets. L’URL finale figure dans `url`, le type déclaré dans `type`. Les tailles en Kio sont arrondies au supérieur.
- `verify()` demande le corps et le lit sans l’écrire. `save(volumeIndex)` effectue la même requête et enregistre un nouveau fichier. **Cet appel écrit immédiatement**. Comme dans le modèle, demandez la confirmation de l’utilisateur avant de l’appeler. L’indice correspond à [uefi.volumes](uefi.md#parcourir-le-volume). Dans l’aperçu, seul `verify()` est disponible.
- `save(volumeIndex, 'mp4')` fixe une extension littérale. Les extensions acceptées sont `bin`, `txt`, `mp4`, `m4v`, `mov`, `vfm`, `avi`, `gif`, `bmp`, `jpg`, `png`, `mp3`, `wav`, `ogg`, `m4a` et `aac`. Le nom ne vient jamais du serveur. Aucun fichier ne s’exécute automatiquement.
- `active` indique une opération en cours. `status` vaut `idle`, `checking`, `ready`, `saving`, `verifying`, `verified`, `saved`, `cancelled` ou `error`. Consultez aussi `progress` de 0 à 100, `name` et `error`.
- Pendant GET, la taille et la valeur de l’ETag annoncé lors de HEAD sont vérifiées avant l’écriture. Une redirection supplémentaire fait échouer la copie. Ces contrôles ne prouvent pas l’authenticité du contenu. Utilisez [HTTPS](https.md).

## Ce qui se passe sur le volume

Le [moteur natif](../runtime/net/download.h) limite la file HTTP à 128 Kio et écrit au plus 64 Kio par passage de la boucle d’événements. Il exige 64 Kio de marge sur la destination. Il vérifie la disponibilité du nom temporaire et du nom final, puis [renomme le fichier](https://github.com/tianocore/edk2/blob/master/FatPkg/EnhancedFatDxe/Info.c) après vérification de sa taille. Il n’écrase pas une copie existante. En cas d’annulation ou d’échec il demande la [suppression du fichier temporaire ouvert](https://github.com/tianocore/edk2/blob/master/MdePkg/Include/Protocol/SimpleFileSystem.h). Un retrait du volume ou une coupure de courant peut laisser un fichier `.TMP`. La reprise d’un téléchargement interrompu n’est pas disponible.

Dans le dépôt, `npm run test:fetch -- --downloads-only` démarre [une copie inscriptible de l’ISO dans QEMU](../test/downloads.qemu.js). Le test annule une copie partielle puis contrôle le contenu des deux fichiers suivants. Aucune partition physique n’est attachée.
