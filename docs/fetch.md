# Lire une API depuis le firmware

## Faire un premier aller-retour

Créez un client dans un premier terminal. Gardez le petit serveur de démonstration ouvert.

```sh
npx vuefi new client -t http-client
cd client
npx vuefi network --demo
```

Dans un autre terminal, placez-vous dans `client` et lancez `npx vuefi dev` ou `npx vuefi run --network nat`. Appuyez sur **Send**. Le serveur doit afficher `GET /status` et le client doit recevoir `Hello from the other side!`. Le bouton déclenche un véritable transfert.

Le serveur écoute uniquement sur `127.0.0.1:8181`. Il accepte les requêtes locales de l’aperçu et celles envoyées par QEMU à `10.0.2.2:8181`. Par défaut, il sert uniquement les exemples inclus. L’option [`--video`](streaming.md#lire-votre-propre-film) permet d’ajouter un film précis. Utilisez `--port 8123` si nécessaire et adaptez l’URL. Sur un PC physique, indiquez l’adresse d’un service accessible depuis votre réseau. La page [Réseau](network.md) explique DHCP, la configuration statique et les diagnostics. Un [profil Wi-Fi](wifi.md) peut aussi être utilisé sur un firmware compatible.

### Le composant minimal

```vue
<script setup>
const link = useNetwork()
const message = ref('Connexion…')

onMounted(async () => {
  try {
    await link.connect()
    const base = link.interface === 'preview' ? 'http://127.0.0.1:8181' : 'http://10.0.2.2:8181'
    const response = await fetch(base + '/status')
    if (!response.ok) throw new Error('HTTP ' + response.status)
    const data = await response.json()
    message.value = data.message
  } catch (e) {
    message.value = e.message
  }
})
</script>
<template><main><p>{{ message }}</p></main></template>
```

Une requête demande la connexion si elle est nécessaire. Si `needsAction` est vrai après un [échec Wi-Fi](wifi.md#reprendre-après-un-refus), rétablissez explicitement la connexion avant de recommencer. L’appel explicite à `connect()` permet de traiter une erreur de liaison avant le premier envoi. `network.enabled: false` dans `vuefi.config.json` interdit les connexions. Avec les services du firmware, le délai de la requête inclut la configuration du réseau.

Sur l’[Acer PH317-52](acer9560.md) avec le pilote `acer9560` et un profil intégré, vous pouvez appeler `fetch` dès `onMounted`. Les requêtes attendent la connexion Wi-Fi et l’adresse IP sans entamer leur délai HTTP. Le composant reste interactif. Les contrôles de routage et de DNS s’appliquent ensuite. Un changement de réseau avec **F4** annule aussi les requêtes en attente. Un `POST` interrompu ne repart jamais automatiquement.

Dans le programme EFI, une interface peut obtenir son adresse IPv6 avant son adresse IPv4 ou inversement. Chaque requête attend l’adresse nécessaire à son serveur ou à son résolveur DNS, dans le délai d’origine. Les autres requêtes peuvent démarrer entre-temps. En cas de message `Timed out waiting for IPv4` ou `Timed out waiting for IPv6`, vérifiez les deux adresses dans [Network](network.md). Pour un nom de domaine, contrôlez aussi le DNS. L’annulation reste disponible pendant cette attente.

## Options et réponse

```js
const sent = ref('')
const bytes = ref(0)
const controller = new AbortController()

async function save() {
  try {
    const reply = await fetch('http://10.0.2.2:8181/status', {
      method: 'GET',
      headers: { Accept: 'application/json' },
      maxBytes: 64000,
      timeout: 15000,
      signal: controller.signal,
      onProgress: e => { bytes.value = e.loaded }
    })
    if (!reply.ok) throw new Error('HTTP ' + reply.status)
    sent.value = await reply.text()
  } catch (error) {
    sent.value = error.name + ' · ' + error.message
  }
}
function stop() { controller.abort() }
```

Le contrôleur est à usage unique après annulation. Tous les transferts qui partagent ce signal s’arrêtent. Un nouveau clic sans annulation peut réutiliser le contrôleur. `onProgress` reçoit le nombre d’octets déjà lus dans `loaded`, le nombre attendu dans `total` et `lengthComputable`. Si le serveur ne donne aucune longueur, `total` vaut zéro.

- `method` est une chaîne littérale parmi GET (par défaut), HEAD, POST, PUT, PATCH et DELETE. Pour une écriture JSON vers votre propre API, passez `{ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: 7, name: title.value }) }`. Le serveur de démonstration refuse toute écriture.
- Les noms d’en-têtes sont littéraux. Les valeurs sont des chaînes ASCII, sans retour à la ligne. Le client gère lui-même Host, les informations de longueur et la connexion. Il ne maintient aucune session de cookies. Le corps est une chaîne UTF-8 d’au plus 64 Kio. GET et HEAD n’acceptent aucun corps.
- `timeout` accepte 1 à 300 000 ms et reprend par défaut le délai réseau de 30 secondes. `maxBytes` accepte 1 à 1 048 576 octets. La mémoire de la réponse reste bornée. Un dépassement passe dans `catch`.
- Les codes HTTP 400 et 500 produisent une réponse normale. Consultez `ok` (200 à 299), `status`, `statusText`, `url`, `redirected`, `bodyUsed`, `headers.get('Content-Type')` ou `headers.has('X-Result')`. Un champ absent donne une chaîne vide. Les erreurs de transport, délai (`TimeoutError`), annulation (`AbortError`) et décodage sont interceptables avec `catch (e)`, `e.name` et `e.message`.
- Lisez le corps une fois, avec `await response.text()`, `await response.json()` ou `await response.arrayBuffer()`. Pour le binaire, `bytes.byteLength` et `bytes[i]` lisent la taille et un octet non signé, y compris zéro. Une vue `new Uint8Array(bytes)` n’effectue aucune copie.
- Les redirections 301, 302, 303, 307 et 308 sont suivies jusqu’à cinq fois en firmware. `redirect: 'error'` les interdit. Le client refuse la rétrogradation HTTPS vers HTTP et les redirections vers une autre origine avec en-têtes personnalisés ou données privées à renvoyer. Les URL absolues utilisent un nom d’hôte ASCII et des chemins encodés sur au plus 2 048 caractères. Les identifiants dans l’URL sont refusés.

## JSON et listes

```vue
<script setup>
const videos = ref([])
const note = ref('')
async function refresh() {
  try {
    const response = await fetch('http://10.0.2.2:8181/videos')
    if (!response.ok) throw new Error('HTTP ' + response.status)
    const result = await response.json()
    videos.value = result.videos
  } catch (e) {
    note.value = e.message
  }
}
</script>
<template>
  <main>
    <button @click="refresh">Actualiser</button>
    <p>{{ note }}</p>
    <p v-for="video in videos" :key="video.url">{{ video.title }} · {{ video.url }}</p>
  </main>
</template>
```

Pour une liste vide, le compilateur déduit les champs texte utilisés dans le gabarit. Pour imposer des types, utilisez une ligne littérale de départ avec des chaînes, entiers et booléens. Toute la liste doit tenir en mémoire. La mise à jour est atomique si un champ est invalide. Les propriétés imbriquées, les accès par indice et `data.items.length` sont disponibles dans le gestionnaire. Un champ absent ou nul donne une chaîne vide pour l’affichage. Les nombres décimaux sont lisibles sous forme de texte. Les calculs et `Number()` demandent un entier signé sur 32 bits.

`const data = JSON.parse(text)` fonctionne dans un gestionnaire asynchrone. `JSON.stringify()` construit des textes à partir de valeurs scalaires, tableaux et objets littéraux et de fiches réactives scalaires. La lecture JSON limite un document à 131 072 unités UTF-16, 8 192 valeurs et clés, et 32 niveaux. Le caractère nul et les séquences Unicode invalides sont refusés. Les champs persistants des applications qui utilisent fetch disposent par défaut de 1 023 unités UTF-16. Les chaînes temporaires partagent 16 384 unités par passage. Préférez la projection de quelques champs à la conversion du document entier en texte.

Pour des réponses plus grandes que 1 Mio, utilisez [useDownload](downloads.md) pour télécharger un fichier, [le lecteur distant](streaming.md) pour parcourir un film ou [useRadio](radio.md) pour recevoir un flux MP3.

## Comment ça marche

Le compilateur transforme un gestionnaire `async` en une fonction C avec des points de reprise. Le traitement rend la main au clavier, au son et au rendu pendant le transfert. Un maximum de huit tâches et de huit canaux réseau peuvent coexister. Chaque tâche garde ses arguments scalaires et ses variables locales. Conservez les champs utiles avant la prochaine requête ou le prochain décodage JSON. Le compilateur refuse les références périmées.

Utilisez `await` dans une affectation, une déclaration, ou comme instruction séparée dans le corps d’un gestionnaire. Les fonctions asynchrones auxiliaires sans valeur de retour peuvent être attendues. `if`, `try`, `catch`, `finally`, `throw new Error(message)` et `return` sont pris en charge. Les promesses générales, `.then()`, `Promise.all` et les suspensions dans des boucles ne sont pas compilées. Pour plusieurs requêtes concurrentes, appelez plusieurs gestionnaires depuis un événement. En développement, un échec non intercepté déclenche le panneau d’erreur VueFI. En production, seule la tâche asynchrone concernée s’arrête. Son message reste accessible via `uefi.status`. Préférez `try/catch` pour afficher votre propre message ou proposer un nouvel essai.

Le client natif lit HTTP/1.0 et HTTP/1.1, y compris `Content-Length`, les morceaux HTTP et la fin de connexion. Il demande `Accept-Encoding: identity`, accepte jusqu’à 16 Kio d’en-têtes de réponse et n’exécute aucun contenu reçu. Les réponses compressées ne sont pas décompressées côté UEFI. Pour vos données distantes, utilisez [HTTPS avec vérification des certificats](https.md). **Réservez HTTP aux données publiques ou aux essais sur réseau maîtrisé.** N’inscrivez jamais de secret dans un composant, l’exécutable ou les journaux.

La prévisualisation délègue le transport au navigateur. Les règles CORS et les restrictions de celui-ci sur les en-têtes et les redirections s’appliquent. Configurez par exemple `Access-Control-Expose-Headers: Content-Range` pour lire cet en-tête depuis une autre origine. Les redirections avec en-têtes personnalisés ou envoi de données sont refusées dans l’aperçu. Le serveur de développement ne contourne pas CORS. Testez le binaire final avec QEMU.

Dans `vuefi dev`, le navigateur peut décompresser la réponse tout en exposant la taille compressée dans `Content-Length`. Quand le contenu est compressé ou que CORS masque `Content-Encoding`, VueFI lit le flux jusqu’à sa fin. Le champ `loaded` et la limite `maxBytes` portent sur les octets décompressés. La progression indique alors `lengthComputable === false` et `total === 0`. L’en-tête `Content-Length` reste consultable si le navigateur l’expose.

Les tests de `npm run test:fetch` couvrent un serveur local, la prévisualisation et la lecture effective des réponses par le binaire sous OVMF. Le protocole est documenté par [HTTP Semantics](https://www.rfc-editor.org/rfc/rfc9110.html), [HTTP/1.1](https://www.rfc-editor.org/rfc/rfc9112.html) et [JSON](https://www.rfc-editor.org/rfc/rfc8259.html).
