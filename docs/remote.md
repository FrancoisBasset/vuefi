# Ressources distantes dans l’UEFI

Le modèle [Photo journal](../examples/remote-gallery/App.vue) lit une liste JSON, affiche trois vignettes dans une boucle puis agrandit la photo sélectionnée. Tout le transfert a lieu à l’exécution. Le compilateur ne contacte aucun de ces serveurs.

1. Lancez `npx vuefi network --demo` sur l’ordinateur de développement.
2. Dans un deuxième terminal, exécutez `npx vuefi new photos -t remote-gallery` puis `cd photos`.
3. Démarrez `npx vuefi run --network nat` pour utiliser le binaire UEFI dans QEMU, ou `npx vuefi dev` pour l’aperçu.
4. Appuyez sur **Open collection**. La console du serveur indique les fichiers demandés. Sélectionnez **Lunar** pour changer de paysage.

Dans QEMU en mode NAT, la démonstration utilise `http://10.0.2.2:8181/photos`. Sur le poste hôte, l’aperçu utilise `http://127.0.0.1:8181/photos`. Sur un PC physique, remplacez ces adresses par une URL accessible depuis son réseau. Le serveur de démonstration accepte uniquement les accès locaux.

## Afficher une photo

```vue
<script setup>
const url = ref('http://10.0.2.2:8181/lagoon.png')
const photo = ref(null)
const status = ref('Chargement')
</script>

<template>
  <main>
    <img ref="photo" :src="url" width="360" height="200"
         @load="status='Prêt'" @error="status=$event.error" />
    <p>{{ status }} · {{ photo.naturalWidth }} × {{ photo.naturalHeight }}</p>
    <button @click="url='http://10.0.2.2:8181/lunar.png'">Changer</button>
  </main>
</template>
```

