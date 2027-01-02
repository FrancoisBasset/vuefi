# VueFI · Documentation

Un projet VueFI commence par un fichier `App.vue`. Le compilateur transforme sa logique et son interface en une application x64 qui démarre dans le firmware UEFI. Le même moteur graphique assure la prévisualisation pendant le développement.

## Par où commencer ?

| Votre objectif | Première étape |
| --- | --- |
| Voir et entendre une application sans compiler | [Téléchargez le kit](kit.md). Démarrez `testcard.iso` et appuyez sur **V**. |
| Créer et modifier votre premier écran | [Suivez le guide](guide.md) pour installer la CLI, essayer un composant et construire l’ISO. |
| Réutiliser des fonctions JavaScript ou TypeScript | [Modules locaux, npm et CDN](modules.md), cache, compilation hors ligne et paquets testés. |
| Afficher des scènes 3D | [Sous-ensemble Three.js](three.md) avec un premier cube, un modèle glTF et des contrôles. |
| Ajouter des pages et un bouton Retour | [Routage natif](routing.md) avec `useRouter()`, `useRoute()` et des paramètres d’URL. |
| Se connecter en Wi-Fi | [Détection et création d’une ISO Wi-Fi privée](wifi.md). |
| Tester une Intel Wireless-AC 9560 sans Wi-Fi 2 dans le firmware | [Pilote UEFI expérimental et diagnostics](intel9560.md). |
| Activer la radio et rechercher des réseaux sur un Acer Predator PH317-52 | [Station Wi-Fi autonome et transfert ACPI](acer9560.md). |
| Télécharger un fichier | [Contrôler la taille ou enregistrer une nouvelle copie](downloads.md). |
| Recevoir une radio MP3 en direct | [Ouvrir un flux et surveiller la mémoire tampon](radio.md). |
| Lire un film depuis une URL | [Catalogue, vidéo et son à la demande](streaming.md). |
| Charger une image distante | [Galerie, fonds CSS et plages HTTP](remote.md) · [SVG et polices hors ligne](remote.md#svg-et-polices-hors-ligne). |
| Appeler une API | [Requêtes asynchrones, JSON, erreurs et annulation](fetch.md). [HTTPS, certificats et application météo](https.md). |
| Connecter une application à Internet | [Ethernet, DHCP et DNS](network.md) avec `useNetwork()` ou [partage USB RNDIS](network.md#adaptateur-usb-rndis). |
| Tester le son, la vidéo et trois interfaces réseau sur une seule clé | [PC Kit](pc-kit.md), avec quinze applications EFI. |
| Identifier une carte audio ou réseau | [Diagnostic matériel](devices.md) sur le PC hôte et dans le firmware. |
| Choisir une application de référence | [Explorez les 48 exemples](examples.md) ou lancez `npx vuefi new --list`. |
| Vérifier une balise, un format ou un événement | [Consultez la matrice de compatibilité](compatibility.md). |
| Démarrer sur une machine virtuelle ou une clé USB | [Préparez le support UEFI](uefi.md). Les images sont non signées et ciblent x86-64. |

## Composer une application

- [Syntaxe VueFI](syntax.md) · [Composants, slots et structure du document](documents.md) · [État réactif, tableaux de données et effets](reactivity.md)
- [Listes et numérotation](lists.md) · [Tableaux et défilement](table.md) · [Cellules fusionnées et bordures](timetable.md)
- [Liens et ancres](links.md) · [Ouvrir une vue ou une ressource dans un cadre](navigation.md) · [Groupes repliables](details.md) · [Boîtes de dialogue](dialog.md)
- [Clavier, souris et glisser-déposer](input.md) · [Sélection et presse-papiers](selection.md) · [Texte Unicode](unicode.md)

## Saisir, valider et afficher des résultats

- [Formulaires et types de champs](forms.md) · [Boutons et libellés](button.md) · [Messages de validation](validation.md)
- [Champs simples](fields.md) · [Édition multiligne](textarea.md) · [Listes de choix](choices.md)
- [Date, heure et couleur](pickers.md) · [Choisir un fichier sur un volume](files.md) · [Sorties, progressions et jauges](indicators.md)

## Mettre en page et dessiner

- [Tailwind CSS par défaut](tailwind.md) · [Propriétés CSS](styles.md) · [Sélecteurs et variables](selectors.md) · [Cibler un parent avec `:has()`](relations.md) · [Contenu généré](generated.md)
- [Flexbox](flex.md) · [Grille et zones nommées](grid.md) · [Alignement et repli](alignment.md) · [Tailles selon le texte](sizing.md)
- [Dimensions adaptatives](responsive.md) · [Commandes en superposition](position.md) · [Transitions et animations](motion.md) · [Opacité des groupes](opacity.md)
- [Dessin et cycle de vie](graphics.md) · [Canvas 2D](canvas.md) · [SVG](svg.md) · [Formules MathML](math.md) · [Images, photos et GIF](images.md)

## Lire de la vidéo et du son

Commencez par [Signal check](testcard.md) pour isoler les sorties gauche et droite sans convertisseur. Essayez ensuite [Cue Studio](studio.md) pour réunir lecture, piste Canvas, indicateurs SVG, formulaire et tableau dans un seul composant.

- [Lecteur vidéo, commandes et conversion des ressources](media.md) · [Audio stéréo et mixage](audio.md) · [Sous-titres WebVTT](captions.md)
- [Vidéos de plusieurs Go, H.264 et FAT32](large-video.md)
- [MP4, M4V et MOV](mp4.md) · [AVI Motion JPEG](avi.md) · [Format intermédiaire VFM](vfm.md)

## Comprendre le moteur et contribuer

Lisez [les décisions techniques](architecture.md), examinez [les mesures de performance](performance.md) et suivez le [guide de contribution](../CONTRIBUTING.md). Consultez [les changements par version](../CHANGELOG.md) et [les licences](../THIRD_PARTY.md) avant de redistribuer une application.
