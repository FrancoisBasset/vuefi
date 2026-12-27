# Une carte à la taille de l’écran

Copiez ce composant dans `App.vue` et lancez `npx vuefi dev`. Redimensionnez la fenêtre, puis appuyez sur **Entrée** pour changer de marée. Les hauteurs servent d’exemple. La position de la bouée suit le niveau de l’eau, même quand la carte change de taille.

![La carte à marée haute sur l’ISO lancée dans QEMU](images/tide.png)

```vue
<script setup>
const high = ref(false)
</script>
<template>
  <main>
    <article id="station">
      <header>
        <svg width="40" height="32" viewBox="0 0 40 32">
          <circle cx="20" cy="12" r="8" fill="#ed813e" />
          <path d="M1 22L10 18L20 22L30 18L39 22M1 29L10 25L20 29L30 25L39 29"
                stroke="#196880" stroke-width="3" fill="none" />
        </svg>
        <strong>MARÉES  /  L’ÎLE VERTE</strong>
      </header>
      <section id="basin" :class="{ high }">
        <div id="water" />
        <svg id="buoy" width="56" height="56" viewBox="0 0 56 56">
          <path d="M28 0L42 9L28 17L14 9Z" fill="#cc492d"/>
          <path d="M28 14V40" stroke="#173247" stroke-width="4"/>
          <path d="M18 29H38L48 45L40 53H16L8 45Z" fill="#e25135" />
          <path d="M14 36H42L46 42H10Z" fill="white"/>
        </svg>
        <div id="scale"/>
      </section>
      <footer>
        <h1>{{ high ? '4,80 m' : '1,20 m' }}</h1>
        <button id="switch" @click="high = !high">{{ high ? 'Marée basse' : 'Marée haute' }}</button>
      </footer>
    </article>
  </main>
</template>
<style>
main { justify-content: center; padding: clamp(12px, 5%, 68px); background: #e8eef4; color: #173247; }
article {
  width: min(100%, 660px); margin: 0 auto; padding: clamp(16px, 4%, 32px);
  background: white; border-radius: 16px; gap: max(12px, 2vh);
}
header { display: flex; align-items: center; gap: 3%; letter-spacing: 1px; }
#basin {
  --niveau: 20%;
  --surface: max(66px, 100% - var(--niveau));
  position: relative; height: clamp(168px, 32vh, 268px);
  background: linear-gradient(#afddeb, #ffeac1); overflow: hidden;
}
#water {
  position: absolute; inset: var(--surface) 0 0;
  background: linear-gradient(#15929d, #145873);
}
#buoy { position: absolute; inset: calc(var(--surface) - 48px) auto auto calc(50% - 28px); }
#basin.high { --niveau: 80%; }
#scale { position: absolute; inset: 5% 4% 5% auto; width: 10px; border-right: 6px dashed white; }
footer { display: grid; grid-template-columns: 1fr 1fr; gap: 3%; align-items: center; }
h1 { font-size: 30px; }
button { padding: 12px; color: white; background: #155d70; border: 0; border-radius: 6px; }
button:hover { background: #19778c; }
@media (max-width: 440px) {
  footer { grid-template-columns: 1fr; gap: 10px; }
}
</style>
```

## Lire les calculs

- `width: min(100%, 660px)` limite la largeur de la carte. Les marges automatiques partagent le reste.
- `padding: clamp(16px, 4%, 32px)` réserve 4 % de la largeur intérieure du parent sur chaque côté, avec un minimum de 16 px et un maximum de 32 px.
- La variable `--niveau` représente la hauteur de l’eau depuis le fond. `--surface` mesure la distance depuis le haut. `max()` laisse au moins 66 px de ciel pour garder la bouée visible, même sur un petit écran.
- `inset` suit l’ordre haut, droite, bas, gauche. L’eau occupe l’espace entre la surface et le bas du bassin. L’origine du dessin est 48 pixels au-dessus de la ligne de flottaison.
- Le pied de carte passe à une colonne à 440 px. Son espacement horizontal de 3 % suit sa propre largeur.

## Quelle dimension sert de base ?

| Valeur | Référence du pourcentage |
| --- | --- |
| `width`, `min-width`, `max-width` | Largeur du contenu du parent ou zone occupée dans la grille |
| `height` et ses limites | Hauteur disponible. Déclarez une hauteur au parent pour la rendre prévisible |
| `padding`, `margin` | Largeur du contenu du parent, y compris pour le haut et le bas. Dans une grille, largeur des pistes occupées et des espaces entre elles |
| `column-gap`, `row-gap` | Largeur et hauteur du contenu, respectivement. Sur une hauteur automatique indéterminée, la partie en pourcentage de l’espacement vertical vaut zéro |
| `inset` et ses côtés | Largeur pour gauche et droite, hauteur pour haut et bas. Avec `fixed`, le repère est l’écran. Avec `absolute`, c’est le premier ancêtre positionné ou la racine |

En grille, la mesure intrinsèque précède le calcul des pourcentages. Dans une table, le padding relatif des cellules utilise la largeur intérieure de la table. Le moteur ne fusionne pas les marges. Utilisez `box-sizing: border-box` pour inclure explicitement les bords et le padding dans une largeur.

## Syntaxe et limites

- Utilisez `px`, `em`, `rem`, `vw`, `vh` et `%`. Le compilateur vérifie les unités avant de produire les calculs natifs. `min()` et `max()` acceptent plusieurs arguments compatibles. Dans `clamp(minimum, valeur, maximum)`, le minimum l’emporte si les bornes se croisent. L’une ou l’autre borne peut valoir `none`.
- Les comparaisons sont admises dans les dimensions, leurs limites, `flex-basis`, les espacements et les décalages. La taille des polices, les pistes de grille et les valeurs de `@keyframes` ont leurs propres syntaxes. Une transition entre longueurs calculées dépendant du parent passe à la valeur finale en fin de transition.
- Pour une liaison simple, écrivez `:style="{ paddingLeft: amount + '%', columnGap: gap + '%' }"`. Les liaisons numériques utilisent des entiers. Pour une expression composée, utilisez une variable CSS littérale, une classe ou une condition entre deux chaînes littérales.
- Un calcul accepte 64 valeurs et groupes et 12 niveaux d’imbrication. Les termes d’une somme sont limités à ±8 192 px, ±256 em et ±500 pour les pourcentages et unités de fenêtre. L’espacement final est borné à 4 096 px par côté. Seules les marges et les positions acceptent un résultat négatif. Les positions sont arrondies au pixel.

Pour les règles utilisées ici, voir les [comparaisons de CSS Values](https://www.w3.org/TR/css-values-4/#comp-func), le [modèle de boîte](https://www.w3.org/TR/css-box-3/), les [espacements](https://www.w3.org/TR/css-align-3/#gaps) et les [décalages](https://www.w3.org/TR/css-position-3/#insets).
