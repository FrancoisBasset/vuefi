# Annoter un film dans Cue Studio

Le [modèle studio](../examples/studio/App.vue) contient un film de douze secondes, sa piste stéréo et un bruit de déclencheur. Son but est de retrouver une image précise du film. Le composant dessine ses propres commandes et place les repères dans un tableau réactif.

![Le film Windward, son signal et la feuille de repères sous OVMF](images/studio.png)

## Lancer le studio

Après [l’installation de VueFI](guide.md), vérifiez la présence de FFmpeg et ffprobe sur le poste de développement avec `npx vuefi doctor`. Gardez le terminal dans le dossier contenant cette installation.

```sh
npx vuefi new mon-studio -t studio
cd mon-studio
npx vuefi dev
```

Cliquez une première fois sur **Play** pour autoriser le son dans l’aperçu. Arrêtez le serveur avec Ctrl+C ou ouvrez un second terminal dans `mon-studio`. Exécutez `npx vuefi build`. Par défaut, le film et le son tiennent dans `dist/EFI/BOOT/BOOTX64.EFI`. Vous pouvez aussi démarrer `dist/mon-studio.iso` dans une VM x64 en mode UEFI. La commande `npx vuefi run --audio hda` lance l’application sous QEMU avec le contrôleur HD Audio.

Depuis le dépôt, **F4** dans la [galerie](examples.md) ouvre le studio. Les touches de fonction changent de rôle une fois l’application ouverte.

## Retrouver la lumière du phare

1. Lancez le film avec **F1**. Le point vert pulse et les deux barres en bas à droite indiquent les crêtes des canaux gauche et droit.
2. Cliquez sur **03:13** à côté de *Beacon flash*. Le phare est allumé. Le temps affiché se lit en **secondes et images**. À 24 images par seconde, ce repère désigne l’image d’indice 85.
3. Déplacez la tête de lecture sur la forme d’onde. **F3** et **F4** reculent et avancent d’une image. L’application met le film en pause et arrondit le début de l’image à la milliseconde supérieure pour éviter de retourner à l’image précédente.
4. Appuyez sur **F2** et saisissez un nom de 14 caractères maximum. **Entrée** ajoute une ligne au tableau et joue le déclencheur. Cliquez sur l’heure pour y revenir ou sur **×** pour retirer le repère. La feuille contient six repères au maximum. Ils restent en mémoire pendant la session.
5. **F5** passe en plein écran. **Échap** en sort. **F6** revient au début. Le bouton **Mute** coupe le film et le déclencheur. Si le matériel audio n’est pas reconnu, le film et les repères restent utilisables.

## Dessiner la piste

Dans `timeline(c)`, chaque barre représente une portion de la durée. L’index `i` part de zéro. La méthode `peakAt` renvoie un entier de 0 à 100 avant le réglage du volume et de la balance. Sans troisième argument ou avec `'both'`, elle renvoie le maximum des deux canaux. Voici un extrait à utiliser dans le gestionnaire `@draw` du modèle.

```js
for (let i = 0; i < 160; i++) {
  const left = clip.value.peakAt(i, 160, 'left')
  const right = clip.value.peakAt(i, 160, 'right')
  c.fillStyle = '#82ecc6'
  c.fillRect(i * 4, 45 - left / 4, 3, 1 + left / 4 + right / 4)
}
```

Utilisez de 1 à 4 096 colonnes. Les crêtes sont quantifiées par portion à la compilation, avec au plus 4 096 paires d’octets par piste. Une colonne agrège les portions qui lui sont affectées. Une piste de moins de 4 096 échantillons stéréo peut partager une crête entre plusieurs colonnes. La durée inclut le silence éventuel après la fin du son. Les films sans piste sonore renvoient zéro.

Cet index est généré uniquement pour les sources concernées par `peakAt`. Il reste dans l’EFI même si le [média converti](media.md) est externe. Un fichier choisi au démarrage avec `:file` ne dispose pas de cet index et le compilateur signale cette combinaison. Pour ces fichiers, utilisez `peakLeft` et `peakRight` pendant la lecture.

## Remplacer le film

Changez `src="./windward.mp4"` dans `App.vue` puis ajustez les repères initiaux et la fréquence `fps`. Le studio est prévu pour des clips de moins de 100 secondes. Pour un film plus long, adaptez l’affichage du temps, les graduations du Canvas et la largeur de la colonne. Pour un fichier volumineux, préférez `storage="auto"` et conservez l’ISO ou tout le dossier `dist/EFI`.

Le [générateur de Windward](../tools/make-windward.js) trace le paysage, anime le bateau et les oiseaux puis synthétise les vagues et le déclencheur. Les fichiers sont déjà fournis. Pour les recréer dans un clone du dépôt, lancez `node tools/make-windward.js` avec FFmpeg équipé de libx264 et de l’encodeur AAC. Cette commande remplace `examples/studio/windward.mp4` et `examples/studio/marker.wav`.
