# Ouvrir un fichier dans une vue

Un lien tel que `<a href="./Aide.vue" target="zone">Aide</a>` remplace le contenu de `<iframe name="zone" />`. VueFI compile les destinations avec l’application. Le cadre peut afficher une vue, une fiche de texte, une image ou un lecteur avec ses contrôles.

Pour changer de page avec une adresse, des paramètres et un historique, utilisez le [routage natif](routing.md).

## Une régie miniature

Créez un projet avec `npx vuefi new regie -t testcard -y`. Gardez `card.mp4` et `tone.wav`, remplacez `App.vue` par ce composant, puis lancez `npx vuefi dev` dans le dossier `regie`. La mire et le son de test sont inclus dans le modèle. Aucun outil de conversion n’est nécessaire pour cet exemple.

```vue
<script setup>
const fichier = ref('')
const passages = ref(0)
</script>
<template>
  <main>
    <section id="regie">
      <header>
        <h1>Régie locale</h1>
        <p>Source {{ passages }}</p>
      </header>
      <nav>
        <a id="image" href="./card.mp4" direct target="sortie"
           :class="{ actif: fichier === './card.mp4' }">Mire vidéo</a>
        <a id="son" href="./tone.wav" direct target="sortie"
           :class="{ actif: fichier === './tone.wav' }">Signal audio</a>
      </nav>
      <iframe name="sortie" src="./card.mp4" direct
              @load="fichier = $event.target.value; passages++" />
      <footer>
        <strong>{{ fichier }}</strong>
        <span>{{ fichier === './card.mp4' ? '24 images/s' : '600 Hz' }}</span>
      </footer>
    </section>
  </main>
</template>
<style>
main { align-items: center; justify-content: center; background: #e8eef4; }
section { width: 464px; max-width: 100%; padding: 24px; gap: 18px;
          color: #173551; background: white; border-radius: 12px; }
header, footer, nav { display: flex; align-items: center; justify-content: space-between; }
h1 { font-size: 24px; }
p, span { color: #4a6378; }
nav { gap: 8px; }
a { flex: 1; background: #eef2f6; border-radius: 6px; padding: 10px;
    text-align: center; color: #173551; text-decoration: none; }
.actif { color: white; background: #205781; }
iframe { height: 224px; background: #142736; border-radius: 6px;
         justify-content: center; align-items: center; overflow: hidden; }
video, audio { width: 384px; max-width: 100%; }
video { height: 216px; }
</style>
```

Cliquez sur **Signal audio** ou pressez **Tab** puis **Entrée**. La mire laisse place au lecteur audio. Réglez le volume avant de lancer le signal. Une flèche vers la gauche suivie d’**Entrée** depuis le lien audio ramène la vidéo. Un second clic sur la source déjà affichée conserve sa position et la valeur du compteur. Un changement de source arrête le lecteur précédent.

## Règles des liens

- Écrivez un nom statique unique dans ce composant, hors `v-for`. Commencez par une lettre latine et continuez avec des lettres, chiffres, points, tirets ou traits de soulignement. Le cadre peut précéder ou suivre ses liens. Chaque instance du composant possède ses cadres. Un cadre nommé sans `src` commence vide et doit avoir au moins un lien.
- Donnez un `href` relatif au fichier du composant ou à son [dossier de base](documents.md#fichiers-et-métadonnées). `area` accepte la même syntaxe dans une carte d’image. Les fichiers doivent exister dans le projet à la compilation. Les URL réseau et les fenêtres telles que `_blank` sont refusées. Pour le stockage découvert après le démarrage, utilisez le [sélecteur de fichiers](files.md).
- Un clic annulé avec `@click.prevent` laisse le contenu actuel en place. `@load` sur le cadre reçoit le chemin local dans `$event.target.value` et le nom dans `$event.target.name`. Il signale la présence de la vue après sa mise en page, indépendamment de la lecture effective des données audio ou vidéo. Pour traiter `@error`, gérer les pistes ou piloter le lecteur, ouvrez un fichier `.vue` contenant son propre [lecteur](media.md).
- Les fichiers `.vue` et `.html` utilisent le [sous-ensemble natif](syntax.md). Seul le document actif reçoit les mises à jour. Quitter une vue exécute `onUnmounted` et y revenir réinitialise son état réactif puis exécute `onMounted`. Le défilement du cadre revient au début. Les ancres et libellés de chaque document résolvent leurs identifiants localement. Un cadre partage le processus et les services UEFI de l’application.
- Les fichiers `.txt` s’affichent tels quels, jusqu’à 16 000 caractères. Les [images](images.md), les [vidéos et le son](media.md) utilisent les mêmes lecteurs que dans un template. L’attribut `direct` s’applique à la source sur laquelle on l’écrit. Pour conserver un original au premier affichage et au retour, placez-le sur le cadre et sur le lien. Sans cet attribut, la compilation prépare les médias avec FFmpeg.

[Liens et ancres](links.md) · [Exemple Signal check](testcard.md) · [Compatibilité](compatibility.md)
