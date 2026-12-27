# Sélection d’un fichier

Le champ `file` donne le chemin d’un fichier du support UEFI. Copiez le composant ci-dessous dans `App.vue` puis ouvrez le champ. Dans l’aperçu, entrez dans le dossier EFI et choisissez `DEMO.EFI`. La page affiche le chemin sans exécuter le fichier.

```vue
<script setup>
const path = ref('')
</script>
<template>
  <main>
    <label for="tool">Fichier de démarrage</label>
    <input id="tool" type="file" accept=".efi" v-model="path" />
    <output v-if="path">Choix {{ path }}</output>
    <p v-else>Aucun fichier choisi</p>
    <button @click="path = ''">Oublier le choix</button>
  </main>
</template>
<style>
main { padding: 16px; gap: 10px; }
input { width: 340px; max-width: 100%; }
</style>
```

- Utilisez les flèches et Entrée ou la souris. Retour arrière remonte au parent. Échap annule. Les touches de page parcourent des lots de 128 entrées.
- Si plusieurs volumes sont disponibles, **Change volume…** permet de choisir une autre racine. Un nom comme `FS1:\EFI\DEMO.EFI` contient un indice local à la liste courante. Il peut changer au prochain démarrage.
- Pour un lecteur multimédia, vous pouvez aussi [limiter les décodeurs](media.md#choisir-les-décodeurs) avec `formats="wav,mp3"` sur `<audio :file="path">`. Chaque balise vérifie sa propre liste.
- `accept=".bmp,.png,.jpg,.jpeg,.wav,.mp3,.aac,.m4a,.mp4,.m4v,.mov,.ogg,.oga,.avi,.vfm"` filtre les noms. Le modèle reçoit un chemin, sans transfert du fichier en mémoire. La lecture ultérieure peut échouer, par exemple si le support a été retiré. Traitez `@error` sur le lecteur.
- L’aperçu expose des fichiers de démonstration et des [pièces jointes](images.md#fournir-les-fichiers-de-départ). Le firmware expose les [volumes qu’il peut lire](uefi.md#parcourir-le-volume). Utilisez `:file` sur [`img`](images.md), [`audio`](audio.md) ou [`video`](media.md) pour afficher le contenu dans les formats natifs disponibles.

[Référence des composants](compatibility.md#html) · [Exemples complets](examples.md)
