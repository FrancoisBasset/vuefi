# Animer l’interface

Créez un projet avec `npx vuefi new piste -t motion`. Dans [Form and time](../examples/motion/App.vue), appuyez sur Entrée pour lancer les trois formes. Une deuxième pression suspend la course. **R** la remet à zéro. L’arrivée est signalée par `@animationend`.

## Une transition au survol et une animation au clic

```vue
<script setup>
const busy = ref(false)
</script>
<template>
  <main>
    <button @click="busy = !busy">{{ busy ? 'Arrêter' : 'Démarrer' }}</button>
    <div v-if="busy" class="signal" />
  </main>
</template>
<style>
button {
  background: #42b883;
  transition: background-color 200ms ease;
}
button:hover { background: #359469; }
.signal {
  width: 36px;
  height: 36px;
  margin: 20px;
  background: #19516e;
  border-radius: 8px;
  animation: pulse 800ms ease-in-out infinite alternate;
}
@keyframes pulse {
  from { opacity: 0.3; transform: scale(0.7) rotate(0deg); }
  to { opacity: 1; transform: scale(1) rotate(90deg); }
}
</style>
```

Le moteur garde le temps écoulé en millisecondes. Dans le firmware x86-64, un compteur de temps calibré au démarrage fournit les intervalles entre deux passages de la boucle, même si le transfert d’une image a retardé un événement. L’aperçu avance avec les deltas de son horloge. Les animations CSS, les minuteries, les lecteurs et les entrées partagent cette boucle.

## Propriétés animées

- `transition: background-color 200ms ease, transform 150ms linear 40ms` indique une durée, une accélération et un délai facultatif pour chaque propriété. Un survol interrompu repart de la valeur visible. Douze transitions par élément au maximum. Vous pouvez aussi définir une courbe `cubic-bezier(0.4, 0, 0.2, 1)` avec quatre coordonnées comprises entre 0 et 1.
- `@keyframes nom` contient des règles `from`, `to` ou des pourcentages, avec au plus 32 positions. Utilisez des valeurs littérales. Une propriété absente des extrémités reprend sa valeur de base.
- `animation: nom 1s linear 200ms 2 alternate both` applique une seule animation à l’élément. La durée est obligatoire. Le délai par défaut est 0. Le nombre de passages vaut 1 par défaut, ou `infinite`. Directions `normal`, `reverse`, `alternate` et `alternate-reverse`. Remplissage `none`, `backwards`, `forwards` et `both`.
- `animation-play-state: paused` gèle la pose, `running` reprend au même endroit. Les courbes disponibles sont `linear`, `ease`, `ease-in`, `ease-out`, `ease-in-out`, `step-start` et `step-end`.
- Les durées et délais se donnent en `ms` ou `s`, jusqu’à une heure. Les événements `@animationstart`, `@animationiteration` et `@animationend` concernent l’élément animé. `@transitionstart` et `@transitionend` signalent le début et la fin du groupe de transitions de l’élément. Les tours manqués pendant une image lente sont regroupés.
- Les valeurs interpolées couvrent `opacity`, `color`, `background-color`, `border-color`, `border-width`, `border-radius` uniforme, `letter-spacing`, `width`, `height`, `left`, `right`, `top`, `bottom`, `filter` et `transform`. Pour les dimensions, utilisez les mêmes unités aux deux extrémités et évitez `auto`. Pour le fond, utilisez une couleur unie.

## Entrée et sortie d’un élément

```vue
<script setup>
const visible = ref(false)
</script>
<template>
  <main>
    <button @click="visible = !visible">Afficher ou masquer</button>
    <Transition name="fade" duration="250">
      <p v-if="visible">Le message reste en place pendant la sortie.</p>
    </Transition>
  </main>
</template>
<style>
.fade-enter-active, .fade-leave-active { transition: opacity 180ms ease; }
.fade-enter-from, .fade-leave-to { opacity: 0; }
</style>
```

Placez un seul enfant natif avec `v-if` ou `v-show` dans `Transition`, en dehors d’une boucle et à l’intérieur d’une racine stable. Le nom vaut `v` par défaut. Les classes suffixées `-enter-from`, `-enter-active`, `-enter-to` et leurs équivalents `-leave-` sont temporaires. `appear` inclut le premier affichage. La fenêtre active vaut 200 ms par défaut. Réservez dans `duration` le délai CSS, la durée de l’effet et une image pour passer de la pose initiale à la pose cible. L’enfant sortant cesse de recevoir les clics.

## Transformations et effets

- `transform: translate(10px, 20%) rotate(45deg) scale(1.2)` déplace le centre, applique une rotation et change l’échelle. Les appels `translateX`, `translateY`, `scaleX`, `scaleY`, `skewX` et `skewY` sont aussi disponibles. La translation accepte des pixels et des pourcentages de la taille propre. La rotation accepte `deg`, `turn` et `rad`. Les composantes suivent cet ordre fixe, indépendamment de l’ordre écrit.
- `transform-origin: left center` fixe le pivot. Utilisez deux mots-clés ou pourcentages. Le centre est le pivot par défaut. La boîte d’origine reste réservée et les clics sont reprojetés.
- `filter: grayscale(60%) contrast(1.2)` agit sur le groupe avec ses descendants. `brightness`, `saturate`, `sepia`, `hue-rotate`, `drop-shadow` et `invert` sont également disponibles. `blur(4px)` applique un filtre séparable, jusqu’à 64 pixels. `backdrop-filter: blur(8px)` agit sur les pixels sous le panneau. Les effets ont un ordre interne fixe.
- Les transformations et filtres se font par logiciel. Le rendu utilise le rectangle source visible à l’écran, avec échantillonnage au pixel le plus proche. Les pixels déjà hors écran ne peuvent pas réapparaître par rotation. Le budget simultané des surfaces imbriquées dans le firmware est de deux écrans, au plus 32 Mio. Une scène plus complexe doit réduire les surfaces ou l’imbrication.

Pour limiter le travail par image, préférez des zones petites et laissez les cycles finis s’arrêter. La [composition de groupe](opacity.md) réserve l’espace de travail à la demande. Les éléments opaques sans filtre, rotation ni mise à l’échelle se dessinent directement.
