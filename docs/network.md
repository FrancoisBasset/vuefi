# Connecter son application

Sur [Acer Predator PH317-52 avec BIOS Insyde V1.26 et Intel 9560](acer9560.md), `vuefi wifi` enregistre le pilote. Ensuite `vuefi build` suffit. Avec un profil valide, l’application démarre pendant la connexion et les requêtes attendent une adresse utilisable.

## Une première adresse

```sh
npx vuefi new link -t network
cd link
npx vuefi run --network nat
```

Par défaut, cette commande démarre l’ISO avec une carte Virtio et un réseau utilisateur NAT. La configuration ne redirige aucun port entrant. Le système invité peut ouvrir des connexions sortantes et accéder aux services de l’hôte exposés par QEMU. Utilisez cette option pour des applications de confiance. La commande `vuefi run` laisse le réseau coupé par défaut.

Le voyant devient vert quand une adresse locale est disponible. L’attribution peut prendre plusieurs secondes pendant la vérification des conflits d’adresse. **D** libère la connexion et **R** relance la configuration. Les valeurs d’adresse et de DNS sont celles reçues par le firmware. Un serveur particulier peut être indisponible même si le voyant est vert.

```vue
<script setup>
const link = useNetwork()
const note = ref('')
onOnline(() => { note.value = 'Connected' })
onNetworkError(message => { note.value = message })
</script>
<template>
  <main>
    <p>{{ link.status }} · {{ link.ip }}</p>
    <p>{{ note }}</p>
    <button @click="link.reconnect()">Reconnect</button>
    <button @click="link.disconnect()">Disconnect</button>
  </main>
</template>
```

## Choisir la connexion à la création du projet

Le paramètre `--network` de **new** prépare le fichier `vuefi.config.json` des modèles de la catégorie **Connected**. Le composant reste identique. Pour votre première application réseau, choisissez par exemple l’une de ces commandes.

| Commande | Utilisation |
| --- | --- |
| `vuefi new station --network intel9560` | [Pilote Intel 9560 expérimental](intel9560.md) et sélection interactive du réseau. |
| `vuefi new salle -t streaming --network wifi` | [Vidéo sur le réseau](streaming.md) avec un profil Wi-Fi lu au démarrage. |
| `vuefi new meteo -t weather --network usb` | [Météo HTTPS](https.md) avec le partage de connexion RNDIS d’un périphérique USB compatible. |
| `vuefi new client -t http-client --network ethernet` | [Requête GET et JSON](fetch.md) sur une carte disposant d’un pilote SNP. |

