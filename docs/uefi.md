# Tester sur un firmware et utiliser ses services

[Guide de démarrage](guide.md) · [Langage](syntax.md) · [Exemples](examples.md)

## Choisir un environnement

| | `vuefi dev` | `vuefi run` | Firmware physique |
| --- | --- | --- | --- |
| Code | Rendu et logique compilés en WebAssembly | EFI x86-64 | Le même EFI x86-64 |
| Écran | Canvas du navigateur | Sortie graphique OVMF | Protocole graphique de la machine |
| Fichiers | Petit volume fictif | Dossier `dist` en lecture seule | Volume qui a fourni l’image |
| Horloge | Date locale du navigateur | Horloge de la machine virtuelle | Heure communiquée par le firmware |
| Lanceur | Message d’information | Chargement des EFI enfants | Selon la politique du firmware |
| Validation | Testé | Testé avec QEMU et OVMF | À valider sur chaque machine |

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

La VM dispose de 256 Mio de RAM, d’une carte graphique virtuelle, d’un clavier et d’une souris USB. Le volume FAT virtuel expose le contenu de `dist` en lecture seule. La VM n’a pas de carte réseau. Cliquez dans sa fenêtre pour lui donner le focus. Échap quitte l’application et rend la main au firmware ou au programme parent. Fermez la fenêtre QEMU pour terminer la session. Si QEMU capture le pointeur, utilisez le raccourci de libération indiqué par son interface.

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
| `uefi.path` | chaîne | Répertoire courant, à partir de la racine du volume de lancement. |
| `uefi.files` | liste | Entrées du répertoire. Chaque entrée expose `name`, `directory` et `size`. |
| `uefi.status` | chaîne | État du dernier accès au répertoire ou lancement d’image. |

Utilisez `onTick(nomDeFonction)` pour recevoir une impulsion environ chaque seconde. Le rappel ne prend aucun paramètre. Seules les applications qui utilisent l’heure ou un tick redessinent périodiquement la vue. La cadence est indicative, notamment quand le firmware attend un périphérique ou exécute une autre application.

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

Le premier accès à la liste ou au chemin active la lecture du répertoire de démarrage. `uefi.files.length` donne le nombre d’entrées chargées, au plus 128. Les indices commencent à 0. La taille est exprimée en octets, ou vaut `-1` au-delà de 2 147 483 647. Les entrées `.` et `..` sont filtrées. Le chemin accepte jusqu’à 511 unités UTF-16 et le nom jusqu’à 255.

- `uefi.open(index)` entre dans le répertoire désigné. Sélectionner un fichier ordinaire ne l’exécute pas.
- `uefi.up()` remonte d’un niveau. À la racine, la liste est relue.
- `uefi.refresh()` relit le répertoire courant. Réinitialisez les indices de sélection devenus invalides.
- Consultez `uefi.status` en cas de répertoire vide, de dépassement de capacité ou d’erreur d’ouverture.

La version 0.1 lit les noms, types et tailles. Elle ne modifie aucun fichier et ne propose ni accès au contenu des fichiers ni exploration des autres volumes. Consultez [l’explorateur](../examples/explorer/App.vue) pour la pagination et les contrôles d’indice. Le protocole utilisé est [Simple File System](https://uefi.org/specs/UEFI/2.11/13_Protocols_Media_Access.html).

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

`uefi.launch('/EFI/Monitor.efi')` exige un chemin littéral absolu vers une image du même volume. VueFI appelle [LoadImage et StartImage](https://uefi.org/specs/UEFI/2.11/07_Services_Boot_Services.html) et respecte les vérifications du firmware. `uefi.exit()` rend la main au programme appelant. Une image absente ou refusée produit un message dans `uefi.status`. Utilisez des images de confiance et évitez les cycles entre lanceurs.

## À propos du matériel réel

Le chemin [de démarrage par défaut x64](https://uefi.org/specs/UEFI/2.11/03_Boot_Manager.html) est `\EFI\BOOT\BOOTX64.EFI`. Sur un support de test FAT32 déjà préparé et vide, copiez le dossier `EFI` de `dist` à la racine. Conservez les fichiers enfants d’un lanceur. Utilisez le menu de démarrage ponctuel d’une machine de test compatible x64. L’application attend une console d’entrée et le [Graphics Output Protocol](https://uefi.org/specs/UEFI/2.11/12_Protocols_Console_Support.html).

**Les images générées sont non signées.** Un firmware qui exige une signature de confiance peut refuser le démarrage. Utilisez QEMU pour le premier essai. Respectez la [politique de signature](https://uefi.org/specs/UEFI/2.11/32_Secure_Boot_and_Driver_Signing.html) du matériel. VueFI ne signe pas les images et ne modifie pas les paramètres de sécurité, le disque système ou l’ordre de démarrage.

### Si la VM ne démarre pas

- **Firmware introuvable.** Exécutez `npx vuefi doctor` puis renseignez les variables d’environnement décrites ci-dessus. Choisissez bien l’architecture x64.
- **Écran du gestionnaire UEFI.** Vérifiez que `dist/EFI/BOOT/BOOTX64.EFI` existe. Sur un shell UEFI de test où le volume s’appelle `fs0:`, lancez `fs0:\EFI\BOOT\BOOTX64.EFI`.
- **Écran noir ou erreur GOP.** Utilisez la configuration de `vuefi run` avec une carte graphique active. L’application ne possède pas de mode console de remplacement.
- **Souris sans effet.** Les pilotes disponibles varient selon le firmware. La CLI ajoute une souris USB émulée reconnue par VueFI. Tab, Entrée et les flèches restent disponibles.
- **Image enfant refusée.** Vérifiez son nom, sa présence sur le volume et la politique de signature. Le message d’échec ne permet pas de déduire à lui seul la cause exacte.
- **Fichier disparu du projet mais présent dans `dist`.** La compilation remplace les images qu’elle produit. Elle ne supprime pas automatiquement les anciens fichiers du volume. Vérifiez le contenu avant de le distribuer.
