# Pictogrammes et texte Unicode

Un symbole dans le code source peut servir de repère dans un bouton, un menu, un message de statut ou un dessin. Le compilateur extrait les contours et prépare des masques monochromes. La couleur vient du style du texte ou du pinceau Canvas.

## Journal de vol

Copiez ce composant dans `App.vue`. **Entrée** fait défiler les étapes. **Tab** place le curseur dans le nom du vol. **Fin** puis **Retour arrière** retirent la fusée d’un seul geste. L’icône du panneau de droite suit le changement d’étape.

```vue
<script setup>
const step = ref(0)
const name = ref('Ariane 🚀')
const icons = ['🔧', '📡', '🌍']
const labels = ['Préparation', 'Transmission', 'En orbite']
</script>

<template>
  <main>
    <section id="flight">
      <header>JOURNAL DE VOL</header>
      <article>
        <div>
          <p>Étape {{ step + 1 }} / 3</p>
          <h1>{{ labels[step] }}</h1>
          <button @click="step = (step + 1) % 3">Étape suivante →</button>
        </div>
        <span id="icon">{{ icons[step] }}</span>
      </article>
      <label for="flight-name">Nom du vol · 8 caractères maximum</label>
      <input id="flight-name" v-model="name" maxlength="16" required pattern=".{1,8}" />
      <footer>✦  {{ name }}   ·   {{ labels[step] }}</footer>
    </section>
  </main>
</template>

<style>
main { background: #e4e6eb; padding: 32px; }
section { width: 510px; max-width: 100%; padding: 24px; background: #fafbfd; color: #1b2544; }
header { font-size: 13px; letter-spacing: 3px; font-weight: bold; }
header::before { content: "\2699\fe0f  "; color: #02634d; }
article { display: flex; align-items: center; margin: 20px 0 24px; }
article div { flex: 1; }
p, label { color: #435274; font-size: 15px; }
h1 { font-size: 29px; margin: 4px 0 14px; }
button { padding: 10px 16px; background: #1b2544; color: white; border: 0; border-radius: 6px; }
#icon { width: 124px; height: 124px; border-radius: 62px; background: #c9efdf;
        color: #075f50; font-size: 72px; line-height: 124px; text-align: center; }
input { width: 100%; font-size: 20px; margin: 6px 0 16px; padding: 10px; }
input:invalid { border: 2px solid #b42c38; background: #fff3f1; }
footer { font-size: 16px; color: #02634d; }
</style>
```

![Étape Transmission, avec antenne et nom modifiable dans QEMU](images/flight-log.png)

## Choix des caractères

Les caractères latins, grecs et cyrilliques utilisent Inter. Pour les symboles, VueFI peut aussi employer [Noto Emoji](https://github.com/googlefonts/noto-emoji) et [Noto Sans Symbols 2](https://github.com/notofonts/symbols). Le compilateur conserve les fichiers WOFF sur la machine de développement. Les glyphes supplémentaires sont partagés par les textes d’une même famille, taille et graisse. Les [mentions de licence](../THIRD_PARTY.md) sont dans l’exécutable.

- Un caractère peut être écrit directement, par une référence numérique HTML comme `&#x1F680;` ou dans `content` avec une échappée CSS comme `"\1F680"`. Une [police locale](styles.md#polices-locales) peut proposer d’autres glyphes.
- Les chaînes et chemins de fichiers utilisent des unités UTF-16. Comme en JavaScript, `'🚀'.length` vaut 2. Le rendu, la sélection, la suppression et le presse-papiers interne gardent les deux unités ensemble. `maxlength` tient compte des deux. Le chemin de fichier conserve le texte d’origine.
- Les sélecteurs de présentation U+FE0E et U+FE0F restent attachés au pictogramme précédent. Les deux variantes ont le même tracé monochrome. Un symbole peut être utilisé dans les libellés, les sous-titres WebVTT, le texte SVG et `fillText`.
- Les symboles disponibles dans une application dépendent du code compilé. Un symbole inconnu reçu du firmware apparaît comme un point d’interrogation. Un littéral sans glyphe produit une erreur à la compilation. La saisie au clavier reste limitée aux touches que fournit le firmware. La validation par [`pattern`](validation.md#formats-reconnus-par-pattern) compte des points de code. Dans le journal, la fusée occupe une position sur les huit prévues par le motif. Ajoutez une lettre à la fin du nom initial pour voir la bordure passer au rouge.

Les familles composées avec un caractère de jonction, les drapeaux à deux indicateurs régionaux, les modificateurs de teint et les polices emoji couleur ne sont pas pris en charge. Pour ces illustrations, utilisez une [image locale](images.md). Le rendu ne remplace pas un moteur de composition de texte complexe.
