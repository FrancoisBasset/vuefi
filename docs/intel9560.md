# Tester l’Intel Wireless-AC 9560 avant le démarrage du système

[Guide Wi-Fi](wifi.md) · [Services réseau](network.md) · [Démarrer sur clé USB](uefi.md)

Si votre application affiche `No UEFI Wi-Fi 2 driver`, vous pouvez essayer le pilote natif expérimental de VueFI sur une variante précise de l’Intel Wireless-AC 9560. Le pilote s’exécute dans les services de démarrage UEFI x64, sans Linux. **Il a été testé avec un contrôleur simulé. La mise en route de la radio et les échanges avec un véritable point d’accès restent à valider sur PC.** Utilisez un support de test et un réseau de confiance.

## Vérifier la carte et créer la clé

1. Sous Linux, lancez `vuefi network`. Vérifiez les trois identifiants en hexadécimal. Un même nom commercial peut correspondre à plusieurs variantes.

   | Champ | Valeur ciblée |
   | --- | --- |
   | Identifiant PCI | `8086:A370` |
   | Sous-système | `8086:0034` |
   | Révision | `10` |

2. Créez le projet. Si VueFI est installé uniquement dans le projet npm, utilisez `npx vuefi` à la place de `vuefi`.

   ```sh
   vuefi new station --network intel9560
   cd station
   vuefi build
   ```

3. Copiez **tout le dossier `dist/EFI` à la racine d’une clé de test FAT32 vide**. Vérifiez la présence de `EFI/BOOT/BOOTX64.EFI`, `EFI/IWM9560.EFI` et `EFI/IWM9.UC`. Gardez les notices et les sources avec les exécutables. Vous pouvez aussi écrire l’image hybride `dist/vuefi.iso` avec un outil d’écriture d’image. Une simple copie du fichier ISO sur la clé ne la rend pas amorçable.
4. Dans le menu de démarrage du PC, choisissez l’entrée UEFI de la clé. Le firmware doit accepter l’application et le pilote, qui sont tous deux non signés. Aucun composant ne s’installe dans le BIOS ou sur le disque interne.

## Essayer la connexion

Au démarrage, le modèle lance un relevé des réseaux. Il utilise d’abord le service Wi-Fi 2 existant s’il le trouve. Sinon, VueFI charge le pilote de la clé. **Wi-Fi · Intel 9560** indique que VueFI a sélectionné ce pilote. Le titre peut apparaître avant l’initialisation complète de la puce.

1. Sélectionnez votre réseau visible WPA2-Personal avec AES-CCMP. Saisissez votre phrase secrète de 8 à 63 caractères ASCII imprimables puis choisissez **Join**. La saisie se fait sur le PC. Un réseau ouvert utilise un champ vide.
2. Attendez l’affichage d’une adresse IP. Si le réseau n’apparaît pas, essayez **Scan**. Pour un premier essai, choisissez un point d’accès proche et une bande 2,4 GHz.
3. **F6** demande une seule fois `https://example.com/`. Un statut HTTP confirme le trajet jusqu’au serveur. Si une adresse est déjà affichée, une erreur DNS ou TLS concerne une étape postérieure à la connexion Wi-Fi.
4. Choisissez **Disconnect** pour interrompre la connexion, puis **Échap** pour quitter.

Le relevé est passif. La radio utilise les canaux permis par les paramètres de la puce et du microcode. Le pilote vise le mode station à 20 MHz. Les réseaux masqués, WPA3 seul, WPA2-Entreprise, WEP, TKIP et la protection obligatoire des trames de gestion ne sont pas pris en charge par ce pilote. Le mode point d’accès et l’itinérance automatique sont hors périmètre.

Pour tester aussi le son, la vidéo et les autres interfaces sur une seule clé, créez un [PC Kit](pc-kit.md) avec `vuefi new ma-cle -t pc-kit --network intel9560`. Dans le menu, appuyez sur **F2** puis **4**. Le rapport matériel du menu **1** décrit les services déjà présents, avant le chargement du pilote par les outils Wi-Fi.

## Si la radio est bloquée

Avec VueFI 0.88.0, `9560 radio switch off` pouvait s’afficher dès la première lecture après une réinitialisation de la carte. Ce message précède le choix du réseau et la saisie du mot de passe.

