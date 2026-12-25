VueFI @VERSION@  ·  UEFI application gallery  ·  x86-64
====================================================

Keep the entire EFI folder together. Boot the extracted directory as a
read-only FAT volume in QEMU with x64 OVMF. Press 1–8 to launch an app
and Esc to return. The applications are unsigned and tested in a virtual
machine. A firmware that requires a trusted signature may refuse them.

Essayer la galerie
------------------

Extrayez l’archive dans un dossier vide. Sous Linux, ouvrez ce dossier dans
un terminal. Avec QEMU et une image OVMF x64 complète, adaptez le chemin de
l’image à votre installation puis lancez la commande suivante.

qemu-system-x86_64 -machine q35,i8042=off -m 256M -accel tcg -bios /usr/share/OVMF/x64/OVMF.4m.fd -device qemu-xhci -device usb-kbd -device usb-mouse -drive format=raw,file=fat:ro:.,readonly=on,if=virtio -net none -no-reboot

Avec des images séparées OVMF_CODE et OVMF_VARS, consultez le guide UEFI
ci-dessous ou utilisez la détection automatique depuis les sources avec
Node.js 20.19 ou plus, Git et npm.

git clone --branch v@VERSION@ https://github.com/FrancoisBasset/vuefi.git
cd vuefi
npm ci
npm run gallery -- --run

Navigation
----------

1  Hello, UEFI!        Saisissez votre prénom puis validez avec Entrée.
2  Counter             Utilisez les flèches gauche et droite.
3  Dashboard           Observez les données du firmware et changez de panneau.
4  Calculator          Essayez 24*3= et C pour effacer.
5  File explorer       Parcourez les répertoires du volume en lecture seule.
6  System diagnostics  Inspectez la mémoire disponible et la sortie graphique.
7  Night Shift         Éteignez les neuf cases, puis passez au niveau suivant.
8  Boot menu           Lancez le moniteur ou la mire de couleurs.

Tab et les flèches déplacent la sélection. Entrée ou Espace active un bouton.
Échap revient à l’application parente. Fermez la fenêtre QEMU pour terminer.

Sources et licences
-------------------

https://github.com/FrancoisBasset/vuefi/tree/v@VERSION@
https://github.com/FrancoisBasset/vuefi/blob/v@VERSION@/docs/uefi.md

Les notices MIT et SIL OFL sont intégrées à chaque image et se trouvent
aussi dans LICENSE et THIRD_PARTY.md. Vérifiez les fichiers de ce dossier
avec la commande sha256sum -c SHA256SUMS.
