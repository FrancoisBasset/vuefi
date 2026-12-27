# Deux voix sur la même vidéo

Vous pouvez afficher des répliques simultanées sans les incruster dans la vidéo. Un fichier [WebVTT](https://www.w3.org/TR/webvtt1/) contient les textes et les instants d’apparition. Le composant peut lire le dialogue actif, même en pause ou après un saut dans le film.

![Deux répliques du guide, visibles ensemble dans QEMU avec le pilote HD Audio](images/captions.png)

## Une conversation à l’aube

Créez un projet avec `npx vuefi new radio -t cinema`. FFmpeg et ffprobe doivent être accessibles pendant la compilation. Dans `radio`, enregistrez le texte suivant sous `radio.vtt`, à côté de `flight.mp4`. La première ligne et les lignes vides sont importantes.

```vtt
WEBVTT

sol
00:00.250 --> 00:02.250 line:8% position:5%,line-left size:70% align:left
<v Tour><c.cyan><b>Tour</b></c>   Vous voyez les collines ?</v>

vol
00:01.000 --> 00:03.250 line:90%,end position:95%,line-right size:65% align:end
<v Delta><c.yellow><b>Delta</b></c>   <i>Oui, droit devant.</i></v>

cap
00:03.250 --> 00:03.980
<v Tour>Gardez le <u>cap</u>.</v>
```

Remplacez `App.vue` par ce composant. Il s’ouvre sur une image fixe à 1,25 seconde. Cliquez sur **Deux voix** ou **Une voix**, puis appuyez sur **C** avec le lecteur sélectionné. Les commandes de la vidéo permettent de réécouter le son d’ambiance du film. Le texte représente un dialogue fictif, sans synthèse vocale.

```vue
<script setup>
const film = ref(null)
const speaker = ref('')

onMounted(() => film.value.seekMs(1250))

function seek(ms) {
  film.value.pause()
  film.value.seekMs(ms)
}
</script>

<template>
  <main @keydown.j="seek(1250)" @keydown.k="seek(2600)">
    <section>
      <header>
        <h1>Radio du matin</h1>
        <p>{{ film.cueCount }} / 2</p>
      </header>
      <video id="film" ref="film" src="./flight.mp4" controls
        @cuechange="speaker = $event.cueVoice">
        <track kind="subtitles" srclang="fr" label="Français" src="./radio.vtt" default />
      </video>
      <nav>
        <button @click="seek(1250)">J · Deux voix</button>
        <button @click="seek(2600)">K · Une voix</button>
        <p>{{ speaker ? speaker : 'Silence' }}</p>
      </nav>
    </section>
  </main>
</template>

<style>
main {
  background: #e8eef4; color: #172f47;
  align-items: center; justify-content: center;
}
section { width: 640px; gap: 16px; }
header, nav { display: flex; align-items: center; gap: 12px; }
h1 { font-size: 30px; flex: 1; }
p { flex: 1; text-align: right; font-weight: bold; }
video { width: 640px; height: 360px; accent-color: #83eae5; }
button {
  background: #143f55; color: white; border: 0;
  border-radius: 6px; padding: 10px 18px;
}
button:hover { background: #25667f; }
</style>
```

Lancez `npx vuefi dev` pour modifier les textes. Avec `npx vuefi build`, le compilateur place les répliques dans l’EFI. Il n’est pas nécessaire de distribuer les fichiers VTT à côté du programme.

## Placement

| Réglage | Effet dans VueFI |
| --- | --- |
| `align:start`, `left`, `center`, `end`, `right` | Aligne chaque ligne dans la boîte. Pour ce placement horizontal, le début correspond à la gauche. |
| `position:20%,line-left` | Place le bord gauche à 20 % de la largeur. L’ancre peut aussi être `center`, `line-right` ou `auto`. |
| `size:65%` | Limite la largeur de la boîte tout en tenant compte de la place disponible de part et d’autre de l’ancre. |
| `line:12%,start` | Place le haut du texte à 12 % de la hauteur utile. `center` et `end` placent le milieu ou le bas. |
| `line:0`, `line:1`, `line:-1` | Première ligne, deuxième ligne, dernière ligne. Les indices positifs partent du haut, les négatives du bas, par pas de 26 pixels. |

Les pourcentages admettent deux décimales. Le moteur réserve la place des commandes et une marge inférieure de 4 pixels. Sans position verticale imposée, les textes occupent le bas de la vidéo. Une boîte cherche la ligne libre la plus proche dans sa direction de placement, puis dans l’autre sens. Les positions explicites sont prioritaires. Si l’espace manque, le lecteur réduit le nombre de lignes ou masque la boîte qui ne tient pas. Une largeur minimale de 24 pixels est utilisée pour le calcul.

## Texte et événements

- Entourez un passage de `<b>`, `<i>` ou `<u>` et fermez les balises en ordre inverse. `<c.yellow>…</c>` accepte `white`, `lime`, `cyan`, `yellow`, `red`, `blue`, `magenta` ou `black`. Le lecteur accepte huit niveaux de styles imbriqués. Écrivez `&lt;` et `&gt;` pour afficher des chevrons.
- Une voix facultative `<v Nom>` au début de la réplique identifie la personne. Le nom n’est visible que si vous le dessinez. L’identifiant avant l’horodatage et le nom de la voix acceptent chacun 64 caractères.
- `cueText` réunit les textes actifs dans l’ordre du fichier, sans balisage, avec un saut de ligne entre chaque texte. `cueCount` donne leur nombre. `cueId`, `cueVoice`, `cueStartMs` et `cueEndMs` décrivent la première réplique active. En l’absence de texte, les chaînes sont vides et les nombres valent zéro. L’événement `@cuechange` expose ces valeurs sur `$event`.
- Le lecteur peut afficher quatre répliques à la fois. Chaque réplique accepte 160 unités UTF-16 sur une à trois lignes, dans la limite de 255 unités pour le texte actif complet. Un intervalle inclut le début et exclut la fin. Les débuts doivent être dans l’ordre croissant ou égaux. Les sauts passent directement à l’ensemble actif de destination.
- Les régions, les directives `STYLE`, l’écriture verticale, le karaoké et le balisage libre ne sont pas pris en charge. La compilation signale les réglages inconnus. [Choisir la langue et commander le lecteur](media.md#sous-titres).
