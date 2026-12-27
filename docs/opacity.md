# Rendre un groupe translucide

Une couleur `rgba()` rend une surface translucide. `opacity` règle l’opacité de tout l’élément, enfants compris. Une vignette opaque placée sur un tracé continue donc de masquer le trait, même quand on atténue le groupe entier.

## Estomper un itinéraire

Copiez cet exemple dans `App.vue`. Déplacez le curseur avec **←** et **→** ou avec la souris. **Fin** montre l’itinéraire à pleine opacité, **Début** le masque. Le nom du port et le tracé s’estompent ensemble. Le pourcentage reste toujours lisible.

```vue
<script setup>
const level = ref(50)
</script>
<template>
  <main>
    <article id="card">
      <h2>Traversée du golfe</h2>
      <section>
        <div id="route" :style="{ opacity: level / 100 }">
          <svg width="336" height="152">
            <path d="M22 124 C100 132 104 24 195 64 S255 30 314 28"
                  fill="none" stroke="#0859ae" stroke-width="8"/>
            <circle cx="22" cy="124" r="11" fill="#194270"/>
            <circle cx="314" cy="28" r="11" fill="#194270"/>
          </svg>
          <strong id="port">Port-Louis</strong>
        </div>
      </section>
      <footer>
        <input id="fade" type="range" min="0" max="100" step="10"
               v-model="level" autofocus aria-label="Opacité"/>
        <output>{{ level }} %</output>
      </footer>
    </article>
  </main>
</template>
<style>
main { padding: 24px; background: #e8eef4; color: #172f46; }
article { width: 376px; padding: 20px; gap: 16px; border-radius: 12px; background: white; }
section { height: 152px; background: #d6edf0; }
#route { position: relative; }
strong { position: absolute; left: 110px; top: 45px; text-align: center;
  width: 116px; padding: 9px; border-radius: 6px; background: #ffc252; }
footer { display: flex; align-items: center; gap: 16px; }
input { flex: 1; accent-color: #0859ae; }
output { width: 60px; text-align: right; }
</style>
```

Le SVG et le libellé sont dans la même boîte. Pour atténuer seulement la courbe, déplacez `:style` sur le SVG. Pour rendre uniquement le fond du libellé translucide, utilisez `background: rgba(255, 194, 82, 0.6)` sur `strong`.

## Calcul et mémoire

- Les valeurs CSS vont de `0` à `1` ou de `0%` à `100%`. Utilisez `:style="{ opacity: level / 100 }"` pour un niveau entier réactif. Les [animations et transitions](motion.md) interpolent la même propriété.
- Le moteur compose les surfaces, images, textes et enfants en premier. Il applique les filtres et transformations, puis mélange chaque pixel du groupe avec le fond. Les canaux sont quantifiés sur huit bits. [Principe de l’opacité de groupe dans CSS Color](https://www.w3.org/TR/css-color-4/#transparency).
- `opacity: 0` garde la boîte, sa place et ses interactions. Pour neutraliser le pointage, utilisez `pointer-events: none`. Pour retirer l’élément de la mise en page, utilisez `v-show` ou `v-if`.
- Le moteur réserve sa mémoire de travail quand il rencontre un groupe à composer. La réserve est réutilisée entre les images et libérée avant le lancement d’un autre EFI et à la fermeture de l’application. Les boîtes imbriquées partagent une limite de deux surfaces d’écran, avec un plafond de 32 Mio dans le firmware. Un dépassement demande de réduire les surfaces ou l’imbrication.
- Les fenêtres modales, menus flottants, barres de défilement et infobulles ont leur propre passe de rendu. Appliquez l’effet au contenu de la fenêtre si vous souhaitez l’atténuer.
