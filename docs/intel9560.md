# Tester l’Intel Wireless-AC 9560 avant le démarrage du système

[Guide Wi-Fi](wifi.md) · [Services réseau](network.md) · [Démarrer sur clé USB](uefi.md)

Si votre application affiche `No UEFI Wi-Fi 2 driver`, vous pouvez essayer le pilote natif expérimental de VueFI sur une variante précise de l’Intel Wireless-AC 9560. Le pilote s’exécute dans les services de démarrage UEFI x64, sans Linux. **Le pilote qui reste dans les services de démarrage est testé en simulation.** La connexion sur le PH317-52 a été obtenue avec la station autonome décrite ci-dessous. Utilisez un support de test et un réseau de confiance.

**Acer Predator PH317-52 avec BIOS Insyde V1.26.** Si le pilote affiche `radio blocked after probe`, utilisez la [station autonome après le passage ACPI](acer9560.md). La commande `vuefi network --acer9560` produit une ISO de la station seule. Pour exécuter un composant avec `fetch`, utilisez `vuefi build --network acer9560` dans son projet. Les étapes ci-dessous concernent le pilote qui reste dans les services de démarrage.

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

3. Copiez **tout le dossier `dist/EFI` à la racine d’une clé de test FAT32 vide**. Vérifiez la présence de `EFI/BOOT/BOOTX64.EFI`, `EFI/IWM9560.EFI` et `EFI/IWM9.UC`. Gardez les notices et les sources avec les exécutables. Vous pouvez aussi écrire l’image hybride `dist/station.iso` avec un outil d’écriture d’image. Une simple copie du fichier ISO sur la clé ne la rend pas amorçable.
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

