# Superposer une commande à une vidéo

Un bouton en `position: absolute` peut rester au centre d’un film, ou rejoindre un angle, sans déplacer l’image. Ce lecteur utilise deux repères indépendants. Une rangée flex aligne la commande de lecture. Une grille place un trait sous le chapitre actif.

## Un lecteur à trois chapitres

Créez un projet avec `npx vuefi new cadre -t testcard -y`. Conservez `card.mp4` et remplacez `App.vue` par ce composant. Lancez `npx vuefi dev` dans le dossier du projet. La vidéo de six secondes reste muette pour cet exercice.

```vue
<script setup>
const film = ref(null)
const angle = ref(false)
const actif = ref(false)
const temps = ref(0)

function chapitre(ms) {
  film.value.pause()
  film.value.seekMs(ms)
  temps.value = ms
}
</script>
<template>
  <main @keydown.d.prevent="angle = !angle" @keydown.v.prevent="film.toggle()"
        @keydown.a.prevent="chapitre(0)" @keydown.b.prevent="chapitre(2000)"
        @keydown.c.prevent="chapitre(4000)">
    <article id="player">
      <header>
        <h1>Plan de contrôle</h1>
        <span>{{ temps / 1000 }} s / 6 s</span>
      </header>
      <section id="stage" :class="{ angle }">
        <video ref="film" id="movie" src="card.mp4" direct loop muted
               @play="actif = true" @pause="actif = false"
               @timeupdate="temps = $event.currentTimeMs" />
        <button id="toggle" @click="film.toggle()">{{ actif ? 'V · Pause' : 'V · Lecture' }}</button>
      </section>
      <nav>
        <button id="a" @click="chapitre(0)">A · 0 s</button>
        <button id="b" @click="chapitre(2000)">B · 2 s</button>
        <button id="c" @click="chapitre(4000)">C · 4 s</button>
        <span id="marker" :class="{ second: temps >= 2000, third: temps >= 4000 }" />
      </nav>
      <button id="move" @click="angle = !angle">
        {{ angle ? 'D · Recentrer la commande' : 'D · Dégager l’image' }}
      </button>
    </article>
  </main>
</template>
<style>
main { align-items: center; justify-content: center; background: #e8eef4; color: #172936; }
article { background: white; width: 432px; max-width: 100%; padding: 24px; gap: 16px; }
header { display: flex; justify-content: space-between; align-items: center; }
h1 { font-size: 22px; }
section {
  position: relative; display: flex; justify-content: center;
  align-items: center; width: 100%; aspect-ratio: 16 / 9;
}
video { width: 100%; height: 100%; object-fit: contain; }
button { border: 0; padding: 10px 8px; background: #edf2f6; color: #172936; }
#toggle {
  position: absolute; z-index: 1; margin: 12px; width: 112px;
  background: #102b40; color: white; border-radius: 6px;
}
.angle { justify-content: flex-end; align-items: flex-end; }
nav { position: relative; display: grid; grid-template: 44px / repeat(3, 1fr); gap: 6px; }
#marker {
  position: absolute; grid-row: 1 / 2; grid-column: 1 / span 1;
  inset: auto 0 0; height: 4px; background: #007966;
}
#marker.second { grid-column: 2 / span 1; }
#marker.third { grid-column: 3 / span 1; }
#move { width: 100%; background: #dcf4ea; color: #145748; }
</style>
```

Cliquez sur **Lecture** ou appuyez sur **V**. La barre verte change de colonne toutes les deux secondes. Les touches **A**, **B** et **C** mettent la vidéo en pause au début du chapitre choisi. La touche **D** libère le centre de l’image, même pendant la lecture. Le même bouton garde le focus. Pour essayer l’exécutable natif, lancez `npx vuefi run`.

## Quel cadre est utilisé ?

- `position: relative` réserve la place de l’élément et fournit un cadre à ses descendants absolus. `position: absolute` retire la boîte du calcul des rangées, des espacements et des pistes. Les pourcentages utilisent le cadre du premier ancêtre positionné, ou celui de la racine. Avec un `box-sizing` explicite, son bord intérieur sert d’origine. En mode classique, la bordure se superpose à la boîte.
- Si les deux décalages d’un axe valent `auto`, le parent direct détermine le point d’attache. Dans un conteneur flex, le moteur place la commande comme si elle était seule, avec `justify-content` et `align-self` ou `align-items`. Les marges automatiques comptent pour zéro. Les sens inversés sont pris en compte. Dans une grille, utilisez `place-self`. Dans un bloc explicite, la commande commence après le bloc précédent.
- Avec un seul décalage défini, ce côté est prioritaire. Par exemple, `right: 12px` conserve le bord droit et laisse le parent flex régler la hauteur. Sur deux côtés définis, une boîte ordinaire à taille automatique peut s’étirer. Pour la centrer, combinez `inset: 0` avec une taille et `margin: auto`, ou utilisez `place-self: center`.
- Dans une grille positionnée, `grid-area` ou les lignes de `grid-row` et `grid-column` définissent la zone de référence. Un bord de grille laissé à `auto` utilise le bord du cadre. Une ligne inexistante se comporte comme `auto`, sans créer de piste. Pour viser exactement la deuxième colonne, utilisez `2 / 3` ou `2 / span 1`. Le trait de chapitre ne détourne aucune des trois cellules des boutons.
- `position: fixed` prend l’écran comme référence pour les longueurs et les décalages définis. En l’absence de décalage, le point d’attache flex ou grille se calcule avant le défilement. Pour garder une commande visible dans une liste, voir aussi [les en-têtes fixes](table.md).

Les axes sont horizontaux et verticaux. Le flux classique de VueFI et les lignes de texte ne calculent pas la position hypothétique d’un bloc CSS. Précisez un décalage dans ces cas. Un dépassement de boîte absolue n’agrandit pas l’étendue de défilement du parent. Les transformations graphiques ne créent pas de nouveau cadre de positionnement.

Les règles s’inspirent du [positionnement CSS](https://www.w3.org/TR/css-position-3/#staticpos-rect), de [Flexbox](https://www.w3.org/TR/css-flexbox-1/#abspos-items), des [lignes de grille](https://www.w3.org/TR/css-grid-2/#abspos) et de [l’alignement des boîtes](https://www.w3.org/TR/css-align-3/). Voir aussi [les couleurs et alignements](alignment.md) et [l’API du lecteur](media.md).
