# VueFI · Le passage en mode ACPI débloque-t-il la 9560 ?

Cet outil cible uniquement l’Acer Predator PH317-52, carte mère Sienna_CFS, BIOS Insyde V1.26 et Intel Wireless-AC 9560 intégrée de révision PCI 10 avec identifiants 8086:A370 et 8086:0034. Il produit un chargeur EFI x64 autonome. Il utilise le compilateur de polices et le générateur d’images de VueFI, sans noyau Linux, système de fichiers racine, pilote Wi-Fi ou microcode Intel à charger.

**C’est une mesure de la permission radio.** Aucun réseau ne sera recherché. Le programme termine les services de démarrage avant de tester le mode ACPI. Il ne peut donc pas revenir à la station après la mesure. Sur cet Acer, la radio a été autorisée après chacune des deux demandes ACPI (F2 et F4). Elle est restée bloquée pendant le témoin sans commande (F3).

## Mesures physiques sur le PH317-52

Les trois démarrages ont commencé avec le même registre GP `00040000`. Les horaires ci-dessous reprennent les relevés affichés en microsecondes depuis la fin des services de démarrage.

| Relevé                        | F3 · témoin     | F2 · ACPI à 2 s | F4 · ACPI à 8 s |
| ----------------------------- | --------------- | --------------- | --------------- |
| Avant le repère ou la demande | 2 000 027 · OFF | 2 000 026 · OFF | 8 000 026 · OFF |
| Premier SCI_EN à 1            | Aucun           | 2 004 471 · OFF | 8 006 577 · OFF |
| Première autorisation radio   | Aucune          | 2 014 565 · ON  | 8 007 586 · ON  |
| Fin du suivi                  | 5 000 044 · OFF | 5 004 480 · ON  | 11 006 586 · ON |
| Lectures et changements radio | 4 958 et 0      | 4 958 et 1      | 10 903 et 1     |

**Décaler la demande de 6 s a décalé le premier ON de 5,993 s.** En F4, la radio est restée bloquée pendant les huit secondes précédant la demande. Les deux essais actifs montrent ensuite une seule transition de `00040000` à `08040000` et près de trois secondes de suivi sans retour à OFF. Le témoin F3 est resté bloqué pendant cinq secondes. Ces résultats indiquent fortement que le passage en mode ACPI déclenche l’autorisation sur cet Acer, sans Linux ni chargement du pilote Intel.

Au retour des deux commandes, SCI_EN valait déjà 1 et la radio était encore bloquée. L’intervalle entre le premier SCI_EN actif et le premier ON était de **10,094 ms en F2** et **1,009 ms en F4**. L’échantillonnage ne permet pas de dater exactement les transitions. Pour intégrer ce mécanisme, le pilote devra vérifier la permission réelle avec un délai maximal et respecter un blocage persistant. Une attente fixe de 1 ou 10 ms serait peu fiable.

Ces mesures n’identifient pas la routine interne du BIOS et ne testent ni la recherche des réseaux ni l’association à une borne.

## Essai sur l’Acer

1. Sur une clé de test FAT32 vide, extraire le dossier EFI du ZIP USB à la racine. Vérifier la présence de EFI/BOOT/BOOTX64.EFI et EFI/INTER.TXT. Autre possibilité, écrire l’ISO hybride en mode image disque. Cette seconde méthode remplace le contenu de la clé. Ne rien écrire sur la partition EFI du PC. Les exécutables ne sont pas signés.
2. Enregistrer ses travaux et démarrer sur la clé en mode UEFI. Choisir **F2** pour le premier essai. Les touches numériques 2, 3 et 4 sont également reconnues si le clavier génère les chiffres.
3. Lire l’avertissement. **Entrée** termine ce démarrage et lance la mesure. **Échap** annule avant la confirmation. Le clavier devient inactif pendant l’essai. Photographier l’écran complet, en conservant les temps et le résultat. Le programme demande l’arrêt du PC 60 secondes après l’affichage. Certains firmwares peuvent redémarrer. Si le firmware se fige, une extinction manuelle peut être nécessaire.
4. Si F2 montre une ouverture, refaire l’essai avec **F3** comme témoin, puis avec **F4** pour déplacer la demande de six secondes. Utiliser des démarrages à froid comparables, sans changer l’alimentation ni les réglages radio entre les essais. Si F2 montre que le mode est actif et que la radio reste bloquée pendant les trois secondes d’observation, la demande seule n’a pas suffi dans cette fenêtre. Il est inutile de répéter F2 en boucle.

| Choix | Après la fin des services UEFI                                          | Durée observée ensuite |
| ----- | ----------------------------------------------------------------------- | ---------------------- |
| F2    | 2 s d’observation puis une demande ACPI si les conditions le permettent | 3 s                    |
| F3    | 2 s d’observation puis un repère temporel sans commande                 | 3 s                    |
| F4    | 8 s d’observation puis une demande ACPI si les conditions le permettent | 3 s                    |

Si le contrôle préalable échoue, l’écran affiche la raison et aucune commande de changement de mode n’est envoyée. Une photo du message suffit. Le programme ne change ni l’ordre de démarrage ni les réglages persistants du BIOS. Il n’écrit pas sur les disques.

## Interpréter le résultat

Les relevés antérieurs sur cet Acer plaçaient la première autorisation entre les étapes 12 et 13 du démarrage mesuré. Le mode ACPI avait déjà été confirmé à l’étape 10. Les lectures UEFI ultérieures « Début 0, Pause 0, MP 0, Après 0 » montrent que le simple appel aux processeurs déjà activés ne suffit pas. Ces observations laissent ouverte la possibilité d’une réaction différée du firmware.

