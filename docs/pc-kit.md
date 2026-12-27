# Tester un PC avec une seule clé USB

Le modèle `pc-kit` crée un [menu](../tools/pc/App.vue) et quinze applications EFI pour tester le matériel, le son, la vidéo et le réseau. Vous pouvez passer d’Ethernet au Wi-Fi ou au partage de connexion USB sans recompiler l’image. Le menu ne lance aucune connexion.

![Menu du PC Kit sous OVMF, avec les raccourcis des outils et les trois modes réseau](images/pc-kit.png)

## Créer le kit

```sh
npx vuefi new ma-cle -t pc-kit
cd ma-cle
npx vuefi build
```

Pour la variante [Intel Wireless-AC 9560](intel9560.md), utilisez `npx vuefi new ma-cle -t pc-kit --network intel9560` à la première étape. Les quatre outils Wi-Fi partagent un seul pilote expérimental sur la clé. Les applications Ethernet et USB restent inchangées. Le kit standard des artefacts GitHub conserve son fonctionnement avec les pilotes du firmware.

Le premier build compile les pilotes et les décodeurs de chaque programme. Comptez plusieurs minutes selon la machine. Les programmes se trouvent dans `dist/EFI`. Utilisez l’image `dist/vuefi.iso` pour une machine virtuelle. Pour un PC x86-64, copiez le dossier **EFI entier** à la racine d’une clé de test FAT32 vide. Vérifiez la présence de `EFI/BOOT/BOOTX64.EFI` et de `EFI/CARD.MP4`. Les exécutables sont non signés. Consultez les [instructions de démarrage](uefi.md#démarrer-sur-une-clé-usb) si la clé est invisible ou si le firmware refuse l’image.

Dans les artefacts d’un [build GitHub réussi](https://github.com/FrancoisBasset/vuefi/actions/workflows/ci.yml?query=branch%3Amaster+is%3Asuccess), `vuefi-pc-kit-x64` contient ce dossier et l’ISO. Le kit ne contient aucun identifiant réseau.

## Commencer par le matériel

Cliquez sur une tuile ou appuyez sur un chiffre de la rangée supérieure. **Échap** quitte l’outil et revient au menu. Fermez d’abord les éventuels sélecteurs ouverts.

| Touche | Que vérifier |
| --- | --- |
| **1** | Dans [Hardware](devices.md), cherchez le contrôleur audio avec les flèches. **F8** vérifie les pilotes réseau. **F6** choisit une clé inscriptible et **F7** deux fois y enregistre un nouveau rapport. |
| **2** | Dans [Sound check](audio.md#vérifier-les-sorties), **B** émet un son bref. Essayez **L** et **R**, puis **N** pour changer de sortie et **F5** pour actualiser. La progression du contrôleur vérifie les transferts. Seule l’écoute confirme qu’un haut-parleur fonctionne. |
| **3** | Le [lecteur local](large-video.md) ouvre la mire fournie. Choisissez un autre film depuis un volume lisible. Vérifiez-le d’abord avec `vuefi media film.mp4 --inspect`. Pour un film de 4 Gio ou plus sur FAT32, copiez le `.VFS` et toutes les parties créées par `--split`. Ouvrez le `.VFS`. |

## Choisir une connexion

Sélectionnez le mode dans le menu, puis appuyez sur **4**. Le mode change aussi avec les flèches gauche et droite.

| Mode | Dans l’outil 4 |
| --- | --- |
| **F1** Ethernet | Branchez le câble. Vérifiez l’adresse, la passerelle et le DNS dans [Network](network.md). **R** relance la connexion. |
| **F2** Wi-Fi | Sélectionnez un point d’accès puis **Join**, ou appuyez sur **F5** pour le profil de la clé. **F6** teste HTTPS. Le service [Wi-Fi 2](wifi.md) vient du firmware ou du pilote Intel optionnel. |
| **F3** USB | Activez le partage [RNDIS](network.md#adaptateur-usb-rndis) d’un appareil de confiance. **C** demande une adresse et **T** teste HTTPS. Le forfait de données de l’appareil peut être utilisé. |

Chaque programme initialise et ferme sa propre connexion. Un mot de passe tapé dans l’outil **4** ne passe à aucun autre programme. Pour les outils **5 à 7** en Wi-Fi, copiez `.env.example` dans `.env` **à la racine du projet**, renseignez les valeurs et lancez `npx vuefi network --prepare`. Placez le fichier produit `.vuefi/WIFI.CFG` dans `EFI/WIFI.CFG` sur la clé privée. **Le mot de passe est en clair sur ce support.** Ne partagez pas le profil et ne le mettez pas dans une ISO. Consultez le [guide Wi-Fi](wifi.md) pour le choix du mode de sécurité et les réseaux invisibles.

## Essayer Internet

- **5** ouvre [HTTP client](fetch.md). Entrez une URL HTTP ou HTTPS de texte ou de JSON accessible au PC, puis envoyez la requête.
- **6** ouvre [Screening room](streaming.md). Saisissez l’URL directe d’une vidéo compatible et choisissez **Play URL**. Pour un catalogue JSON, choisissez **Get films**.
- **7** ouvre [Live radio](radio.md). Indiquez une URL de flux MP3.

Les adresses initiales `10.0.2.2:8181` ciblent le serveur de démonstration de QEMU. Sur un PC physique, remplacez-les par vos propres URL. Les pages de partage web ne sont pas des liens directs vers les fichiers.

## Essayer sans redémarrer le PC

Dans un premier terminal, lancez `npx vuefi network --demo`. Dans le dossier du kit, utilisez `npx vuefi run --network nat --audio hda`. QEMU propose Ethernet et RNDIS. Il ne simule pas de radio Wi-Fi. Testez le catalogue et les flux de démonstration en **F1** ou **F3**. Pour prévisualiser seulement une application, par exemple le lecteur USB, utilisez `npx vuefi dev apps/usb-video`.

Le projet est modifiable comme tout [projet comprenant plusieurs exécutables](uefi.md). Les outils sont dans `apps/` et le menu dans `App.vue`. Après avoir retiré un outil, supprimez aussi le lien correspondant dans le menu. Le [test OVMF](../test/portable.qemu.js) contrôle les fichiers, ouvre les quinze programmes et revient au menu dans la même session.
