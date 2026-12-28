# Identifier la carte détectée au démarrage

Le son fonctionne sous Linux mais l’application indique **Unavailable** ? Relevez les identifiants dans les deux environnements pour savoir où chercher.

## Avant de démarrer

```sh
vuefi devices
vuefi audio
vuefi network
vuefi new hardware -t devices
cd hardware
npx vuefi build
```

Sous Linux, ces commandes d’inspection lisent les classes et identifiants PCI, les pilotes associés et, pour l’audio, les codecs HDA d’ALSA et les interfaces de contrôle audio USB. Aucun privilège spécial n’est nécessaire. Selon les droits, certains éléments peuvent manquer. Le pilote Linux reste sur le PC hôte.

`vuefi network` lit aussi les indicateurs Wi-Fi disponibles dans `/sys/class/rfkill`, sans modifier leur état. Une ligne peut correspondre à un commutateur du portable ou à une interface radio. `hardware blocked` signale un blocage matériel et `software blocked` un blocage logiciel. Une valeur illisible apparaît comme `unknown`. Ces informations décrivent Linux au moment de la commande. Le firmware peut présenter un état différent au prochain démarrage. Voir [rfkill sous Linux](https://docs.kernel.org/driver-api/rfkill.html) et le [diagnostic Intel 9560](intel9560.md#si-la-radio-est-bloquée).

## Depuis une clé de test

[Démarrez l’image](uefi.md) ou ouvrez **F6** puis **1** dans la galerie. Utilisez **←** et **→** pour parcourir les contrôleurs. L’identifiant se lit en hexadécimal, fabricant puis modèle. Le nom du pilote et son état indiquent l’étape atteinte. Une carte PCI visible peut être inutilisable par l’application. Une sortie à 48 000 Hz indique le format choisi, sans garantir qu’un haut-parleur soit relié.

![Diagnostic d’un contrôleur HDA et confirmation après deux exports sur un support de test OVMF](images/devices.png)

La ligne `Audio status` résume l’ouverture de la sortie. Les cartes conservent chacune leur [étape de détection](audio.md#comprendre-le-résultat-de-sound-check). Le rapport inclut aussi le [diagnostic USB audio](audio.md#casque-et-haut-parleurs-usb) si le pilote audio a interrogé les interfaces. Un transfert refusé ne compte pas comme une sortie utilisable.

Si `vuefi network` repère le contrôleur Intel `8086:A370`, la commande affiche aussi le sous-système et la révision. La recommandation `--network intel9560` apparaît seulement pour `8086:0034`, révision `10`. Cette correspondance identifie une cible [expérimentale](intel9560.md). L’inspection sous Linux ne peut pas tester la radio avant le démarrage.

Pour cette carte en `00:14.3`, VueFI compare aussi les noms de fabricant, modèle, carte mère et version du BIOS fournis par `/sys/class/dmi/id`. En présence de l’Acer Predator PH317-52, carte mère CFL Sienna_CFS et BIOS Insyde V1.26, il propose la [station autonome](acer9560.md) avec `vuefi network --acer9560`. La détection ne lit pas les numéros de série. Elle ne modifie aucun registre et n’active pas le mode ACPI.

### Le firmware voit-il mon réseau ?

Au démarrage, l’application relève les protocoles disponibles. Appuyez sur **F8** pour demander au firmware de lier ses pilotes aux contrôleurs réseau PCI, puis relire les cinq indicateurs. Cela peut prendre quelques secondes. L’application n’essaie ni de rejoindre un réseau, ni de lire un profil, ni d’appeler un site. Un deuxième appui sur F8 permet de refaire le relevé.

| Indicateur | Ce que signifie « yes » | Étape suivante |
| --- | --- | --- |
| SNP | Une interface UEFI Simple Network existe | Lancez [Network](network.md) pour tester Ethernet et DHCP |
| MNP | Un service Managed Network peut fournir un canal de paquets | VueFI essaie ce canal quand SNP est disponible |
| Wi-Fi 2 | Le firmware propose l’interface de gestion de la radio | Essayez [Scan](wifi.md) |
| Auth | Un service d’authentification Wi-Fi (Supplicant) existe | Une connexion protégée exige aussi un pilote radio compatible |
| Audio I/O | Un fournisseur du protocole audio est installé | Essayez [Sound check](audio.md) même si cet indicateur vaut « no » car VueFI possède aussi des pilotes directs |

Ces indicateurs concernent toute la machine. Plusieurs services peuvent appartenir à des cartes différentes. Pour une carte réseau, le champ « Not queried » indique que la fiche PCI ne teste pas sa liaison. Sur un PC sans SNP ni Wi-Fi 2, essayez [le partage USB RNDIS](network.md#adaptateur-usb-rndis), qui dispose d’un pilote séparé. Le résultat d’un test de connexion ou de lecture reste nécessaire.

## Enregistrer le diagnostic

Le [modèle](../examples/devices/App.vue) fonctionne sans écriture au démarrage. Pour conserver le résultat sur une **clé FAT de test inscriptible**, appuyez sur **F5** après insertion. **F6** fait défiler les volumes. Vérifiez le nom du support choisi. **F7** demande confirmation, un deuxième **F7** enregistre un fichier texte à sa racine. **F5** et **F8** annulent la confirmation. Le bouton reste désactivé sur un volume en lecture seule. La VM de `vuefi run` présente le support de démarrage en lecture seule.

Le fichier porte le premier nom libre entre `VUEFI001.TXT` et `VUEFI999.TXT`. Le pilote ne réutilise aucun fichier existant. En cas d’erreur d’écriture, le dernier fichier peut être incomplet. Le rapport contient la version UEFI, la résolution, les identifiants matériels et les résultats des pilotes. Il ne contient ni adresse MAC, ni nom de volume, ni secret réseau.

## Depuis un composant

- `const drivers = uefi.drivers` donne accès aux booléens `snp`, `managedNetwork`, `wifi`, `supplicant` et `audioIo`. L’aperçu les laisse à faux.
- `uefi.detectNetworkDrivers()` déclenche la détection proposée par F8. Cette commande utilise les [services du firmware](https://uefi.org/specs/UEFI/2.10/07_Services_Boot_Services.html) et met à jour `uefi.status`. Ces deux API fonctionnent sans compiler la pile IP. L’export actualise les indicateurs sans relancer la recherche des pilotes.
- `const cards = uefi.devices` donne un instantané au démarrage. `cards.length` compte les contrôleurs PCI audio, multimédia et réseau reconnus par classe, jusqu’à 48. `uefi.devicesTruncated` signale un dépassement. La prévisualisation montre une fiche simulée.
- Chaque entrée expose `id`, `classId`, `type`, `driver`, `status`, `codec`, `state` (registre de présence HDA), `rate` en Hz, `pin`, `mixer` et `dac`. Les valeurs inconnues sont vides ou à zéro.
- `uefi.exportDiagnostics(index)` écrit immédiatement le rapport fixe sur le volume d’indice `index` dans [uefi.volumes](uefi.md#parcourir-le-volume). L’application demande confirmation avant cet appel. Le résultat est disponible dans `uefi.status`. Aucun chemin ni texte libre ne peut être transmis. L’aperçu n’écrit rien.
- L’inventaire ne charge pas de pilote du système hôte. Consultez le [guide des médias](media.md) pour les sorties prises en charge.
