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

## Depuis une clé de test

[Démarrez l’image](uefi.md) ou ouvrez **F6** puis **1** dans la galerie. Utilisez **←** et **→** pour parcourir les contrôleurs. L’identifiant se lit en hexadécimal, fabricant puis modèle. Le nom du pilote et son état indiquent l’étape atteinte. Une carte PCI visible peut être inutilisable par l’application. Une sortie à 48 000 Hz indique le format choisi, sans garantir qu’un haut-parleur soit relié.

![Diagnostic d’un contrôleur HDA et confirmation après deux exports sur un support de test OVMF](images/devices.png)

La ligne `Audio status` résume l’ouverture de la sortie. Les cartes conservent chacune leur [étape de détection](audio.md#comprendre-le-résultat-de-sound-check). Le rapport inclut aussi le [diagnostic USB audio](audio.md#casque-et-haut-parleurs-usb) si le pilote audio a interrogé les interfaces. Un transfert refusé ne compte pas comme une sortie utilisable.

Le [modèle](../examples/devices/App.vue) fonctionne sans écriture au démarrage. Pour conserver le résultat sur une **clé FAT de test inscriptible**, appuyez sur **F5** après insertion. **F6** fait défiler les volumes. Vérifiez le nom du support choisi. **F7** demande confirmation, un deuxième **F7** enregistre un fichier texte à sa racine. **F5** annule la confirmation. Le bouton reste désactivé sur un volume en lecture seule. La VM de `vuefi run` présente le support de démarrage en lecture seule.

Le fichier porte le premier nom libre entre `VUEFI001.TXT` et `VUEFI999.TXT`. Le pilote ne réutilise aucun fichier existant. En cas d’erreur d’écriture, le dernier fichier peut être incomplet. Le rapport contient la version UEFI, la résolution, les identifiants matériels et les résultats des pilotes. Il ne contient ni adresse MAC, ni nom de volume, ni secret réseau.

## Depuis un composant

- `const cards = uefi.devices` donne un instantané au démarrage. `cards.length` compte les contrôleurs PCI audio, multimédia et réseau reconnus par classe, jusqu’à 48. `uefi.devicesTruncated` signale un dépassement. La prévisualisation montre une fiche simulée.
- Chaque entrée expose `id`, `classId`, `type`, `driver`, `status`, `codec`, `state` (registre de présence HDA), `rate` en Hz, `pin`, `mixer` et `dac`. Les valeurs inconnues sont vides ou à zéro.
- `uefi.exportDiagnostics(index)` écrit immédiatement le rapport fixe sur le volume d’indice `index` dans [uefi.volumes](uefi.md#parcourir-le-volume). L’application demande confirmation avant cet appel. Le résultat est disponible dans `uefi.status`. Aucun chemin ni texte libre ne peut être transmis. L’aperçu n’écrit rien.
- L’inventaire ne charge pas de pilote du système hôte. Consultez le [guide des médias](media.md) pour les sorties prises en charge.
