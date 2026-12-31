# Tester sur un firmware et utiliser ses services

[Guide de démarrage](guide.md) · [Langage](syntax.md) · [Exemples](examples.md)

## Choisir un environnement

| | `vuefi dev` | `vuefi run` | Firmware physique |
| --- | --- | --- | --- |
| Code | Rendu et logique compilés en WebAssembly | EFI x86-64 | Le même EFI x86-64 |
| Écran | Canvas du navigateur | Sortie graphique OVMF | Protocole graphique de la machine |
| Fichiers | Deux volumes fictifs | Partition EFI de l’ISO et systèmes de fichiers associés | Volumes exposés par le firmware |
| Horloge | Date locale du navigateur | Horloge de la machine virtuelle | Heure communiquée par le firmware |
| Lanceur | Message d’information | Chargement des EFI enfants | Selon la politique du firmware |
| Validation | Testé | Testé avec QEMU et OVMF | À valider sur chaque machine |

Le Wi-Fi de la machine hôte ne passe pas dans la VM. Avec `--network nat`, QEMU expose une liaison Ethernet. Le banc de test du [pilote Intel 9560](intel9560.md) simule séparément une fonction PCI et les réponses de la carte. Une image destinée au PC ne contient pas ce matériel de test.

## Démarrer en machine virtuelle

**QEMU** émule le matériel. **OVMF** est le firmware UEFI qui le démarre. Seule la commande `run` et la suite de tests firmware nécessitent ces deux outils. VueFI utilise l’émulation logicielle TCG, sans KVM obligatoire ni disque du poste de travail.

Sur Debian ou Ubuntu, installez les paquets depuis votre gestionnaire habituel.

```sh
sudo apt install qemu-system-x86 ovmf
npx vuefi doctor
npx vuefi run
```

Sur Arch Linux, les paquets `qemu-desktop` et `edk2-ovmf` fournissent un environnement graphique et les images de firmware. Sur un autre système, fournissez un exécutable QEMU x86-64 et une image OVMF x64. La commande `doctor` indique les chemins détectés. L’usage d’un écran graphique est nécessaire pour `run`, la suite `test:uefi` fonctionne sans interface graphique.

Si les fichiers sont ailleurs, adaptez les chemins aux fichiers réellement installés. Avec une image complète, `VUEFI_OVMF` suffit.

```sh
VUEFI_OVMF=/usr/share/OVMF/x64/OVMF.4m.fd npx vuefi run
```

Avec des images séparées, utilisez la paire CODE et VARS d’une même distribution et d’une même variante. VueFI copie VARS dans un dossier temporaire avant le démarrage.

```sh
VUEFI_OVMF=/usr/share/OVMF/OVMF_CODE_4M.fd \
VUEFI_VARS=/usr/share/OVMF/OVMF_VARS_4M.fd \
VUEFI_QEMU=qemu-system-x86_64 \
npx vuefi run
```