1. Recompilez le projet avec la version de VueFI qui contient le pilote souhaité. Pour tester une modification depuis le dépôt, utilisez `node bin/vuefi.js build /chemin/vers/station` à la racine du dépôt. La commande globale peut pointer vers une version différente.
2. Recopiez **le dossier `dist/EFI` complet** sur votre clé de test, ou réécrivez la nouvelle image ISO. L’application et le pilote coopèrent pour la reprise. Le projet existant conserve son bouton **Scan**.
3. Vérifiez que le mode avion est désactivé et que le Wi-Fi est autorisé par le PC. Sous Linux, `vuefi network` affiche les [interrupteurs Wi-Fi](devices.md#avant-de-démarrer). Un état `unblocked` sous Linux ne garantit pas que la carte sera déverrouillée avant le lancement du système.
4. Démarrez sur la clé. Si `radio blocked` apparaît, vérifiez le commutateur radio du PC, puis choisissez **Scan**. Dans un nouveau projet Wi-Fi, **F4** fait la même chose. Certains raccourcis du clavier nécessitent le système d’exploitation. Essayez aussi un arrêt complet suivi d’un démarrage sur la clé.

En cas de blocage persistant, conservez le code complet. Voici le résultat observé sur un Acer Predator PH317-52 avant l’ajout de la [demande de contrôle PCI après identification](https://github.com/gregkh/linux/blob/v7.3.10/drivers/net/wireless/intel/iwlwifi/pcie/gen1_2/trans.c#L4365-L4368). Le pilote vérifie désormais trois fois le contrôle du périphérique avant la première réinitialisation. Cette séquence ne garantit pas l’autorisation radio. Son effet sur ce PC reste à mesurer.

```text
9560 13 04040000 radio blocked after probe rev 0312 CRF 00002816 RF 00105110
```

À l’étape `13`, le pilote a lu les paramètres d’usine, arrêté INIT et attendu jusqu’à trois secondes une autorisation radio stable. Dans `04040000`, les bits 0 et 2 du [registre de contrôle Intel](https://github.com/gregkh/linux/blob/v7.3.10/drivers/net/wireless/intel/iwlwifi/iwl-csr.h#L248-L297) sont revenus à zéro au repos. Le bit 27 reste à zéro, ce que [le pilote Linux](https://github.com/gregkh/linux/blob/v7.3.10/drivers/net/wireless/intel/iwlwifi/pcie/gen1_2/internal.h#L1148-L1159) interprète aussi comme un blocage. Sur ce PC, les révisions `rev`, `CRF` et `RF` correspondent à celles de Linux, où le Wi-Fi fonctionne. Les essais ACPI ci-dessous ont permis d’isoler une condition de déblocage sur ce modèle.

### À quel moment la radio change-t-elle d’état sur le PH317-52 ?

Les numéros du relevé de démarrage ci-dessous indiquent l’ordre des mesures. Le code `13` du pilote VueFI désigne une autre étape.

| Relevé du démarrage mesuré | Registre Intel | Permission |
| --- | --- | --- |
| 01 à 03, avant et après la sortie des services de démarrage | `00040000` | Bloquée |
| 08 à 11, demande puis confirmation du mode ACPI | `00040000` | Bloquée |
| 12, avant les initialisations qui précèdent le démarrage des autres cœurs | `00040000` | Bloquée |
| 13, juste avant le chargement des tables AML, à 80,896 ms | `08040000` | Autorisée |
| 14 à 30, dont les méthodes ACPI et le contrôleur embarqué | `08040000` | Autorisée |

Seul le bit 27 change entre les relevés 12 et 13. Le temps affiché est celui du premier relevé positif depuis le début de l’horloge du noyau. La mesure ne donne ni l’instant exact de la transition, ni sa cause. L’intervalle couvre le [démarrage des autres cœurs et les premiers appels d’initialisation](https://github.com/gregkh/linux/blob/v7.3.10/init/main.c) jusqu’à [acpi_load_tables](https://github.com/gregkh/linux/blob/v7.3.10/drivers/acpi/bus.c). Le système de mesure fonctionnait sans pile réseau et sans pilote Intel Wi-Fi ou Acer WMI. Les méthodes AML du PC intervenaient plus tard. Une réaction différée du firmware à la [transition ACPI](https://uefi.org/specs/ACPI/6.5/16_Waking_and_Sleeping.html) reste possible.

VueFI garde les services de démarrage actifs. Quand le premier scan est lancé au niveau application, le pilote rend la main aux [notifications UEFI](https://uefi.org/specs/UEFI/2.10/07_Services_Boot_Services.html) pendant les pauses de 10 ms entre les lectures au repos. Il refuse les requêtes concurrentes et vérifie deux fois le signal avant la reprise. Le pilote ne demande aucun changement de mode ACPI et ne force aucune autorisation. Sur le PH317-52, l’essai suivant a donné `Début 0 · Pause 0 · MP 0 · Après 0` puis `9560 13 04040000`. L’exécution d’une tâche sur les autres cœurs par le firmware et la correction des notifications n’ont pas suffi à ouvrir la radio lors des relevés. La photo montre le suivi encore en cours.

### Isoler le passage en mode ACPI

Le dépôt contient un outil autonome dans `tools/acer9560` pour le PH317-52 avec BIOS Insyde V1.26. Depuis la racine du dépôt, après `npm ci`, lancer `node tools/acer9560/build.mjs` avec Clang et lld-link. Lire `tools/acer9560/README.md` avant tout démarrage. L’image expérimentale permet de comparer un témoin sans commande et deux demandes de changement de mode décalées dans le temps. Elle quitte les services de démarrage après confirmation et demande l’arrêt du PC 60 secondes après le résultat. Elle ne contient ni système d’exploitation ni pilote Wi-Fi. Le pilote de la station habituelle ne lance jamais cet essai.

**Résultats sur le PH317-52.** Sans commande (F3), le registre est resté à `00040000` pendant cinq secondes. Avec la demande ACPI à 2 s (F2) puis à 8 s (F4), la première lecture autorisée (`08040000`) s’est déplacée de 2,014565 s à 8,007586 s. Dans les deux essais, la radio était encore bloquée à la première confirmation du mode ACPI. Le premier ON a été observé 10,094 ms plus tard en F2 et 1,009 ms plus tard en F4. Ces [trois relevés](../tools/acer9560/README.md#mesures-physiques-sur-le-ph317-52) indiquent que le passage ACPI déclenche l’autorisation sur cet Acer sans Linux ni pilote Intel. Le délai varie et impose de vérifier le registre après confirmation du mode.

Cette autorisation intervient après `ExitBootServices()`. À ce stade, le pilote VueFI habituel ne peut plus utiliser le protocole PCI I/O de l’UEFI pour gérer les registres et la mémoire DMA. La [station autonome de VueFI](acer9560.md) dispose maintenant de son propre accès PCI, de mémoire DMA et d’une boucle de traitement locale après le transfert. La station PCI 2 a obtenu une adresse IP sur la carte physique après correction du [traitement des capacités PCI](acer9560.md#diagnostic-pci). Le lanceur Vue ne peut pas récupérer la connexion après la fin des services de démarrage.

Dans les anciens essais du pilote classique, la recherche des réseaux n’a pas commencé et aucun mot de passe n’a été utilisé. Tant que le signal reste bloqué, répéter **F4** ou changer de profil ne permet pas de se connecter. Le pilote respecte le signal matériel et ne modifie aucun réglage du BIOS.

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

Pour une application qui se connecte au lancement, essayez `vuefi new client -t http-client --network intel9560`. Dans le projet, lancez `vuefi wifi`, renseignez `.env` puis lancez `vuefi build`. La commande garde `"driver": "intel9560"` dans le JSON du projet. Démarrez `dist/private/client.iso`. Le [profil privé](wifi.md) est facultatif pour le modèle interactif, où **F5** lance sa lecture.

**Le mot de passe est lisible en clair dans l’ISO privée et sur la clé créée avec cette image.** Pour partager l’application, lancez `vuefi build --public` et utilisez uniquement `dist/client.iso`.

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
| `9560 00 00000007 PCI setup failed` sur la station PH317-52 | Utilisez l’image **PCI 2**. Elle préserve le pointeur PCIe et affiche les [lectures PCI de la station](acer9560.md#diagnostic-pci). |
| `9560 06` ou `9560 07` avec `PCI ownership unavailable` | Échec de la prise de contrôle du périphérique lors de son identification ou du démarrage matériel. Le pilote s’arrête avant le chargement du microcode sur la carte. |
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
| `06`, `07`, `08` | Identification de la puce, démarrage matériel et chargement du microcode d’initialisation |
| `10` à `12` | Lecture des paramètres non volatils et calibration |
| `13` | Arrêt du premier microcode INIT et observation du signal radio au repos |
| `14` | Nouvelle initialisation après levée du blocage |
| `20`, `21`, `22` | Redémarrage de la puce, microcode principal et mémoire de pagination |
| `23` à `25` | Antennes, données de calibration, files et configuration radio |
| `26`, `27` | Canaux autorisés, configuration du relevé et files d’émission |
| `64` | Initialisation terminée, fonctionnement courant |

Si le message se termine par `association`, le second code précise le dialogue avec le point d’accès. Les codes `00000002` et `00000004` correspondent à une absence de réponse, `00000003` et `00000005` à un refus. Ces étapes précèdent la négociation des clés WPA2. Les codes `00000009`, `0000000A` et `0000000B` désignent la préparation radio, l’envoi ou la configuration finale du contrôleur.

Pour signaler un problème, donnez la version de VueFI, les trois identifiants PCI, la version du firmware du PC, le titre de l’écran, le diagnostic et la dernière étape réussie. Masquez le nom des réseaux et les adresses. Ne transmettez aucun mot de passe.

## Architecture et validation reproductible

Le pilote peut réveiller une carte en veille PCI D3hot uniquement si la transition préserve sa configuration et qu’aucun réveil système n’est armé. Il restaure son état au déchargement. Voir les [états d’alimentation PCI](https://docs.kernel.org/power/pci.html).

Sur la série 9000, le bit 26 de `CSR_GP_CNTRL` permet au changement d’état radio de réveiller la liaison PCI. Le bit 27 indique l’état du commutateur et vaut zéro en cas de blocage. Le pilote suit la séquence de référence d’Intel pour le [réveil et la lecture du commutateur](https://github.com/torvalds/linux/blob/master/drivers/net/wireless/intel/iwlwifi/pcie/internal.h#L1038-L1075) et la [lecture des données de la carte avant la calibration](https://github.com/torvalds/linux/blob/master/drivers/net/wireless/intel/iwlwifi/mvm/fw.c#L690-L745).

La comparaison avec [Linux 7.3.10](https://github.com/gregkh/linux/tree/v7.3.10/drivers/net/wireless/intel/iwlwifi) porte sur le chemin intégré de la série 9000. Le pilote conserve la politique PCIe du firmware, reprend le contrôle après chaque réinitialisation qui précède un redémarrage du matériel et signale `OS_ALIVE` avant la gestion de l’alimentation. La révision `0x312` fournit directement la valeur `2` pour les quatre bits de révision du registre de configuration. Le pilote vérifie les chaînes d’antennes autorisées à la fois par le microcode et les paramètres d’usine.

Quand le signal reste bloqué après la lecture des paramètres d’usine, VueFI arrête le premier microcode INIT avant la calibration. Le pilote réarme la détection du commutateur et interroge le registre de la carte au repos pendant trois secondes au maximum. Une ouverture confirmée par deux lectures permet de charger une seule fois un nouvel INIT en conservant les paramètres déjà validés. Si le signal se referme, le pilote arrête la tentative. Les autres contrôles sont limités à 25 nouvelles lectures espacées de 10 ms. Les lectures invalides interrompent l’initialisation.

En cas de blocage persistant, le pilote libère la carte et termine la demande avec `EFI_NO_MEDIA` avant la publication du protocole réseau SNP. L’application copie le diagnostic avant de décharger sa propre image de pilote. Une nouvelle demande de relevé la recharge depuis le volume de démarrage. Les pilotes Wi-Fi fournis par le firmware restent sous le contrôle du firmware.

Le [pilote indépendant](../drivers/iwm9560/README.md) utilise PCI I/O pour acquérir le contrôleur et mapper les buffers DMA. Le microcode s’exécute sur la carte. Le code de la station et la machine d’état WPA2 s’exécutent dans le pilote. L’application utilise les protocoles UEFI Wi-Fi 2, Supplicant et Simple Network. La même pile IP traite ensuite DHCP, DNS et les appels `fetch`. Le pilote est optionnel afin de laisser les autres projets et matériels inchangés.

Depuis les sources de VueFI, lancez les tests avec les dépendances installées et [QEMU et OVMF](uefi.md) disponibles.

```sh
node test/intel9560.test.js
npm run test:network
```

Pour rejouer aussi la saisie manuelle dans le modèle Wi-Fi, lancez `node test/intel9560.qemu.js --starter`. Cet essai attend volontairement 33 secondes avant le clic sur **Join**. Il vérifie la mise à jour automatique du relevé, l’obtention d’une adresse et la réponse HTTPS après **F6**. Le modèle de test utilise une URL locale et une autorité de certification temporaire.

Le banc de test simule les registres PCI, les réponses du microcode, les notifications de la radio et les indicateurs de déchiffrement matériel. Il fait démarrer le véritable pilote EFI avec OVMF et vérifie l’obtention d’un bail DHCP dans les deux modes. Sur le réseau ouvert simulé, il vérifie une requête HTTPS en TLS 1.3 avec une autorité de test locale. Sur le réseau WPA2 simulé, il contrôle la négociation à partir de données fixes puis une requête HTTP. Les deux essais vérifient ensuite la libération de la carte et de la mémoire DMA. Les exécutables distribués ne contiennent ni le contrôleur simulé ni son générateur d’aléa de test. `vuefi dev` prévisualise l’interface et `vuefi run --network nat` propose un adaptateur Ethernet virtuel. Aucun de ces essais ne valide la partie radio physique.

Deux scénarios RF-kill couvrent la reprise. Dans le premier, la radio reste bloquée pendant toute la tentative, les ressources sont libérées et un second relevé manuel permet de se connecter. Dans le second, seule une notification OVMF au niveau `TPL_CALLBACK` peut changer le signal simulé après l’arrêt du premier INIT. La carte doit alors charger un nouvel INIT sans relire les paramètres d’usine, puis effectuer le relevé, obtenir un bail DHCP et terminer une requête HTTPS sans intervention supplémentaire. Les tests natifs vérifient aussi le refus des appels concurrents, le maintien du niveau de priorité de l’appelant, un blocage qui revient avant la calibration, les lectures invalides et les refus de prise de contrôle du périphérique.

Le fichier `EFI/IWMSRC.TGZ` contient les sources correspondantes du pilote et son script de compilation. Pour les licences et la provenance du microcode Intel, consultez [ORIGINS.md](../drivers/iwm9560/ORIGINS.md) et les notices sur la clé.
