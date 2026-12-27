# Images et fichiers locaux

Avec `npx vuefi new photos -t viewer`, ouvrez [Landscapes](../examples/viewer/App.vue). **←** et **→** parcourent les paysages. **Z** agrandit, **R** tourne et **S** lance le diaporama. Déplacez une image agrandie en maintenant le bouton gauche. **Open photo** ouvre les volumes que le firmware a montés.

## Lire une image après le démarrage

Le composant suivant compile sans fichier annexe. Pour voir votre photo, copiez un fichier PNG, JPEG ou BMP compatible sur une clé FAT, démarrez l’EFI, puis sélectionnez le fichier. L’aperçu en développement propose des fichiers de démonstration et les pièces jointes du projet. Il ne voit pas les disques physiques du poste.

```vue
<script setup>
const path = ref('')
const image = ref(null)
const status = ref('Choisissez une image')
</script>

<template>
  <main>
    <input type="file" accept=".bmp,.png,.jpg,.jpeg" v-model="path" />
    <img v-if="path" ref="image" :file="path" width="480" height="270"
      @load="status = 'Photo ouverte'" @error="status = $event.error" />
    <p>{{ status }}</p>
    <p v-if="image.complete">{{ image.naturalWidth }} × {{ image.naturalHeight }}</p>
  </main>
</template>

<style>
main { padding: 18px; gap: 12px; }
img { object-fit: contain; background: #e4e6eb; padding: 8px; border-radius: 12px; }
</style>
```

- `:file` prend un chemin UEFI absolu. Les attributs `src` et `srcset` fournissent une image de secours quand le chemin est vide ou invalide. En cas d’échec, `image.error` décrit le problème, `complete` vaut faux et les dimensions de la source demandée valent zéro.
- Le décodeur PNG gère la transparence. Le décodeur JPEG accepte les extensions `.jpg` et `.jpeg`. VueFI lit la première image sans appliquer de rotation EXIF. Chaque fichier PNG ou JPEG pèse au plus 16 Mio. Les fichiers corrompus ou non pris en charge déclenchent `@error`.
- Le décodeur natif lit les [BMP non compressés](https://learn.microsoft.com/en-us/windows/win32/wmdm/-bitmapinfoheader) à 24 ou 32 bits par pixel, dans les deux orientations de stockage. Le quatrième octet est réservé.
- Pour les trois formats, chaque côté mesure au plus 4 096 pixels et le total ne dépasse pas 2 097 152 pixels. Une photo en mémoire coûte quatre octets par pixel. Créez au plus quatre éléments avec `:file`.
- Le lecteur ferme le fichier après décodage. La mémoire de la photo est libérée lorsque le chemin change ou que `v-if` retire l’image. Pour relire un fichier modifié, retirez puis réaffichez l’élément. Placez les images avec `ref`, `:file` ou événement de chargement en dehors de `v-for`.
- `@load` et `@error` sont déclenchés lors du chargement d’une nouvelle source. Les propriétés `naturalWidth` et `naturalHeight` indiquent les dimensions avant mise en page. `alt` reste disponible comme nom du contrôle.

La lecture est synchrone. VueFI recharge une fenêtre de 64 Kio au fil du décodage PNG ou JPEG et libère la mémoire de travail, plafonnée à 16 Mio, à la fin de chaque lecture. Le lecteur repose sur [Wuffs](../runtime/vendor/README.md) et ne nécessite aucune bibliothèque installée sur la machine cible. Seul un modèle qui utilise `<img :file>` inclut ces deux décodeurs. Sur la construction x64 testée, ils ajoutent 135 Kio à l’exécutable minimal de lecture d’image, de 113 152 à 251 392 octets. L’exemple `counter` reste à 182 272 octets.

## Inclure une image à la compilation

Un chemin relatif tel que `<img src="./logo.png" alt="Accueil" />` place les pixels dans l’exécutable. VueFI lit directement PNG. JPEG, BMP et WebP utilisent FFmpeg sur le poste de développement. Un fichier reste dans le projet et pèse au plus 8 Mio. Les dimensions maximales sont de 2 048 × 2 048 et le budget de pixels décodés de toutes les images statiques est de 32 Mio par application.

- `:src="dark ? './night.png' : './day.png'"` vérifie les deux fichiers à la compilation. Avec `srcset="./small.png 400w, ./large.png 900w"` le choix dépend de la largeur de l’écran.
- Un `picture` contient des `source` avec `media`, `type` et `srcset` ou `src`, suivis du `img` de secours. La première condition vraie est prioritaire. Voir [le modèle de document](documents.md).
- `object-fit` accepte les options décrites dans [les styles](styles.md). Le contenu respecte le padding, les coins et la bordure. Avec `object-fit: cover`, déplacez le recadrage avec `object-position: right center`. Les zones cliquables suivent le contenu visible. Une hauteur seule préserve le rapport largeur sur hauteur si la place suffit. `figure` et `figcaption` regroupent une image et une légende. Utilisez `usemap` et les [zones réactives](documents.md) pour plusieurs actions sur une même image.
- Pour une séquence animée, passez par [le lecteur vidéo](media.md). Le SVG utilise le [rendu vectoriel](graphics.md).

## Fournir les fichiers de départ

Dans un enfant direct de la racine du template ou dans `head`, ajoutez `<link rel="attachment" href="./isle.bmp" />`. Le build copie les octets tels quels dans `dist/EFI/ISLE.BMP`, dans les deux vues de l’ISO et dans l’aperçu. Le chemin de démarrage est `\EFI\ISLE.BMP`. Un littéral de chaîne dans un script utilise deux barres obliques inverses pour chaque séparation. La [médiathèque](../examples/library/App.vue) contient des exemples BMP, WAV et VFM.

Les extensions acceptées sont `.bmp`, `.png`, `.jpg`, `.jpeg`, `.wav`, `.mp3`, [`.avi`](avi.md) et `.vfm`. Seuls les fichiers explicitement attachés sont copiés de cette manière. Le nom sans extension contient 1 à 25 lettres ASCII, chiffres ou traits de soulignement. Les noms sont convertis en majuscules. Le build refuse une collision de contenu et additionne ces octets au budget de médias. Une pièce jointe reste externe même si vous choisissez `--media-storage embedded` pour les lecteurs convertis.
