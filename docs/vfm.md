# Format de lecture VFM

[Utiliser les médias](media.md) · [Convertisseur](../src/media/convert.js) · [Encodage](../src/media/frames.js) · [Décodage](../runtime/frames.h)

Les exécutables générés contiennent déjà leur décodeur. Cette page décrit le format sur disque pour les contributions et les tests de compatibilité. La commande `vuefi media` écrit un fichier autonome. Un clip incorporé au build utilise les mêmes données avec des constantes C pour le répertoire.

## En-tête et index

Tous les entiers de l'en-tête et de l'index sont non signés sur 32 bits, en petit-boutiste. Les positions sont en octets.

| Position | Valeur |
| ---: | --- |
| 0 | Quatre octets ASCII `VFM1`, `VFM2` ou `VFM3` |
| 4 | Taille des données audio et vidéo, sans l'en-tête ni l'index |
| 8, 12 | Largeur et hauteur en pixels, nulles pour un clip audio |
| 16 | Cadence entière en images par seconde, entre 1 et 50 |
| 20 | Nombre d'images, répétitions comprises |
| 24 | Nombre de paires d'échantillons stéréo à 48 kHz |
| 28 | Durée en millisecondes, maximum des durées des pistes arrondies au-dessus |
| 32 | Une entrée par image, puis les données |

Les données commencent par des échantillons de 16 bits signés, gauche puis droite. La première image vidéo suit le dernier échantillon. Les entrées donnent des positions depuis le début des données. Deux entrées identiques décrivent une image maintenue à l'écran. La première position distincte suivante ou la fin des données indique où s'arrête l'image.

En VFM1 et VFM3 les positions sont paires. En VFM2 le bit de poids faible indique une mise à jour par rapport à l'image distincte précédente. Il faut masquer ce bit pour calculer la position. La première image est toujours autonome. Deux entrées partageant la même position doivent partager le même indicateur. Chaque nouvelle mise à jour augmente la profondeur de la chaîne. Le [lecteur](../runtime/stream.h) refuse les chaînes de plus de huit mises à jour consécutives, même dans un fichier choisi au démarrage.

## Instructions VFM1 et VFM2

Les mots font 16 bits en petit-boutiste. Le décodeur remplit le tampon ligne par ligne, de gauche à droite. Chaque pixel RGB565 contient les composantes rouge, verte et bleue des bits forts aux bits faibles. Le rendu étend chaque canal en répétant ses bits de poids fort.

| Mot | Mots suivants | Action |
| --- | --- | --- |
| 1 à 32767 | Autant de pixels | Copier les valeurs littérales. |
| 32769 à 65535 | Un pixel | Répéter ce pixel autant de fois que l'indiquent les 15 bits faibles. |
| 0 | Distance puis longueur | VFM2. Reprendre des pixels déjà décodés dans cette image. L'expansion peut se recouvrir, comme la répétition d'un motif. |
| 32768 | Longueur | VFM2, mises à jour uniquement. Conserver les pixels déjà présents à cette position. |

Les distances et les longueurs sont exprimées en pixels et strictement positives. Chaque instruction doit tenir dans les données et le tampon. Les références spatiales ne peuvent pas précéder le premier pixel. Les instructions doivent produire exactement `largeur × hauteur` pixels et consommer tous les octets de l'image.

En lecture continue, le [lecteur](../runtime/player.h) applique la mise à jour directement au tampon partagé. Après un déplacement ou un changement de lecteur, il remonte les indices jusqu'à une image autonome ou une image déjà en cache. Il repart alors en ordre chronologique. Les répétitions ne demandent aucun décodage. Une erreur de lecture arrête le lecteur concerné et déclenche `@error`.

## Images JPEG de VFM3

Chaque position distincte désigne une image JPEG séquentielle. Le premier octet est le début du marqueur SOI (`FF D8`). Un octet nul suit le marqueur EOI (`FF D9`) si la taille du JPEG est impaire. La taille du paquet aligné ne dépasse pas `3 × largeur × hauteur + 4096` octets. Le fichier contient au moins une image. L'index et les échantillons PCM gardent leur disposition habituelle.

Le [convertisseur](../src/media/jpeg.js) lit les images de [image2pipe](https://ffmpeg.org/ffmpeg-formats.html#image2_002c-image2pipe) en continu. Il respecte les longueurs des segments de métadonnées et les octets échappés des données compressées. Le profil de production est MJPEG, YUV 4:2:0 pleine plage, quantification `-q:v 3`. Une image identique à la précédente réutilise sa position.

Le [lecteur](../runtime/mjpeg.h) vérifie les marqueurs, les dimensions déclarées et la consommation complète du paquet. Il refuse les JPEG progressifs et les images qui demanderaient un tampon de travail supplémentaire. [Wuffs](../runtime/vendor/README.md#wuffs) convertit les pixels directement dans le tampon RGB565 partagé. Le lecteur audio peut extraire le son d'un VFM3 sans lier le décodeur d'images.
