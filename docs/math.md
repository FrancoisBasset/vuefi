# Formules MathML

Le moteur positionne chaque opérande dans une boîte. Ici, le numérateur change sans que le développeur ait à calculer sa position. Cliquez sur **Ajouter** pour allonger la fraction.

```vue
<script setup>
const n = ref(8)
</script>
<template>
  <main>
    <h2>Échantillonnage</h2>
    <math display="block">
      <mi>r</mi><mo>=</mo>
      <mfrac>
        <mrow><mn>{{ n }}</mn><mo>+</mo><mn>1</mn></mrow>
        <msqrt><mn>16</mn></msqrt>
      </mfrac>
    </math>
    <button @click="n++">Ajouter</button>
  </main>
</template>
<style>
main { padding: 20px; gap: 12px; }
math { font-size: 24px; color: #244253; }
</style>
```

Les balises `mi`, `mn` et `mo` contiennent un identifiant, un nombre et un opérateur. Utilisez `mtext` pour une légende et `mrow` pour réunir plusieurs termes en un opérande. Une fraction exige deux enfants stables. Mettez les conditions et les boucles à l’intérieur d’un groupe.

`msup` et `msub` placent un exposant et un indice. `mtable`, `mtr` et `mtd` composent des matrices simples. La [liste des éléments](compatibility.md#mathml) précise le périmètre. Calculez une éventuelle valeur numérique dans le script.

[Référence des composants](compatibility.md#html) · [Exemples complets](examples.md)