Sans `-t`, `wifi` et `intel9560` sélectionnent le modèle `wifi`. Les options `usb` et `ethernet` choisissent respectivement `usb-network` et `network`. Pour un choix interactif, lancez `vuefi new` puis adaptez les [options du projet](#options-du-projet).

**Sur le PC**. Dans un projet Wi-Fi, lancez `vuefi wifi`, remplissez `.env` puis lancez `vuefi build`. Démarrez [l’ISO privée](wifi.md) indiquée par la commande, `dist/private/<projet>.iso` ou `dist/acer-app/private/<projet>.iso` pour `acer9560`. Le mot de passe est en clair dans l’image et sur la clé. Pour une image sans profil, utilisez `vuefi build --public`. Les applications ordinaires demandent la connexion au démarrage et évitent les nouvelles tentatives automatiques en cas d’erreur. Le modèle `wifi` attend votre action et permet également la saisie manuelle. Le service Wi-Fi 2 vient du firmware ou, avec `--network intel9560`, du pilote chargé depuis la clé sur la variante compatible.

**Dans QEMU**. Pour une connexion filaire ou USB, utilisez `vuefi run --network nat`. Cette option donne une carte à la VM. QEMU ne simule pas de radio Wi-Fi. Pour tester la logique d’une application Wi-Fi sans radio, utilisez `vuefi dev`. L’aperçu utilise la connexion du navigateur et ne lit pas le profil privé.

L’adresse `10.0.2.2` des exemples désigne le PC hôte dans le réseau NAT de QEMU. Sur le matériel, choisissez une URL HTTPS accessible depuis votre réseau ou adaptez l’URL par défaut dans `App.vue`.

## Tester un réseau lent ou interrompu

Lancez `npx vuefi network --demo` dans un premier terminal. Dans un second, démarrez le tableau de bord.

```sh
npx vuefi new monitor -t connected-dashboard
cd monitor
npx vuefi dev --network slow
```

Utilisez **Check** pour envoyer un GET. L’adresse proposée vise le serveur de démonstration. Sur un PC physique, remplacez-la par celle d’un serveur accessible depuis ce PC. Préférez une URL HTTPS sans identifiants. Le bouton **Reconnect** réinitialise la liaison de l’application.

La liste **Network** de l’aperçu change le profil à chaud. La prévisualisation et la lecture de fichiers locaux continuent même pendant une panne simulée. La connexion du PC reste inchangée.

| Profil | Effet dans `vuefi dev` |
| --- | --- |
| `auto` | L’application suit le signal en ligne du navigateur. Les requêtes réelles restent soumises à CORS. |
| `slow` | L’aperçu ajoute environ 300 ms avant chaque départ et livre le corps de chaque réponse à environ 64 Kio/s. Le navigateur peut déjà avoir reçu les octets. |
| `offline` | Les transferts de l’application sont annulés et ses nouvelles requêtes sont bloquées. Revenez en mode automatique pour tester la reconnexion. |

## Mesures de l’application

Les compteurs de `useNetwork()` couvrent aussi les images distantes, les requêtes de plages vidéo, la radio et les téléchargements. Un emplacement HTTP occupé compte pour une requête, redirections comprises. Le bandeau de l’aperçu résume les échanges sans afficher les URL, les en-têtes ou le contenu.

| Propriété | Signification |
| --- | --- |
| `uptime` | Secondes écoulées depuis la connexion, remis à zéro à la déconnexion. |
| `requests`, `pendingRequests` | Requêtes lancées depuis le démarrage de l’application et nombre encore en cours. |
| `failedRequests` | Échecs de transport et réponses HTTP de code 400 ou plus. Libérer un lecteur en cours de chargement ne compte pas comme un échec. |
| `receivedBytes`, `receivedKiB` | Octets des corps de réponse et Kio entiers. Chaque compteur affiché plafonne à 2 147 483 647. Utilisez les Kio pour de gros volumes. |
| `lastStatus`, `lastDurationMs` | Code de la dernière requête terminée (0 sans réponse) et durée vue par l’application, en millisecondes. |

Les compteurs restent en mémoire pendant la session. Ces chiffres ne mesurent ni le débit de la carte réseau ni les en-têtes TCP ou TLS.

### Vérifier une connexion IPv6

Le [test sous OVMF](../test/network.qemu.js) suit l’arrivée d’une adresse IPv6 après une configuration IPv4 statique. Le [test HTTPS](../test/fetch.qemu.js) demande un fichier à `https://[fec0::2]:port/dual` pendant cette transition. Cette adresse désigne l’hôte dans le [réseau utilisateur par défaut de QEMU](https://www.qemu.org/docs/master/system/invocation.html). Les crochets font partie de l’URL. Le serveur du test écoute sur la boucle locale IPv6 `::1`. Son certificat temporaire porte l’adresse IPv6 de destination.

Depuis le dépôt, `npm run test:fetch -- --ipv6-only --capture` refait cette vérification sans connexion à un site public. Le système hôte doit accepter la boucle locale IPv6 et QEMU doit prendre en charge le réseau utilisateur.

## VirtualBox

Dans les paramètres de la machine virtuelle, activez EFI et choisissez **NAT**, câble branché. Le test [VirtualBox](../test/virtualbox.js) a obtenu une adresse et un DNS par DHCP puis lu du JSON sur les adaptateurs **Intel PRO/1000 MT Desktop (82540EM)** et **Paravirtualized Network (virtio-net)** avec VirtualBox 7.2.24.

Sur la carte Intel émulée, VueFI a aussi affiché la vidéo et restitué du PCM stéréo en HD Audio après un déplacement dans un film servi en TLS 1.3. Ce test utilise un fichier à allocation partielle avec des échantillons au-delà de 4 Gio. Le lecteur ne télécharge que les plages utiles. Pour refaire ces vérifications, exécutez `npm run test:virtualbox -- --network-only --capture` depuis le dépôt avec OpenSSL et FFmpeg installés. Le certificat de test est limité à la durée de l’essai. Les VM réseau utilisent une horloge matérielle en UTC pour la [validation des certificats](https.md).

Pour joindre le serveur local de démonstration depuis cette VM, l’option [`--nat-localhostreachable1`](https://docs.oracle.com/en/virtualization/virtualbox/7.2/user/vboxmanage.html) permet l’accès aux services locaux de l’hôte à travers `10.0.2.2`. Réservez cet accès à une machine de test de confiance. Les requêtes vers un service public n’en dépendent pas. Les tests VueFI créent leur propre VM temporaire sans modifier une machine existante.

## Adaptateur USB RNDIS

Certains appareils de partage de connexion USB proposent un adaptateur **Remote NDIS**. VueFI peut l’utiliser directement si le firmware publie ses deux interfaces USB. Ce mode est expérimental et demande un choix explicite. Le PC n’a alors pas besoin d’un pilote Ethernet SNP pour cet adaptateur.

Pour un premier essai, le modèle [usb-network](../examples/usb-network/App.vue) contient déjà la configuration.

```sh
npx vuefi new tether -t usb-network
cd tether
npx vuefi run --network nat
```

- **C** demande une adresse à l’adaptateur. Attendez l’affichage de l’IP et du DNS.
- **T** envoie un GET à `https://example.com/` avec contrôle du certificat. Cette requête est facultative. Le modèle affiche le statut HTTP ou l’erreur.
- **D** libère la connexion. Si le partage de connexion s’active après le démarrage, déconnectez puis relancez avec **C**.

L’aperçu `vuefi dev` utilise le navigateur et appelle uniquement le serveur local démarré par `vuefi network --demo`. Le pilote RNDIS s’exécute dans l’application EFI. Dans la [galerie](examples.md), utilisez **F7** puis **5**. Le [test automatique](../test/connectivity.qemu.js) remplace l’adresse publique par un serveur HTTPS local.

### Utiliser USB dans sa propre application

1. Créez `vuefi new wired -t connected-dashboard` puis ouvrez le dossier `wired`.
2. Créez `vuefi.config.json` au même niveau que `App.vue` avec le contenu suivant.

```json
{
  "network": {
    "preferredInterface": "usb"
  }
}
```

3. Pour un essai dans QEMU, lancez `vuefi network --demo` puis, dans un autre terminal, `vuefi run --network nat`. VueFI sélectionne automatiquement le périphérique USB virtuel. Une fois la liaison établie, **Check** appelle le serveur de test. L’adresse `10.0.2.2` est celle de l’hôte dans cette configuration.
4. Pour essayer le binaire sur le matériel, exécutez `vuefi build`, puis [démarrez sur un support de test](uefi.md). Branchez un périphérique RNDIS de confiance, activez son partage de connexion si nécessaire et choisissez **Reconnect**. Attendez l’adresse locale puis testez une adresse HTTPS comme `https://example.com/`. Les données peuvent être décomptées du forfait de l’appareil.

Le mode USB reste indépendant de la radio du PC. Il ne configure aucun point d’accès et ne lit aucun profil Wi-Fi. Le pilote choisit uniquement des interfaces compatibles et disponibles dans la configuration USB active. Il les libère à la déconnexion. Il ne modifie ni le mode USB de l’appareil ni le pilote d’un périphérique déjà utilisé.

| Message | Vérification |
| --- | --- |
| `No USB RNDIS adapter` | L’appareil est-il en mode partage de connexion RNDIS, avec un câble de données ? Le firmware expose-t-il ses interfaces USB ? |
| `Unsupported USB RNDIS interfaces` | Le pilote attend une paire de contrôle et de données de la même fonction, reliées par un descripteur CDC Union. Les profils CDC-ECM, NCM et les adaptateurs à protocole propriétaire ne sont pas pris en charge par ce pilote. |
| `USB RNDIS interface already in use` | Essayez le mode Ethernet si le firmware réserve cette interface et la publie déjà avec SNP. |
| `USB RNDIS device stopped responding` | Vérifiez le câble et la disponibilité du partage, puis relancez la connexion. |

Les [tests sous OVMF](../test/tether.qemu.js) couvrent le périphérique `usb-net` de QEMU, DHCP, les transferts JSON, une seconde connexion et le retrait. Le test facultatif `npm run test:fetch -- --usb-only --public` ajoute une résolution DNS et une requête HTTPS vers `example.com`. Le pilote a été testé en VM, sans appareil USB physique. Les transferts USB sont synchrones et peuvent réduire la fluidité de l’interface.

Le [pilote](../runtime/net/rndis.h) utilise [EFI USB I/O](https://uefi.org/specs/UEFI/2.11/17_Protocols_USB_Support.html), le [canal de contrôle RNDIS](https://learn.microsoft.com/en-us/windows-hardware/drivers/network/control-channel-characteristics) et les [trames Ethernet](https://learn.microsoft.com/en-us/windows-hardware/drivers/network/remote-ndis-packet-msg). Il gère les réponses de contrôle plus courtes que le tampon demandé, y compris le cas particulier du [pilote EDK II](https://github.com/tianocore/edk2/blob/master/MdeModulePkg/Bus/Usb/UsbBusDxe/UsbBus.c#L87-L118).

## Options du projet

Le compilateur active le module réseau à la demande. Un composant qui utilise `useNetwork()`, `uefi.network` ou [`fetch()`](fetch.md) demande l’ouverture automatique de l’interface. Les autres applications ne paient aucun coût de pile réseau. Créez un fichier facultatif `vuefi.config.json` à côté d’`App.vue`. Ce bloc reprend les valeurs par défaut.

```json
{
  "networkSpinner": "off",
  "network": {
    "enabled": true,
    "autoConnect": true,
    "preferredInterface": "auto",
    "dhcp": true,
    "timeout": 30000,
    "autoReconnect": true
  }
}
```

- `enabled: false` garde la connexion fermée même sur demande. `autoConnect: false` attend un appel explicite.
- `timeout` fixe le délai d’attribution en millisecondes, de 1 000 à 300 000. Après une erreur, `autoReconnect` programme une tentative après cinq secondes, sauf quand `needsAction` est vrai. Une déconnexion volontaire annule ce délai.
- `driver` est facultatif. `vuefi wifi` enregistre `firmware` pour les protocoles UEFI, `intel9560` pour le [pilote Intel](intel9560.md) avec `preferredInterface` réglé sur `wifi`, ou `acer9560` pour la [cible ACPI du PH317-52](acer9560.md). L’aperçu utilise le navigateur. `vuefi run --network nat` utilise le réseau virtuel pour les applications Acer.
- `preferredInterface` accepte `auto`, `ethernet`, `wifi` et `usb`. Consultez les guides [Wi-Fi](wifi.md) et [USB RNDIS](#adaptateur-usb-rndis). Le mode automatique utilise les interfaces réseau fournies par le firmware.
- Le serveur DNS provient normalement de DHCP ou d’une annonce de routeur IPv6. `dns` permet d’indiquer une adresse IPv4 ou IPv6.
- Pour une adresse statique, fournissez `dhcp: false`, `ip`, `netmask` et `gateway`. Utilisez les paramètres de votre réseau. L’exemple ci-dessous concerne exclusivement le NAT par défaut de QEMU.

```json
{
  "network": {
    "dhcp": false,
    "ip": "10.0.2.42",
    "netmask": "255.255.255.0",
    "gateway": "10.0.2.2",
    "dns": "10.0.2.3"
  }
}
```

### Indicateur de connexion Wi-Fi

Pour afficher un indicateur en bas à droite pendant la première connexion automatique au Wi-Fi, ajoutez `"networkSpinner": "visible"` à la racine de `vuefi.config.json`, au même niveau que `network`, puis recompilez. Le texte « Connecting to Wi-Fi » apparaît à gauche de la roue animée dans les modes `visible` et `blocking`. La commande `vuefi wifi` conserve ce réglage.

| Valeur | Effet au démarrage |
| --- | --- |
| `"off"` (par défaut) | L’application reste utilisable sans indicateur. |
| `"visible"` | L’indicateur apparaît après 250 ms si la connexion est toujours en cours. L’application reste utilisable. |
| `"blocking"` | VueFI bloque les interactions avec l’application dès le début de la connexion, y compris pendant les 250 ms précédant l’affichage de l’indicateur. |

L’application s’affiche immédiatement dans les trois modes. L’indicateur disparaît et les interactions reprennent dès que la connexion réussit, échoue ou atteint le délai `network.timeout`. Sur `acer9560`, ce délai limite l’attente dans l’interface. La station Wi-Fi conserve ses propres délais.

Les appels à `fetch()`, le chargement des images, les connexions manuelles et les reconnexions ne déclenchent jamais cet indicateur. Les transferts continuent en arrière-plan, même en mode `"blocking"`. L’aperçu `vuefi dev`, Ethernet et le partage USB n’affichent aucun indicateur Wi-Fi.

## Réactivité

| Accès | Comportement |
| --- | --- |
| `status` | `disabled`, `idle`, `connecting`, `connected`, `disconnected` ou `error` |
| `enabled`, `available` | Option de projet et présence de l’interface |
| `connected`, `connecting`, `attempts`, `error` | État, nombre de tentatives et dernier diagnostic |
| `wifiDriver` | Après la détection Wi-Fi, `firmware` indique le pilote existant, `intel9560` celui de VueFI. Chaîne vide tant qu’aucun pilote Wi-Fi n’est sélectionné. |
| `needsAction` | Vrai après un [refus Wi-Fi ou la perte d’une liaison manuelle](wifi.md#reprendre-après-un-refus), ou un [blocage radio de l’Intel 9560 au démarrage](intel9560.md#si-la-radio-est-bloquée). Une nouvelle connexion doit être demandée explicitement. |
| `interface`, `ip`, `ipv6`, `netmask`, `gateway`, `dns` | Chaînes vides quand l’information est indisponible |
| `connect()`, `disconnect()`, `reconnect()`, `refresh()` | Connexion, fermeture, redémarrage ou nouvelle lecture de l’état |
| `onConnecting(fn)`, `onOnline(fn)`, `onOffline(fn)`, `onNetworkError(fn)` | Callbacks sur la boucle de l’application. Les alias `onConnected` et `onDisconnected` sont aussi acceptés. |

Le premier passage à l’état connecté déclenche `onOnline`. L’arrivée d’une adresse supplémentaire et les modifications ultérieures du DNS mettent les propriétés à jour sans redéclencher le gestionnaire. [Les requêtes HTTP](fetch.md) peuvent attendre l’autre famille d’adresses dans leur délai initial.

Avec `vuefi dev`, l’interface s’appelle `preview`. Elle reflète l’indication en ligne du navigateur, sans inventer d’adresse IP ni de signal radio. Démarrez le binaire pour essayer une vraie attribution d’adresse.

## Dépannage sur une machine physique

1. Lancez `vuefi network` dans le terminal pour connaître les contrôleurs PCI. Dans [devices](devices.md), appuyez sur **F8** pour vérifier les protocoles SNP, MNP et Wi-Fi disponibles dans le firmware.
2. En présence du message `No UEFI network driver (SNP)`, vérifiez si le fabricant propose une pile réseau UEFI pour cette carte. La présence d’un contrôleur PCI et le bon fonctionnement de Linux sur la même machine ne garantissent pas la disponibilité d’un pilote UEFI.
3. En cas de délai dépassé, vérifiez le câble, le serveur DHCP et les éventuels contrôles d’accès du réseau. Dans VirtualBox, utilisez le mode EFI et une carte en mode NAT, câble connecté. Vérifiez que le firmware dispose d’un pilote correspondant.

## Architecture

Hors du mode USB, le binaire utilise le [protocole SNP d’UEFI](https://uefi.org/specs/UEFI/2.11/24_Network_Protocols_SNP_PXE_BIS.html) pour les trames Ethernet. Lorsqu’il dispose aussi du [protocole Managed Network](https://github.com/tianocore/edk2/blob/master/MdePkg/Include/Protocol/ManagedNetwork.h), VueFI ouvre sa propre file de paquets. Cela évite de perdre la réponse entre deux images quand le firmware partage la carte. Il demande au firmware de lier ses pilotes réseau si un démarrage rapide les a ignorés. [lwIP](https://github.com/lwip-tcpip/lwip/tree/STABLE-2_2_1_RELEASE) fournit les protocoles IP, TCP et UDP, la configuration DHCPv4, l’autoconfiguration IPv6 et la résolution de noms A et AAAA. Ce choix évite de dépendre d’une pile HTTP spécifique à un firmware. Les paramètres restent en mémoire pendant l’application. VueFI ne modifie pas les variables réseau persistantes du firmware.

L’application utilise une interface à la fois. IPv6 dépend du multicast et des annonces du routeur. Le module n’offre ni service d’écoute, ni routage de paquets, ni interface JavaScript à bas niveau. Voir les [tests de connexion](../test/network.qemu.js).
