# Wi-Fi avant le démarrage du système

Le modèle `wifi` utilise le protocole UEFI **Wireless MAC Connection II**. La carte et ses pilotes doivent être utilisables *avant* le lancement du système. Un PC peut disposer du Wi-Fi sous Linux ou Windows tout en n’exposant aucune radio à une application EFI.

**Intel Wireless-AC 9560**. Si `vuefi network` affiche `8086:A370`, sous-système `8086:0034`, révision `10`, vous pouvez essayer le [pilote natif expérimental de VueFI](intel9560.md) avec `vuefi new station --network intel9560`. Il prend le relais quand le firmware ne fournit pas Wi-Fi 2. Sa validation sur la puce physique reste à faire.

**Acer Predator PH317-52, BIOS Insyde V1.26 et Intel 9560.** La [station ACPI autonome](acer9560.md) a obtenu une adresse IP sur ce modèle. Pour une application avec `fetch`, préparez le profil ci-dessous puis lancez `vuefi build`. Pour le diagnostic seul, `vuefi network --acer9560` produit la station avec son propre menu.

Pour le pilote fourni par le firmware, utilisez le modèle standard.

```sh
npx vuefi new wireless -t wifi
cd wireless
npx vuefi build
```

Démarrez votre support. Le modèle demande un relevé des points d’accès. Choisissez un réseau, saisissez la phrase secrète dans le champ masqué puis sélectionnez **Join**. Laissez le champ vide pour un réseau ouvert. **Scan** ou **F4** actualise le relevé. Si la 9560 indique `radio blocked`, vérifiez le mode avion avant de [relancer le relevé](intel9560.md#si-la-radio-est-bloquée). **Disconnect** demande la déconnexion. Les paramètres de connexion sont limités à cette session.

**F5** charge le profil intégré à l’image si vous en avez préparé un. Dès que l’adresse IP s’affiche, appuyez sur **F6** ou **Test HTTPS** pour appeler `https://example.com/` une seule fois. La réponse attendue est `HTTPS · HTTP 200 OK`. Une erreur de DNS ou de certificat après l’obtention d’une adresse indique l’étape à vérifier. Aucune requête HTTP de test ne part sans cette action.

Pour vérifier les pilotes sans profil ni mot de passe, lancez [devices](devices.md) et appuyez sur **F8**. Les colonnes **Wi-Fi 2** et **Auth** indiquent les services radio et d’authentification disponibles.

La présence de `No UEFI Wi-Fi 2 driver` signifie que VueFI n’a pas trouvé ce protocole. Essayez [Ethernet](network.md), [un partage USB RNDIS](network.md#adaptateur-usb-rndis) ou vérifiez les options et les pilotes préamorçage fournis par le constructeur. Le contrôleur Virtio de `vuefi run --network nat` simule une carte Ethernet, même si le PC hôte utilise le Wi-Fi. Le navigateur de `vuefi dev` ne pilote pas la radio.

Pour utiliser le Wi-Fi dans une application qui appelle une API, vous pouvez partir de `vuefi new client -t http-client --network wifi`. La saisie interactive reste propre au modèle `wifi`.

## Intégrer le Wi-Fi dans une ISO privée

Dans le dossier de votre application réseau, préparez le projet une seule fois.

```sh
npx vuefi wifi
```

La commande crée ou complète `vuefi.config.json` et `.env`. Elle conserve les valeurs existantes, même si vous la relancez. Ouvrez **`.env`** dans votre éditeur et remplacez les valeurs d’exemple ci-dessous par celles de votre réseau.

```dotenv
WIFI_SSID='Nom de votre réseau'
WIFI_PASSWORD='Votre phrase secrète'
```

Les guillemets simples préservent les espaces et les caractères comme `#`. Si une valeur contient une apostrophe, utilisez des guillemets doubles. Gardez les identifiants dans le fichier local. Les saisir dans une commande risque de les laisser dans l’historique du terminal.

### Pilote enregistré dans le projet

Lors de la première configuration, `vuefi wifi` complète `network.driver`. Sous Linux, la CLI utilise les identifiants PCI et, pour l’Acer, les identifiants de carte mère et de BIOS. La compilation utilise toujours le choix enregistré. Un projet déjà configuré avant la version 0.93.0 peut relancer `vuefi wifi` sans perdre les valeurs de `.env`.

- `acer9560` sélectionne le [composant avec Wi-Fi en arrière-plan](acer9560.md) pour le PH317-52 exact, en connexion automatique, avec DHCP et DNS automatiques.
- `intel9560` sélectionne le [pilote Intel](intel9560.md) pour la 9560 prise en charge hors de cette configuration Acer.
- `firmware` utilise le pilote fourni par le firmware. C’est le choix de repli quand les données manquent, quand plusieurs contrôleurs sont présents ou quand le profil est incompatible avec le pilote natif. Cela ne garantit pas la présence d’un protocole Wi-Fi 2.

Pour redétecter la carte, utilisez `vuefi wifi --network auto`. Pour compiler sur un autre ordinateur, vous pouvez sélectionner une fois `vuefi wifi --network acer9560`, `--network intel9560` ou `--network firmware`. Les valeurs du profil restent locales.

Pour signaler la première connexion automatique au démarrage, réglez [`networkSpinner`](network.md#indicateur-de-connexion-wi-fi) sur `"visible"` ou `"blocking"` à la racine de `vuefi.config.json`. Le mode par défaut est `"off"`.

### Image de démarrage

Le nom du fichier reprend celui du projet. Remplacez `<projet>` par ce nom.

| Cible | Commande | Image à démarrer |
| --- | --- | --- |
| Application standard, pilote Intel classique, PC Kit ou lanceur de station | `npx vuefi build` | `dist/private/<projet>.iso` |
| Application connectée sur [Acer PH317-52](acer9560.md) | `npx vuefi build` | `dist/acer-app/private/<projet>.iso` |
| Station Acer seule | `npx vuefi network --acer9560` | `dist/acer9560/private/<projet>.iso` |

Le build place le profil dans le volume de démarrage de l’image. Vous pouvez [écrire l’ISO sur votre support](uefi.md) directement. La copie du seul dossier `dist/EFI` ne transporte pas le profil. Pour changer de réseau, modifiez `.env` puis recompilez.

- Les applications avec connexion automatique utilisent le profil au démarrage si le pilote Wi-Fi est disponible.
- Dans le modèle interactif `wifi`, appuyez sur **F5** ou choisissez **Wi-Fi profile**.
- Avec `network.driver` réglé sur `acer9560`, l’application [démarre avant la connexion](acer9560.md). Un profil valide déclenche le transfert ACPI sans confirmation. Sans profil utilisable, la production démarre hors ligne. Pour ouvrir le menu de secours ou changer de réseau avec **F4**, lancez `vuefi build --dev`. L’ISO privée de développement se trouve dans `dist/dev/acer-app/private/<projet>.iso`.
- La station autonome `vuefi network --acer9560` conserve le choix **F5** puis **Entrée**. Le lanceur Vue demande d’abord **F2** pour ouvrir la station.

### Préparer une image à partager

**Le nom du réseau et le mot de passe sont en clair dans l’ISO privée et sur toute clé créée avec cette image.** Toute personne ayant accès au support peut les lire. Gardez ces fichiers hors des dépôts, des archives et des publications.

Ajoutez `--public` à la commande de compilation. Pour un projet `pokemon` sur Acer, `vuefi build --public` crée `dist/acer-app/pokemon.iso` et conserve l’image privée sous `dist/acer-app/private/pokemon.iso`. Partagez uniquement le fichier que la commande vient d’indiquer. Si vous avez renommé le projet ou changé de version, les anciennes images restent en place.

La commande `vuefi wifi` ajoute les exclusions de `.env`, `.vuefi/`, `WIFI.CFG`, `dist/` et `*.iso` dans `.gitignore`. Git continue de suivre les fichiers déjà ajoutés avant ces exclusions. Vérifiez `git status` avant tout envoi. Sous Unix, VueFI crée `.env` et l’image privée avec les droits `0600`. Cette protection locale disparaît sur un support FAT.

### Ce que fait la commande

Voici un exemple de configuration pour un nouveau profil WPA2. Vous pouvez conserver ce JSON dans Git.

```json
{
  "network": {
    "driver": "firmware",
    "preferredInterface": "auto",
    "autoReconnect": false,
    "wifi": {
      "ssid": "${WIFI_SSID}",
      "password": "${WIFI_PASSWORD}",
      "security": "wpa2",
      "hidden": false,
      "embedInIso": true
    }
  }
}
```

Seul `embedInIso: true` active la création d’une image privée. Pour revenir au comportement initial, passez cette option à `false`. La présence d’un ancien fichier de profil ou de `.env` seul ne suffit pas. L’image privée résout les références depuis le fichier `.env` du projet racine et ignore l’environnement du terminal. Une valeur manquante ou incompatible arrête le build. Si vous avez renommé les variables, la commande complète les noms référencés dans votre configuration.

`check`, `dev`, `run`, `build --no-iso` et `build --public` n’intègrent aucun profil. Les tests réseau avec `vuefi run --network nat` utilisent la carte Ethernet virtuelle. Le mode particulier `--media folder` présente le contenu de `dist/dev/` à la machine virtuelle, y compris les anciennes images privées de développement.

L’ancienne commande `vuefi network --prepare` reste disponible pour exporter un profil séparé dans `.vuefi/WIFI.CFG` pour un support FAT préparé à la main. Elle accepte aussi les variables du terminal. Le build ISO lit toujours la configuration actuelle.

## Réseaux et API

Les possibilités ci-dessous dépendent du pilote du firmware. Avec `driver: "intel9560"` ou `driver: "acer9560"`, limitez les profils aux réseaux visibles, ouverts ou WPA2-Personal avec AES-CCMP.

- `ssid` peut aussi être le nom du réseau, sur 1 à 32 octets UTF-8. Conservez une référence de variable pour garder le nom privé. Utilisez `hidden: true` pour demander explicitement sa recherche.
- `security` accepte `open` (sans propriété `password`), `wpa2` et `wpa3`. Les profils protégés demandent une phrase secrète de 8 à 63 caractères ASCII imprimables. VueFI délègue l’authentification au firmware. Il exige CCMP et refuse une association ouverte si un profil protégé a été demandé.
- `wpa3` sélectionne SAE uniquement si le supplicant annonce cette capacité. Le protocole du firmware peut encore refuser l’opération. Les réseaux d’entreprise 802.1X, les portails captifs et WEP ne sont pas pris en charge.
- Avec `preferredInterface: "auto"`, un profil Wi-Fi est essayé si le firmware propose la radio. Sinon, VueFI recherche une carte Ethernet. Utilisez `"wifi"` pour demander la radio exclusivement, ou `"ethernet"` pour couper l’accès Wi-Fi. Le mode [`"usb"`](network.md#adaptateur-usb-rndis) utilise un adaptateur USB RNDIS et désactive la radio de VueFI.

| Membre de `useNetwork()` | Utilisation |
| --- | --- |
| `scan()`, `scanning`, `wifiAvailable`, `wifiError` | Lancer un relevé, suivre sa progression et obtenir un diagnostic |
| `wifiDriver` | Après détection, `firmware` désigne le service UEFI existant et `intel9560` le pilote chargé par VueFI. La chaîne est vide si aucun pilote n’est sélectionné. |
| `networks` | Jusqu’à 32 entrées comprenant `ssid`, `signal` (0 à 100), `security`, `secure` et `supported` |
| `connect(index, password)` | Indice dans le dernier relevé et référence de chaîne mutable. Le gestionnaire efface la référence après lecture. |
| `needsAction` | Une nouvelle action est nécessaire pour rétablir la connexion |
| `reconnect()` | Recharger le profil du support de démarrage si configuré |
| `ssid`, `signal`, `security` | Réseau associé et dernière qualité de réception fournie par le pilote |
| `onWifiScan(fn)` | Fin du relevé. Vérifiez aussi `wifiError`. |

Un nouveau relevé pendant la connexion actualise la qualité de réception sans renvoyer le mot de passe. Lorsqu’il y a plus de 32 résultats, le réseau demandé ou actif reste visible s’il a été détecté. Si plusieurs points d’accès annoncent le même nom et le même mode de sécurité, le signal affiché est celui du plus fort.

Le modèle [wifi/App.vue](../examples/wifi/App.vue) contient l’interface complète. La connexion IP passe ensuite par le même [module réseau](network.md) que pour Ethernet.

## Reprendre après un refus

Si le firmware annonce `Wi-Fi connection refused`, le point d’accès a refusé la connexion. Vérifiez le réseau choisi, son mode de sécurité et sa politique d’accès. Le message `Firmware refused Wi-Fi credentials` signifie que le pilote a rejeté les paramètres avant l’association. Une fois associé, le pilote doit également fournir une interface SNP utilisable sur la radio.

Après un refus explicite, la perte d’une connexion établie par saisie manuelle ou un blocage radio de l’Intel 9560 au démarrage, `needsAction` vaut vrai. VueFI suspend les tentatives automatiques, y compris celles provenant de `fetch` et de la lecture de médias. Cette précaution évite de répéter les mêmes identifiants ou de basculer d’une saisie manuelle à un autre profil. En cas d’échec générique que le pilote ne précise pas, un profil automatique peut encore être réessayé.

Pour reprendre, corrigez le profil et demandez `reconnect()` ou sélectionnez un réseau et utilisez `connect(index, password)`. Le modèle propose ces actions avec **F5** et **Join**. Les appels programmés par votre propre composant à `connect()`, `refresh()` ou `reconnect()` constituent aussi des demandes explicites.

## État des vérifications

Les [tests de profil](../test/wifi.test.js) vérifient le contenu de l’ISO privée et l’absence des identifiants dans l’EFI, l’ISO publique, les messages et l’aperçu. Le [test sous OVMF](../test/wifi.qemu.js) observe l’absence de pilote puis utilise un double des interfaces [Wi-Fi 2](https://github.com/tianocore/edk2/blob/master/MdePkg/Include/Protocol/WiFi2.h) et [Supplicant](https://github.com/tianocore/edk2/blob/master/MdePkg/Include/Protocol/Supplicant.h). Un refus simulé avec reconnexion activée vérifie aussi le blocage de la tentative suivante et de `fetch`, puis la reprise manuelle. Les événements, la lecture du profil sur le volume et l’interface Ethernet sont ceux de la machine virtuelle. Le [test du modèle](../test/connectivity.qemu.js) utilise cette même simulation pour vérifier que **F5** lance l’association puis le vrai client DHCP, et que **F6** déclenche une requête TLS 1.3 avec vérification du certificat du serveur de test. Le [test de l’application Acer](../test/acer-app.qemu.js) lit le profil de l’image privée sous OVMF. La station Acer a déjà obtenu une adresse IP sur le PC physique. L’utilisation du nouveau profil intégré et les requêtes HTTPS sur ce matériel restent à confirmer.

Le pilote choisi doit fournir les interfaces Wi-Fi et Ethernet sur le même contrôleur. Un pilote peut retarder la sortie de l’application si une requête radio est en cours. VueFI attend la notification finale avant de libérer le code de rappel.