- Vous pouvez aussi écrire `<img src="https://images.example.org/portrait.jpg" fallback="./attente.png" />`. L’image locale reste visible pendant le transfert et en cas d’erreur. Le fichier de secours doit exister à la compilation. Sans ce fichier, la surface reste transparente pendant le chargement.
- La référence expose `complete`, `naturalWidth`, `naturalHeight` et `error`. Pour les GIF, elle expose aussi `animated`, `currentFrame`, `playing`, `paused` et `ended`. Les événements `load` et `error` sont émis une fois par changement de source.
- Un fond CSS s’écrit `background-image: url("https://images.example.org/cover.png")`. Conservez une couleur de fond lisible en l’absence de réseau. Deux URL de fond distinctes sont possibles par projet.
- Déclarez au plus quatre éléments `img` distants simultanément, y compris les lignes d’une boucle. Donnez une clé stable à chaque ligne. Les URL identiques chargées ensemble partagent le transfert. Une image supprimée libère ses ressources et le dernier utilisateur annule sa requête.
- Les décodeurs natifs reconnaissent PNG, JPEG, BMP non compressé et GIF par leur contenu. Chaque fichier distant peut peser jusqu’à 4 Mio, avec au plus 2 097 152 pixels et 4 096 pixels par côté. Le rendu commence après réception de l’image. Pour un [SVG](svg.md), un WebP, un curseur, `srcset` ou une [police](styles.md#polices-locales), importez la ressource dans le projet.

## SVG et polices hors ligne

Pour une illustration SVG statique ou une police, préparez une copie locale depuis une source de confiance dont vous pouvez redistribuer les ressources. À la racine du projet, remplacez ces URL d’exemple par les vôtres.

```sh
npx vuefi asset https://static.example.org/mark.svg
npx vuefi asset https://static.example.org/Board.woff
```

Conservez les mêmes URL dans le composant.

```html
<template>
  <main>
    <img src="https://static.example.org/mark.svg" alt="Logo" width="72" height="72" />
    <p>Prêt au décollage</p>
  </main>
</template>

<style>
@font-face {
  font-family: Board;
  src: url("https://static.example.org/Board.woff");
}
p { font-family: Board, sans-serif; }
</style>
```

- `vuefi asset` accepte une seule adresse HTTPS publique sans identifiants, paramètres ni fragment. Indiquez l’URL finale, sans redirection. Le délai est de 20 secondes. Limites de 1 Mio pour un [SVG autonome](svg.md) et de 16 Mio pour une [police statique](styles.md#polices-locales) TTF, OTF ou WOFF.
- Si l’éditeur publie une empreinte, ajoutez `--sha256` suivi des 64 chiffres hexadécimaux. Sans cette option, vérifiez l’origine et le contenu avant de les inclure dans votre projet. La première empreinte calculée localement permet de détecter les modifications ultérieures du fichier.
- Conservez le dossier `vuefi-assets/` dans Git, avec les licences nécessaires. Les noms contiennent l’empreinte de l’URL et celle des octets. Chaque compilation contrôle les octets. Une nouvelle invocation vérifie la copie existante. Pour changer de version, préférez une nouvelle URL ou retirez volontairement l’ancienne copie avant de relancer la commande.
- Ces URL sont **littérales** et propres à `<img src>` pour le SVG ou à `@font-face` pour la police. VueFI prépare les tracés et les glyphes sur le poste de développement. `build`, `check`, `dev` et le démarrage de l’application ne contactent pas ces URL. Une image liée par `:src` reste soumise aux formats du lecteur réseau.

Le [test de la CLI](../test/fetch.qemu.js) utilise un serveur HTTPS local et compare les couleurs et les surfaces dessinées par une application EFI hors ligne et par l’aperçu. Exécutez `npm run test:fetch -- --pins-only` dans le dépôt.

## Plages HTTP, cache et erreurs

Pour les images matricielles et les médias distants, une URL HTTP(S) absolue ou une chaîne réactive utilise le lecteur réseau. Une URL ne peut pas ouvrir un fichier EFI local. Une chaîne vide désactive le chargement. Les chemins relatifs littéraux, y compris les choix conditionnels entre chemins locaux, restent compilés. Pour un chemin choisi sur un disque, utilisez [`:file`](images.md).

Le cache réseau en mémoire est partagé et limité à 32 Mio. Le lecteur procède par pages de 256 Kio. Un saut ou un accès à froid commence par une page. Un serveur peut renvoyer le fichier complet avec le statut 200 si sa taille ne dépasse pas 1 Mio. Au-delà, il doit accepter [Range](https://www.rfc-editor.org/rfc/rfc9110.html#name-range) et renvoyer 206 avec une plage et une taille totale cohérentes. VueFI contrôle la position et la taille, puis compare les identifiants de version fournis par le serveur. Il envoie `If-Range` avec un ETag fort ou, à défaut, la date de modification. Si le serveur ne fournit aucun identifiant, utilisez des URL immuables pour éviter de mélanger deux versions de même taille.

Dans `vuefi dev`, certains serveurs autorisent la lecture d’une image mais le navigateur masque l’en-tête `Content-Range` de la réponse 206. Si cela arrive dès la première page d’une image ou d’un fond CSS, VueFI abandonne cette réponse et réessaie une fois sans `Range`. Le serveur doit alors renvoyer le fichier complet avec le statut 200, dans la limite de 1 Mio après décompression. Les images plus grandes nécessitent des plages accessibles. Cette seconde tentative ne s’applique ni aux pages suivantes, ni à l’audio, à la vidéo ou aux appels `fetch` du composant.

Pour une source de plus de 16 Mio, VueFI adapte la lecture à la situation.

- Pour une lecture consécutive ordinaire, il peut regrouper 512 Kio puis 1 Mio si la réponse précédente a pris moins de 600 ms et moins d’un tiers du délai autorisé. Une réponse lente rétablit une page par requête.
- En **lecture continue HTTPS**, le lecteur peut demander jusqu’à 4 Mio à la fois pour amortir le coût de la négociation TLS. Il vérifie les en-têtes puis remet chaque page complète au décodeur dès sa réception. Il attend la fin de la réponse avant de libérer la dernière page. Les données en attente dans la requête restent limitées à 272 Kio pour ce mode.
- Si le serveur refuse une grande plage avec le statut 416, VueFI réessaie avec une seule page et conserve ce réglage pour cette source. Un changement de version ou une plage tronquée déclenche une erreur. La lecture peut donc s’arrêter après avoir déjà affiché le début de la plage.
- Une pause interrompt l’anticipation après la plage en cours. Un saut annule la lecture du bloc précédent si le lecteur est seul à utiliser la source.

Pour une source extérieure, utilisez [HTTPS avec vérification des certificats](https.md). L’aperçu respecte les règles CORS du navigateur. Rendez `Content-Range` et `ETag` accessibles via `Access-Control-Expose-Headers`, et autorisez les éventuelles requêtes préliminaires pour `Range` et `If-Range`. Ne placez aucun secret dans une URL. Limitez les catalogues JSON à des services de confiance, car leurs URL provoquent des connexions vers les hôtes désignés. Les transferts n’emportent ni cookies ni identifiants Wi-Fi.
