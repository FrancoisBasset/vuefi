# Wi-Fi avant le démarrage du système

Le modèle `wifi` utilise le protocole UEFI **Wireless MAC Connection II**. La carte et ses pilotes doivent être utilisables *avant* le lancement du système. Un PC peut disposer du Wi-Fi sous Linux ou Windows tout en n’exposant aucune radio à une application EFI.

**Intel Wireless-AC 9560**. Si `vuefi network` affiche `8086:A370`, sous-système `8086:0034`, révision `10`, vous pouvez essayer le [pilote natif expérimental de VueFI](intel9560.md) avec `vuefi new station --network intel9560`. Il prend le relais quand le firmware ne fournit pas Wi-Fi 2. Sa validation sur la puce physique reste à faire.

**Acer Predator PH317-52, BIOS Insyde V1.26 et Intel 9560.** La [station ACPI autonome](acer9560.md) a obtenu une adresse IP sur ce modèle. Créez l’image avec `vuefi network --acer9560` ou un lanceur Vue avec `vuefi new station --network acer9560`. Pour une application utilisant `fetch` ou des images distantes, compilez-la avec `vuefi build --network acer9560`. L’image `dist/acer-app/vuefi.iso` utilise directement la connexion de la station. Le modèle Wi-Fi interactif décrit ci-dessous utilise les services de démarrage du firmware.

Pour le pilote fourni par le firmware, utilisez le modèle standard.

```sh
npx vuefi new wireless -t wifi
cd wireless
npx vuefi build
```