La VM dispose de 256 Mio de RAM, d’une carte graphique virtuelle, d’un clavier et d’une tablette USB virtuelle. La carte réseau est désactivée par défaut. Utilisez `vuefi run --network nat` pour activer le [réseau](network.md). La [tablette de QEMU](https://www.qemu.org/docs/master/system/qemu-manpage.html) transmet les coordonnées absolues de la souris. Aucun matériel supplémentaire à acheter. Cliquez dans la fenêtre pour lui donner le focus. Échap quitte l’application et rend la main au firmware ou au programme parent. Fermez la fenêtre QEMU pour terminer la session. Si QEMU capture le pointeur, utilisez le raccourci de libération indiqué par son interface.

Chaque variante de `vuefi run` recompile le projet en mode développement et présente un seul support en lecture seule à la VM. Pour tester la production, démarrez directement l’ISO de `vuefi build` dans votre machine virtuelle.

| Commande | Support présenté au firmware |
| --- | --- |
| `npx vuefi run` ou `npx vuefi run --media usb` | `dist/dev/<projet>.iso` comme clé USB virtuelle. Le firmware cherche la partition EFI. |
| `npx vuefi run --media cdrom` | La même image comme disque optique. Le firmware utilise le catalogue El Torito. |
| `npx vuefi run --media folder` | Tout le dossier `dist/dev/` comme volume FAT, y compris les fichiers ajoutés à la main et toute ISO privée de développement précédente. Pour isoler le profil Wi-Fi, utilisez `--media usb` ou `--media cdrom`. |

Pour tester d’un coup l’image, la sortie sonore et les événements d’entrée en mode UEFI, construisez la [mire autonome](testcard.md). Cette application indique le contrôleur détecté et les coordonnées remontées par le pilote.

## Souris et pavé tactile

Le pointeur apparaît au premier mouvement ou clic. La flèche devient une main au-dessus d’une commande et un curseur de texte dans un champ. L’appui gauche déclenche une seule activation, même si vous déplacez ensuite la souris sans relâcher le bouton. La molette fait défiler les vues plus hautes que l’écran quand le périphérique fournit cet axe.

Depuis la version 0.3.0, les petits déplacements relatifs permettent de viser au pixel près. Les mouvements plus amples sont accélérés selon les dimensions de l’écran. Sous QEMU avec un pilote de test, une même série de 16 déplacements de 8 unités a parcouru 256 pixels en 1280 × 800, 384 en 1920 × 1080 et 512 en 2560 × 1600. Le résultat sur PC dépend aussi du capteur et de la fréquence des données fournies par le firmware.

Les tablettes USB virtuelles transmettent une position absolue. Le pointeur atteint donc la position indiquée par la machine hôte sans accélération supplémentaire. Dans `vuefi dev`, le navigateur garde la sensibilité de votre bureau.

Pour un test rapide, ouvrez le compteur et cliquez deux fois sur **+ Add one**, puis une fois sur **− Subtract**. Le résultat doit être `1`. Si vous venez de mettre VueFI à jour, vérifiez `npx vuefi --version` et relancez `npx vuefi build`. Chaque EFI contient sa propre version du pilote. Remplacez aussi les anciennes copies sur les supports de test.

### VirtualBox

Pour lire un clip avec sa bande-son, choisissez **Intel HD Audio** ou **ICH AC97** et activez la sortie audio. Lisez le [guide des médias](media.md) pour les contrôles et la compatibilité des PC physiques.

1. Éteignez la VM de test, puis ouvrez sa configuration. Utilisez une machine x86-64.
2. Sous **Système → Carte mère**, activez **EFI** et choisissez **Tablette USB** comme périphérique de pointage.
3. Sous **USB**, activez le contrôleur **USB 3.0 (xHCI)**. La tablette est virtuelle. Laissez votre souris physique connectée à l’hôte, sans filtre USB.
4. Sous **Stockage**, insérez `dist/<projet>.iso` dans le lecteur optique et démarrez la VM. Après une recompilation, éjectez puis réinsérez l’ISO si VirtualBox garde la version précédente.

Avec ces réglages, nous avons testé la saisie, le survol et le clic dans le modèle `minimal` sous VirtualBox 7.2 à 1024 × 768. Sur la configuration testée, le firmware n’exposait pas la tablette avec les contrôleurs OHCI et EHCI. Le message *No bootable medium found* en mode BIOS invite à vérifier l’option EFI. Voir les [paramètres de la carte mère dans le manuel VirtualBox](https://docs.oracle.com/en/virtualization/virtualbox/7.2/user/working-with-vms.html).

Les [réglages de sensibilité, le clavier étendu et le tactile](input.md) sont accessibles depuis les composants.

### PC physique

Branchez de préférence une souris USB filaire directement sur le PC avant le démarrage. VueFI lit les protocoles UEFI **Simple Pointer** et **Absolute Pointer**. En leur absence sur une interface, il peut lire les rapports d’une souris USB HID compatible si le firmware donne accès à cette interface. Il détecte aussi les nouveaux périphériques signalés par le firmware pendant l’exécution.

Le pilote tactile de votre système habituel ne tourne pas à ce stade. Un pavé tactile I²C, une souris Bluetooth ou un périphérique PS/2 dépend d’un pilote fourni par le firmware. Les gestes multipoints et les rapports propriétaires ne sont pas pris en charge. La présence de `uefi.pointer` seule ne permet pas de confirmer le fonctionnement de la souris. En cas de doute, essayez Tab, les flèches et Entrée.

## Démarrer sur une clé USB

Utilisez un PC de test avec un firmware **UEFI x86-64**, une console d’entrée et le [Graphics Output Protocol](https://uefi.org/specs/UEFI/2.11/12_Protocols_Console_Support.html). La cible exclut le BIOS classique, l’UEFI 32 bits et ARM64. Les deux modes d’amorçage ont été testés sous QEMU et OVMF. La compatibilité avec un PC physique dépend de son firmware.

1. Dans le dossier de l’application, lancez `npx vuefi build`. Relevez le nom de l’image à la fin du build. Par défaut, il s’agit de `dist/<projet>.iso`. Si vous avez préparé un [profil Wi-Fi](wifi.md), utilisez `private/<projet>.iso` dans le dossier de votre cible. **Le mot de passe est lisible en clair dans l’image privée et sur le support.** L’image contient le programme principal et ses applications secondaires.
2. **L’écriture de l’image efface le contenu de la clé.** Sauvegardez vos fichiers. Vérifiez le nom du périphérique, sa capacité et sa connexion USB. Si le choix est ambigu, arrêtez-vous et débranchez les autres supports amovibles.
3. Écrivez l’image sur le périphérique USB entier. Sous Linux, ouvrez **Disques** (GNOME), sélectionnez la clé dans la colonne de gauche, puis ouvrez le menu **⋮** de la fenêtre et choisissez **Restaurer l’image disque…**. Sélectionnez l’ISO indiquée par le build, vérifiez une dernière fois la destination puis confirmez. Voir le [guide illustré pour Disques](https://ubuntu.com/os/docs/latest/tutorial/try-ubuntu-desktop/). Avec un autre outil, choisissez l’écriture brute (« DD ») s’il propose plusieurs modes. Une simple copie du fichier `.iso` ne crée pas la partition de démarrage.
4. Attendez la fin de l’écriture, éjectez la clé proprement et branchez-la directement sur le PC éteint. Au démarrage, ouvrez le menu de démarrage ponctuel du constructeur et choisissez l’entrée UEFI de la clé. L’ordre de démarrage permanent peut rester inchangé.
5. Pour revenir au système habituel, quittez avec Échap. Retirez la clé une fois la machine arrêtée puis rallumez-la.

Une petite application produit une ISO de 10 Mio. Après écriture, l’espace restant de la clé est normalement non alloué. Une partition système EFI peut rester invisible dans le gestionnaire de fichiers. Si le système propose un formatage, annulez-le pour conserver l’image.

### Si la clé ne figure pas dans le menu

- **Aucun périphérique USB détecté.** Essayez un autre port physique, sans concentrateur, puis un démarrage à froid avec la clé déjà branchée. Vérifiez dans le manuel du constructeur que le démarrage USB en mode UEFI est pris en charge et autorisé.
- **Clé détectée mais absente des choix UEFI.** Vérifiez comment l’image a été écrite. Si le firmware propose « Boot from file », sélectionnez le volume de la clé et ouvrez [`\EFI\BOOT\BOOTX64.EFI`](https://uefi.org/specs/UEFI/2.11/03_Boot_Manager.html). Autre possibilité sur une clé de test vide déjà préparée en FAT32, copiez le dossier `dist/EFI` à sa racine en conservant tous les fichiers enfants. Cette méthode utilise les fichiers natifs à la place de l’ISO.
- **Message de refus ou de signature.** Les exécutables VueFI sont non signés, y compris dans l’ISO. Un firmware exigeant une signature de confiance peut les refuser. Respectez sa [politique de démarrage sécurisé](https://uefi.org/specs/UEFI/2.11/32_Secure_Boot_and_Driver_Signing.html). Si la machine n’autorise pas votre image, utilisez QEMU ou une machine de test adaptée.

Le build crée des fichiers dans le projet. Il ne formate aucune clé et ne modifie aucun réglage UEFI.

## Services accessibles depuis le composant

`uefi` est un objet intégré au compilateur. Les propriétés suivantes sont en lecture seule.

| Expression | Type | Source et signification |
| --- | --- | --- |
| `uefi.vendor` | chaîne | Fournisseur indiqué par la table système, par exemple EDK II. |
| `uefi.version` | chaîne | Révision de la spécification déclarée par la table, par exemple `2.70`. |
| `uefi.width`, `uefi.height` | entiers | Dimensions du mode graphique actif en pixels. |
| `uefi.memory` | entier | Somme en Mio des pages `EfiConventionalMemory` dans la carte mémoire au lancement, après allocation du tampon d’écran. `-1` en cas d’échec. La RAM installée peut être supérieure. |
| `uefi.pointer` | booléen | Une interface de pointage est exposée. Un firmware peut exposer un relais sans souris connectée. |
| `uefi.clock`, `uefi.date` | chaînes | Heure `HH:MM:SS` et date `AAAA-MM-JJ` lues par `GetTime`. Aucune conversion de fuseau. L’heure de secours est `--:--:--`. |
| `uefi.path` | chaîne | Répertoire courant. Le chemin des autres volumes inclut leur préfixe, par exemple `FS1:\Photos`. |
| `uefi.volume` | entier | Indice courant dans la liste des volumes. |
| `uefi.volumes` | liste | Volumes accessibles au moment de la détection. |
| `uefi.filePage`, `uefi.moreFiles` | entier, booléen | Numéro du lot courant à partir de zéro, et présence du suivant. |
| `uefi.files` | liste | Entrées du répertoire. Chaque entrée expose `name`, `path`, `directory`, `size` (octets, −1 au-delà de 2 Gio moins un octet) et `sizeMiB` (Mio entiers). |
| `uefi.status` | chaîne | État du dernier accès au répertoire ou lancement d’image. En production, une tâche asynchrone dont l’erreur n’est pas interceptée y laisse aussi son message. |

Utilisez `onTick(nomDeFonction)` pour recevoir une impulsion environ chaque seconde. Le rappel ne prend aucun paramètre. Le moteur redessine aussi la vue pendant les animations et la lecture multimédia. La cadence est indicative, notamment quand le firmware attend un périphérique ou exécute une autre application.

```vue
<script setup>
const elapsed = ref(0)
function tick() {
  elapsed.value++
}
onTick(tick)
</script>

<template>
  <main>
    <h1>{{ uefi.clock }}</h1>
    <p>{{ uefi.vendor }} · {{ elapsed }} s</p>
    <button @click="uefi.exit()">Quitter</button>
  </main>
</template>

<style>
main { align-items: center; justify-content: center; gap: 12px; }
</style>
```

### Parcourir le volume

Le navigateur de fichiers reste en lecture seule. Deux API écrivent dans des fichiers distincts à la demande de l’application, [l’export de diagnostic](devices.md) et [l’enregistrement d’un téléchargement](downloads.md).

Le premier accès à la liste ou au chemin active la lecture du répertoire de démarrage. `uefi.files.length` donne le nombre d’entrées chargées, au plus 128. Les indices commencent à 0. La taille est exprimée en octets, ou vaut `-1` au-delà de 2 147 483 647. Les entrées `.` et `..` sont filtrées. Le chemin accepte jusqu’à 511 unités UTF-16 et le nom jusqu’à 255.

- `uefi.open(index)` entre dans le répertoire désigné. Sélectionner un fichier ordinaire ne l’exécute pas.
- `uefi.up()` remonte d’un niveau. À la racine, la liste est relue.
- `uefi.nextFiles()` et `uefi.previousFiles()` passent au lot de 128 entrées suivant ou précédent. Ces commandes restent sur place à la fin ou au début.
- `uefi.selectVolume(i)` ouvre la racine du volume choisi.
- `uefi.refresh()` relit le répertoire et actualise la liste des volumes quand l’application utilise cette fonction. Réinitialisez les indices de sélection devenus invalides.
- Consultez `uefi.status` en cas de répertoire vide, de dépassement de capacité ou d’erreur d’ouverture.

Le sélecteur de fichiers, les lecteurs à chemin dynamique et les applications utilisant `uefi.volumes` détectent jusqu’à **32 volumes** accessibles par [Simple File System](https://uefi.org/specs/UEFI/2.11/13_Protocols_Media_Access.html). Chaque volume fournit `prefix`, `label`, `name` (préfixe et étiquette), `boot`, `readOnly`, `sizeMiB` et `freeMiB`. Les capacités donnent des Mio entiers, ou `-1` si la mesure échoue. `readOnly` décrit le support déclaré par le firmware. Toutes les ouvertures de VueFI se font en lecture seule. La détection repose sur les pilotes déjà présents. Un volume chiffré ou un format inconnu du firmware peut rester absent.

Le volume de lancement vient en premier s’il est disponible. Les noms `FS0:`, `FS1:` sont locaux à cette liste et peuvent changer après une actualisation. Conservez `uefi.files[i].path` pour ouvrir un [média](media.md) pendant la session. N’enregistrez pas ces numéros pour un autre démarrage. Essayez **F6** dans [l’explorateur](../examples/explorer/App.vue).

```vue
<template>
  <main>
    <h1>Volumes</h1>
    <button v-for="(vol, i) in uefi.volumes" :key="vol.prefix"
      @click="uefi.selectVolume(i)">{{ vol.name }} · {{ vol.freeMiB }} Mio libres</button>
    <p>{{ uefi.path }} · {{ uefi.files.length }} éléments</p>
    <input type="file" accept=".vfm" />
    <button @click="uefi.refresh()">Actualiser</button>
  </main>
</template>
```

### Lancer une autre image EFI

Le modèle `boot` montre un menu utilisable sans installer un système d’exploitation.

```sh
npx vuefi new launcher -t boot
cd launcher
npx vuefi run
```

La structure du projet définit les images à construire.

```text
App.vue                         → dist/EFI/BOOT/BOOTX64.EFI
LaunchButton.vue                → intégré au menu
apps/Monitor/App.vue            → dist/EFI/Monitor.efi
apps/Signal/App.vue             → dist/EFI/Signal.efi
```

Chaque sous-dossier direct de `apps` constitue un projet autonome. Son nom commence par une lettre ASCII et peut contenir lettres, chiffres, tirets et soulignements, jusqu’à 48 caractères. Les noms doivent être distincts sans tenir compte de la casse. Gardez les ressources de chaque projet dans son dossier. `dev` prévisualise un seul point d’entrée à la fois, par exemple `npx vuefi dev apps/Monitor`.

`uefi.launchWifiStation('acer9560')` ajoute et ouvre la [station Wi-Fi ACPI du PH317-52](acer9560.md). Une confirmation dans la station termine les services de démarrage et le PC s’éteint à la fin de la session.

`uefi.launch('/EFI/Monitor.efi')` exige un chemin littéral absolu vers une image du volume de lancement, même après un changement de volume dans l’explorateur. VueFI appelle [LoadImage et StartImage](https://uefi.org/specs/UEFI/2.11/07_Services_Boot_Services.html) et respecte les vérifications du firmware. `uefi.exit()` rend la main au programme appelant. Une image absente ou refusée produit un message dans `uefi.status`. Utilisez des images de confiance et évitez les cycles entre lanceurs.

## Si la VM ne démarre pas

- **Firmware introuvable.** Exécutez `npx vuefi doctor` puis renseignez les variables d’environnement décrites ci-dessus. Choisissez bien l’architecture x64.
- **Écran du gestionnaire UEFI.** Vérifiez que `dist/EFI/BOOT/BOOTX64.EFI` existe. Sur un shell UEFI de test où le volume s’appelle `fs0:`, lancez `fs0:\EFI\BOOT\BOOTX64.EFI`.
- **Écran noir ou erreur GOP.** Utilisez la configuration de `vuefi run` avec une carte graphique active. L’application ne possède pas de mode console de remplacement.
- **Souris sans effet.** Vérifiez la [configuration de pointage](#souris-et-pavé-tactile) et la version de VueFI qui a compilé l’image. Pour isoler le problème, lancez le même composant avec `npx vuefi run`.
- **Le curseur saute d’un bord à l’autre.** VueFI 0.2.2 corrige la conversion des mouvements relatifs à haute résolution. [Mettez à jour le projet](guide.md), vérifiez `npx vuefi --version` puis lancez `npx vuefi build`. Utilisez la nouvelle image sur votre [clé USB](#démarrer-sur-une-clé-usb). La mise à jour du paquet seule laisse l’ancienne image intacte.
- **Image enfant refusée.** Vérifiez son nom, sa présence sur le volume et la politique de signature. Le message d’échec ne permet pas de déduire à lui seul la cause exacte.
- **Fichier disparu du projet mais présent dans `dist`.** La compilation conserve les fichiers qu’elle ne produit plus. Seuls les programmes de la compilation en cours entrent dans la nouvelle ISO. `--no-iso` laisse une éventuelle ISO précédente intacte.