1. Mettez VueFI à jour. Dans le dossier de votre projet, vérifiez que `vuefi --version` affiche au moins `0.88.1`, puis relancez `vuefi build`. Si vous utilisez une dépendance locale, mettez-la à jour et employez `npx vuefi` pour les deux commandes.
2. Recopiez **le dossier `dist/EFI` complet** sur votre clé de test, ou réécrivez la nouvelle image ISO. L’application et le pilote coopèrent pour la reprise. Le projet existant conserve son bouton **Scan**.
3. Vérifiez que le mode avion est désactivé et que le Wi-Fi est autorisé par le PC. Sous Linux, `vuefi network` affiche les [interrupteurs Wi-Fi](devices.md#avant-de-démarrer). Un état `unblocked` sous Linux ne garantit pas que la carte sera déverrouillée avant le lancement du système.
4. Démarrez sur la clé. Si `radio blocked` apparaît, vérifiez le commutateur radio du PC, puis choisissez **Scan**. Dans un nouveau projet Wi-Fi, **F4** fait la même chose. Certains raccourcis du clavier nécessitent le système d’exploitation. Essayez aussi un arrêt complet suivi d’un démarrage sur la clé.

En cas de blocage persistant, conservez le code complet, par exemple `9560 10 04000005 radio blocked`. Le premier nombre indique l’étape. Les huit chiffres suivants donnent la lecture du registre de contrôle de la carte à cet instant. Le pilote respecte le signal de blocage. Il ne modifie aucun réglage du BIOS. Un fichier `WIFI.CFG` ne peut pas lever ce blocage.

Après ce blocage, `wifi.needsAction` vaut vrai. VueFI suspend `autoReconnect` et les connexions implicites de `fetch`. Une fois la radio disponible, utilisez **Scan** puis **Join**, ou **F5** pour reprendre avec votre profil USB. Dans une application personnalisée, appelez `wifi.scan()` puis `wifi.connect(index, password)`, ou `wifi.reconnect()` pour relire le profil.

## Dans un projet existant

Pour une application interactive qui utilise `useNetwork()`, adaptez la section `network` de `vuefi.config.json`, puis recompilez.

```json
{
  "network": {
    "enabled": true,
    "preferredInterface": "wifi",
    "driver": "intel9560",
    "autoConnect": false,
    "autoReconnect": false,
    "timeout": 30000
  }
}
```

Reprenez les appels `scan()` et `connect()` du [composant Wi-Fi](../examples/wifi/App.vue). Après la détection, `wifi.wifiDriver` vaut `intel9560` ou `firmware`. La propriété `wifi.connected` indique si la pile réseau est prête. Retirez la seule propriété `driver` pour retrouver le comportement standard.

Pour une application qui se connecte au lancement, essayez `vuefi new client -t http-client --network intel9560`. Préparez le [profil privé](wifi.md#profil-facultatif-sur-une-clé-privée) sur une clé inscriptible. Conservez `"driver": "intel9560"` dans le JSON du projet. Ce profil est facultatif pour le modèle interactif, où **F5** lance sa lecture.

**Le fichier `EFI/WIFI.CFG` contient le mot de passe en clair.** Le build n’intègre jamais le profil dans l’ISO ou les exécutables. Ne partagez ni le profil ni une copie de la clé qui le contient.

## Lire les diagnostics

| Message ou symptôme | Vérification |
| --- | --- |
| `No UEFI Wi-Fi 2 driver` | Vérifiez la version de VueFI, le réglage `network.driver` et la date de la copie sur la clé. |
| `Cannot load EFI/IWM9560.EFI` ou `Missing EFI/IWM9.UC` | Reprenez le dossier EFI complet du même build. Le pilote charge le microcode sur le volume de l’application. |
| `Invalid Intel firmware EFI/IWM9.UC` | Remplacez le fichier par celui du build d’origine. |
| `Firmware blocked IWM9560.EFI` | La politique du firmware a refusé le pilote. Utilisez un environnement de test autorisant ces images. |
| `Intel 9560 A370/0034 rev 10 not found` | Le firmware n’expose pas cette fonction PCI exacte. Ce résultat est attendu dans une VM QEMU ordinaire. |
| `already in use` ou `9560 PCI power unavailable` | Le pilote refuse une prise de contrôle ou une sortie de veille risquée. Essayez un démarrage à froid et vérifiez les options radio du PC. |
| `9560 radio switch off` | Ancienne version. Recompilez l’application et le pilote, puis vérifiez la copie sur la clé. |
| `radio blocked` | La carte demande l’arrêt de la radio. Suivez les [étapes de reprise](#si-la-radio-est-bloquée). |
| `cannot read radio status` | Le registre ne fournit pas de lecture exploitable. Notez le code et essayez un démarrage à froid. |
| `cannot unload driver` ou `cannot release PCI device` | Le firmware n’a pas libéré le pilote ou la carte. Quittez l’application et redémarrez le PC. |
| `9560 PCI or DMA error` | Le firmware n’a pas permis les accès mémoire nécessaires. Notez le modèle et la version du firmware. |
| `9560 needs EFI RNG or RDRAND` | Le pilote ne dispose pas d’une source d’aléa pour WPA2. |
| `9560 WPA2 timed out` ou `9560 WPA2 negotiation failed` | Vérifiez le mode de sécurité et la saisie sur le clavier UEFI. Une erreur de négociation ne suffit pas à conclure que le mot de passe est faux. |

Un diagnostic du type `9560 21 00000004 …` donne d’abord l’étape en hexadécimal, puis un détail numérique. Conservez le message complet. Les étapes principales sont les suivantes.

| Code | Opération |
| --- | --- |
| `02`, `05` | Lecture du format du microcode, allocation des files DMA |
| `07`, `08` | Démarrage matériel et chargement du microcode d’initialisation |
| `10` à `12` | Lecture des paramètres non volatils et calibration |
| `20`, `21`, `22` | Redémarrage de la puce, microcode principal et mémoire de pagination |
| `23` à `25` | Antennes, données de calibration, files et configuration radio |
| `26`, `27` | Canaux autorisés, configuration du relevé et files d’émission |
| `64` | Initialisation terminée, fonctionnement courant |

Si le message se termine par `association`, le second code précise le dialogue avec le point d’accès. Les codes `00000002` et `00000004` correspondent à une absence de réponse, `00000003` et `00000005` à un refus. Ces étapes précèdent la négociation des clés WPA2. Les codes `00000009`, `0000000A` et `0000000B` désignent la préparation radio, l’envoi ou la configuration finale du contrôleur.

Pour signaler un problème, donnez la version de VueFI, les trois identifiants PCI, la version du firmware du PC, le titre de l’écran, le diagnostic et la dernière étape réussie. Masquez le nom des réseaux et les adresses. Ne transmettez aucun mot de passe.

## Architecture et validation reproductible

Le pilote peut réveiller une carte en veille PCI D3hot uniquement si la transition préserve sa configuration et qu’aucun réveil système n’est armé. Il restaure son état au déchargement. Voir les [états d’alimentation PCI](https://docs.kernel.org/power/pci.html).

Sur la série 9000, le bit 26 de `CSR_GP_CNTRL` permet au changement d’état radio de réveiller la liaison PCI. Le bit 27 indique l’état du commutateur et vaut zéro en cas de blocage. Le pilote suit la séquence de référence d’Intel pour le [réveil et la lecture du commutateur](https://github.com/torvalds/linux/blob/master/drivers/net/wireless/intel/iwlwifi/pcie/internal.h#L1038-L1075) et la [lecture des données de la carte avant la calibration](https://github.com/torvalds/linux/blob/master/drivers/net/wireless/intel/iwlwifi/mvm/fw.c#L690-L745).

VueFI confirme une ouverture par deux lectures successives et borne l’attente à 25 nouvelles tentatives par contrôle. En cas de blocage au démarrage, le pilote interrompt l’initialisation, libère la carte et termine la demande avec `EFI_NO_MEDIA` avant la publication du protocole réseau SNP. L’application copie le diagnostic avant de décharger sa propre image de pilote. Une nouvelle demande de relevé la recharge depuis le volume de démarrage. Les pilotes Wi-Fi fournis par le firmware restent sous le contrôle du firmware.

Le [pilote indépendant](../drivers/iwm9560/README.md) utilise PCI I/O pour acquérir le contrôleur et mapper les buffers DMA. Le microcode s’exécute sur la carte. Le code de la station et la machine d’état WPA2 s’exécutent dans le pilote. L’application utilise les protocoles UEFI Wi-Fi 2, Supplicant et Simple Network. La même pile IP traite ensuite DHCP, DNS et les appels `fetch`. Le pilote est optionnel afin de laisser les autres projets et matériels inchangés.

Depuis les sources de VueFI, lancez les tests avec les dépendances installées et [QEMU et OVMF](uefi.md) disponibles.

```sh
node test/intel9560.test.js
npm run test:network
```

Pour rejouer aussi la saisie manuelle dans le modèle Wi-Fi, lancez `node test/intel9560.qemu.js --starter`. Cet essai attend volontairement 33 secondes avant le clic sur **Join**. Il vérifie la mise à jour automatique du relevé, l’obtention d’une adresse et la réponse HTTPS après **F6**. Le modèle de test utilise une URL locale et une autorité de certification temporaire.

Le banc de test simule les registres PCI, les réponses du microcode, les notifications de la radio et les indicateurs de déchiffrement matériel. Il fait démarrer le véritable pilote EFI avec OVMF et vérifie l’obtention d’un bail DHCP dans les deux modes. Sur le réseau ouvert simulé, il vérifie une requête HTTPS en TLS 1.3 avec une autorité de test locale. Sur le réseau WPA2 simulé, il contrôle la négociation à partir de données fixes puis une requête HTTP. Les deux essais vérifient ensuite la libération de la carte et de la mémoire DMA. Les exécutables distribués ne contiennent ni le contrôleur simulé ni son générateur d’aléa de test. `vuefi dev` prévisualise l’interface et `vuefi run --network nat` propose un adaptateur Ethernet virtuel. Aucun de ces essais ne valide la partie radio physique.

Le scénario RF-kill simule un premier démarrage bloqué, vérifie que seuls les paramètres de la carte ont été lus et que les ressources ont été libérées, puis débloque la radio. Le second relevé doit permettre une connexion, un bail DHCP et une requête HTTPS durant le même démarrage UEFI.

Le fichier `EFI/IWMSRC.TGZ` contient les sources correspondantes du pilote et son script de compilation. Pour les licences et la provenance du microcode Intel, consultez [ORIGINS.md](../drivers/iwm9560/ORIGINS.md) et les notices sur la clé.