Le tableau affiche le temps approximatif en microsecondes depuis la sortie des services UEFI, l’état de SCI_EN, le registre Intel et la permission radio. SCI_EN vaut 1 lorsque le mode ACPI est actif. ON indique que le bit 27 du registre Intel est à 1. Le champ GP UEFI conserve la lecture avant la sortie. Un tiret signifie qu’aucun événement correspondant n’a été observé.

- **Le premier ON suit le déplacement de la demande entre F2 et F4, tandis que F3 reste à OFF.** C’est le cas observé sur le PH317-52. Le temps écoulé entre la confirmation du mode et la première autorisation peut varier.
- **SCI_EN passe à 1, la radio reste à OFF.** Le transfert a réussi sans autorisation observée dans la fenêtre de trois secondes.
- **ON apparaît avant la demande ou pendant F3.** L’ouverture peut survenir sans la commande de l’outil. Vérifier si le firmware avait activé le mode lui-même.
- **SCI_EN vaut déjà 1 au début.** Le programme ne tente pas de désactiver puis de réactiver le mode. Ce démarrage ne permet pas de tester directement la transition.
- **La demande est envoyée et SCI_EN reste à 0.** Le passage en mode ACPI n’est pas confirmé. On ne peut pas conclure sur l’effet d’un transfert réussi.

Les deux registres sont lus successivement. Un premier SCI et un premier ON au même relevé ne suffisent pas à déterminer leur ordre exact. Les lectures sont espacées d’environ 1 ms. Les transitions plus brèves peuvent échapper à la mesure. L’état final doit rester haut au moins 100 ms pour être classé stable. Le programme signale un résultat indéterminé en cas de lecture invalide, de perte de SCI_EN ou d’intervalle entre mesures supérieur à 100 ms.

## Architecture et limites

Le chargeur vérifie le modèle via SMBIOS, la carte mémoire UEFI, les signatures et sommes de contrôle ACPI, la FADT et la DSDT. Il compare le registre de la carte en lecture directe et via le protocole PCI I/O avant de quitter les services UEFI. Il exige le bon sous-système, la fonction 00:14.3 en D0 et une fenêtre BAR0 valide. Il ne programme ni les GPIO ni le contrôleur embarqué et ne réinitialise pas la carte.

La [procédure ACPI standard](https://uefi.org/specs/ACPI/6.5/16_Waking_and_Sleeping.html#placing-the-system-in-acpi-mode) intervient après la prise de contrôle de la plateforme. L’outil respecte les [champs FADT](https://uefi.org/specs/ACPI/6.5/05_ACPI_Software_Programming_Model.html). Il autorise au plus une demande ACPI_ENABLE sur le processeur principal après confirmation, sortie UEFI réussie et observation d’un mode inactif et d’une radio bloquée. Les champs du firmware doivent correspondre à ceux de cette variante Acer. Une autre table ne peut pas rediriger la commande.

Après [ExitBootServices](https://uefi.org/specs/UEFI/2.10/07_Services_Boot_Services.html), le programme utilise un compteur de temps calibré, un affichage direct en mémoire et [ResetSystem](https://uefi.org/specs/UEFI/2.10/08_Services_Runtime_Services.html) pour demander l’arrêt. Les services de démarrage utilisés par la station graphique, le clavier et le pilote Intel ont cessé de fonctionner. La [station autonome de VueFI](../../docs/acer9560.md) partage la vérification du modèle et la mesure ACPI avec ce diagnostic. Elle ajoute un accès direct à la carte, une mémoire DMA réservée et des temporisations indépendantes du firmware. La commande `vuefi network --acer9560` génère sa propre ISO. Seul le diagnostic SCI est reconstruit par les commandes ci-dessous.

## Reconstruction et tests

Depuis la racine du dépôt ou de l’archive de sources, utiliser Node.js 24, Clang et lld-link. Les commandes de vérification utilisent Python 3, 7z, xorriso et bsdtar. Les essais virtuels demandent Pillow, QEMU x86-64 et OVMF. Définir la variable OVMF si le fichier de firmware diffère de /usr/share/edk2/x64/OVMF.4m.fd.

```sh
npm ci
node tools/acer9560/build.mjs
cd tools/acer9560
bash check.sh
python3 verify.py
python3 boot.py cd
python3 boot.py hybrid
python3 boot.py zip
```

L’ISO et le ZIP USB sont générés sous out/. Les tests ci-dessus vérifient l’interprétation des trois relevés physiques F2, F3 et F4, les lectures simulées, la cohérence des fichiers et le refus du programme Acer sur une VM non éligible. Pour les bancs de test séparés, exécuter depuis tools/acer9560 les commandes suivantes.

```sh
node build.mjs --vm-tests
python3 boot.py cancel
python3 boot.py f2
python3 boot.py sim2
python3 boot.py sim3
python3 boot.py sim4
```

Le banc q35-only lit le véritable SCI_EN du chipset virtuel avec une radio fictive bloquée. Le banc timed-only simule les deux entrées et l’activation avec une réponse radio 24 ms après la demande. Les services UEFI, la sortie, le rendu et l’arrêt sont exécutés dans les VM. Les deux bancs restent séparés de l’image Acer. Leurs binaires ne sont pas fournis dans le kit.