Démarrez votre support. Le modèle demande un relevé des points d’accès. Choisissez un réseau, saisissez la phrase secrète dans le champ masqué puis sélectionnez **Join**. Laissez le champ vide pour un réseau ouvert. **Scan** ou **F4** actualise le relevé. Si la 9560 indique `radio blocked`, vérifiez le mode avion avant de [relancer le relevé](intel9560.md#si-la-radio-est-bloquée). **Disconnect** demande la déconnexion. Les paramètres de connexion sont limités à cette session.

**F5** charge le profil de la clé si vous en avez préparé un. Dès que l’adresse IP s’affiche, appuyez sur **F6** ou **Test HTTPS** pour appeler `https://example.com/` une seule fois. La réponse attendue est `HTTPS · HTTP 200 OK`. Une erreur de DNS ou de certificat après l’obtention d’une adresse indique l’étape à vérifier. Aucune requête HTTP de test ne part sans cette action.

Pour vérifier les pilotes sans profil ni mot de passe, lancez [devices](devices.md) et appuyez sur **F8**. Les colonnes **Wi-Fi 2** et **Auth** indiquent les services radio et d’authentification disponibles.

La présence de `No UEFI Wi-Fi 2 driver` signifie que VueFI n’a pas trouvé ce protocole. Essayez [Ethernet](network.md), [un partage USB RNDIS](network.md#adaptateur-usb-rndis) ou vérifiez les options et les pilotes préamorçage fournis par le constructeur. Le contrôleur Virtio de `vuefi run --network nat` simule une carte Ethernet, même si le PC hôte utilise le Wi-Fi. Le navigateur de `vuefi dev` ne pilote pas la radio.

Pour utiliser le Wi-Fi depuis un autre composant, par exemple pour appeler une API, lancez `vuefi new client -t http-client --network wifi`. La CLI prépare les deux fichiers de configuration ci-dessous. Le client charge alors le profil privé à son démarrage. La saisie interactive reste propre au modèle `wifi`.

## Profil facultatif sur une clé privée

Pour éviter de ressaisir le mot de passe, le modèle propose un profil séparé. **Le profil contient la phrase secrète en clair.** Toute personne qui peut lire la clé peut la récupérer. Pour une démonstration ou un support à partager, privilégiez la saisie manuelle. N’ajoutez pas ce fichier aux publications GitHub, aux archives npm ou à une ISO.

1. Adaptez le fichier `vuefi.config.json`. Les références entre accolades désignent des variables locales. Les guillemets font partie du JSON.

```json
{
  "network": {
    "enabled": true,
    "autoConnect": false,
    "autoReconnect": false,
    "preferredInterface": "wifi",
    "timeout": 30000,
    "dhcp": true,
    "wifi": {
      "ssid": "${WIFI_SSID}",
      "password": "${WIFI_PASSWORD}",
      "security": "wpa2",
      "hidden": false
    }
  }
}
```

2. Copiez `.env.example` en `.env` sur votre ordinateur. Remplissez localement les variables. Les guillemets simples préservent les espaces et les caractères comme `#`. Les valeurs de `.env` ont priorité sur les variables de votre terminal. Sur Linux ou macOS, limitez la lecture du fichier avec `chmod 600 .env`.

```dotenv
WIFI_SSID='Nom de votre réseau'
WIFI_PASSWORD='Remplacez ce texte sur votre ordinateur'
```

3. Lancez `npx vuefi network --prepare`. Cette commande écrit `.vuefi/WIFI.CFG` dans le projet, avec le mode `0600` sur les systèmes Unix. Le compilateur ne lit ni le fichier de mots de passe ni les variables Wi-Fi pendant un build.
4. Sur une clé FAT inscriptible, copiez le dossier `dist/EFI`, puis copiez le seul fichier `.vuefi/WIFI.CFG` au chemin **`EFI/WIFI.CFG` sur le même volume que l’application**. Une image optique en lecture seule ne permet pas cet ajout. Ne placez pas le profil dans `EFI/BOOT`.
5. Démarrez la clé et choisissez **USB profile**. Régénérez le fichier après tout changement de réseau ou de phrase secrète. Pour une connexion automatique, réglez `autoConnect` sur `true` et recompilez. Évitez les tentatives automatiques répétées en cas d’identifiants erronés.

Les projets générés ignorent `.env`, `.vuefi/` et `WIFI.CFG` dans Git. Dans un projet existant, vérifiez votre `.gitignore` avant de créer le profil. Ne stockez jamais le mot de passe dans le composant ou le JSON partagé. VueFI refuse les mots de passe littéraux dans `network.wifi.password`.

## Réseaux et API

Les possibilités ci-dessous dépendent du pilote du firmware. Avec `driver: "intel9560"`, limitez les profils aux réseaux visibles, ouverts ou WPA2-Personal avec AES-CCMP.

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
| `reconnect()` | Recharger le profil USB si configuré |
| `ssid`, `signal`, `security` | Réseau associé et dernière qualité de réception fournie par le pilote |
| `onWifiScan(fn)` | Fin du relevé. Vérifiez aussi `wifiError`. |

Un nouveau relevé pendant la connexion actualise la qualité de réception sans renvoyer le mot de passe. Lorsqu’il y a plus de 32 résultats, le réseau demandé ou actif reste visible s’il a été détecté. Si plusieurs points d’accès annoncent le même nom et le même mode de sécurité, le signal affiché est celui du plus fort.

Le modèle [wifi/App.vue](../examples/wifi/App.vue) contient l’interface complète. La connexion IP passe ensuite par le même [module réseau](network.md) que pour Ethernet.

## Reprendre après un refus

Si le firmware annonce `Wi-Fi connection refused`, le point d’accès a refusé la connexion. Vérifiez le réseau choisi, son mode de sécurité et sa politique d’accès. Le message `Firmware refused Wi-Fi credentials` signifie que le pilote a rejeté les paramètres avant l’association. Une fois associé, le pilote doit également fournir une interface SNP utilisable sur la radio.

Après un refus explicite, la perte d’une connexion établie par saisie manuelle ou un blocage radio de l’Intel 9560 au démarrage, `needsAction` vaut vrai. VueFI suspend les tentatives automatiques, y compris celles provenant de `fetch` et de la lecture de médias. Cette précaution évite de répéter les mêmes identifiants ou de basculer d’une saisie manuelle à un autre profil. En cas d’échec générique que le pilote ne précise pas, un profil automatique peut encore être réessayé.

Pour reprendre, corrigez le profil et demandez `reconnect()` ou sélectionnez un réseau et utilisez `connect(index, password)`. Le modèle propose ces actions avec **F5** et **Join**. Les appels programmés par votre propre composant à `connect()`, `refresh()` ou `reconnect()` constituent aussi des demandes explicites.

## État des vérifications

Les [tests de profil](../test/wifi.test.js) vérifient notamment l’absence des identifiants dans l’EFI, l’ISO et l’aperçu. Le [test sous OVMF](../test/wifi.qemu.js) observe l’absence de pilote puis utilise un double des interfaces [Wi-Fi 2](https://github.com/tianocore/edk2/blob/master/MdePkg/Include/Protocol/WiFi2.h) et [Supplicant](https://github.com/tianocore/edk2/blob/master/MdePkg/Include/Protocol/Supplicant.h). Un refus simulé avec reconnexion activée vérifie aussi le blocage de la tentative suivante et de `fetch`, puis la reprise manuelle. Les événements, la lecture du profil sur le volume et l’interface Ethernet sont ceux de la machine virtuelle. Le [test du modèle](../test/connectivity.qemu.js) utilise cette même simulation pour vérifier que **F5** lance l’association puis le vrai client DHCP, et que **F6** déclenche une requête TLS 1.3 avec vérification du certificat du serveur de test. **Aucune authentification avec un véritable point d’accès n’a été validée.**

Le pilote choisi doit fournir les interfaces Wi-Fi et Ethernet sur le même contrôleur. Un pilote peut retarder la sortie de l’application si une requête radio est en cours. VueFI attend la notification finale avant de libérer le code de rappel.
