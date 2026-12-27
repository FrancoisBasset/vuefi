# Ajouter du contenu avec CSS

Utilisez `::before` et `::after` pour dessiner un voyant, encadrer un titre ou rappeler un état déjà visible dans l’application. Leur texte et leur style suivent les mêmes changements de données que la balise d’origine.

## Compter les relevés d’une station

Copiez ce composant dans `App.vue`. Appuyez sur **Entrée** deux fois. La pastille passe au vert au premier relevé et le compteur avance sans déplacer le focus. **Tab** puis **Entrée** remettent la station à zéro.

```vue
<script setup>
const samples = ref(0)
</script>
<template>
  <main>
    <section id="station" :class="{ live: samples > 0 }">
      <header data-site="Brest">Bouée 07</header>
      <h1>{{ samples ? 'En service' : 'En attente' }}</h1>
      <nav>
        <button id="sample" :data-count="samples" autofocus
                @click="samples++">Relever</button>
        <button @click="samples = 0">Effacer</button>
      </nav>
    </section>
  </main>
</template>
<style>
main { padding: 24px; background: #e8eef4; color: #152e43; }
section { width: 388px; max-width: 100%; padding: 24px; gap: 16px;
  background: white; border-radius: 12px; --signal: #ce7935; }
.live { --signal: #14825e; }
header, h1, nav, button { display: flex; align-items: center; gap: 12px; }
header { color: #526a81; }
header::after { content: attr(data-site); margin-left: auto; }
h1::before { content: ""; width: 14px; height: 14px;
  border-radius: 50%; background: var(--signal); }
button { padding: 8px 14px; border: 0; border-radius: 6px;
  background: #e8eef4; color: #152e43; }
#sample { background: #174e78; color: white; }
#sample::after { content: attr(data-count); background: white;
  padding: 2px 6px; border-radius: 5px; color: #174e78; }
</style>
```

Le voyant est un rectangle vide aux angles arrondis. Sa couleur vient d’une variable héritée de `section`. Le nombre vient de `:data-count`. Cliquer sur ce nombre a le même effet que cliquer sur le libellé du bouton. Le contenu ajouté ne reçoit jamais le focus.

## Règles à retenir

- Terminez le sélecteur par `::before` ou `::after`. Par exemple, `button:focus::after` dépend du focus du bouton. La cascade tient compte des classes, de `:has()`, de `@media` et de `!important`.
- `content: "Note " attr(data-n)` combine du texte et des attributs de la même balise, dans l’ordre indiqué. Un attribut absent donne du texte vide. Les chaînes acceptent les guillemets simples ou doubles et les échappements CSS, par exemple `"\2192 "` pour une flèche.
- Pour afficher une expression Vue, stockez-la dans un attribut `:data-…`. Les attributs littéraux sont acceptés, ainsi que les liaisons de `id`, `lang`, `title`, `name`, `role` et `aria-label`. La valeur produite reste du texte.
- `content: ""` crée une boîte, utile pour une forme ou une image de fond. Sans `content`, ou avec `none` ou `normal`, aucune boîte n’est créée. Le positionnement absolu la retire du flux.
- Ces boîtes participent à la mise en page et au budget de 512 éléments. Elles ne comptent pas pour `:empty`, `:nth-child()`, les sélecteurs de frères ou les relations de `:has()`. Les fragments de texte anonymes ne sont pas des balises `span`.
- Utilisez un conteneur autour d’un média, d’un champ, d’un SVG, d’un Canvas ou d’un objet intégré. Dans un tableau, ciblez les cellules ou la légende. Les pseudo-éléments de cette version visent les boîtes et libellés, hors structures spécialisées et choix d’un `select`.
- Jusqu’à 32 fragments par valeur. Les compteurs CSS, les guillemets automatiques, `url()` dans `content` et les conversions de type de `attr()` sont exclus. Utilisez `background-image` pour une icône et une vraie balise pour un contrôle ou une information indispensable.

[Guide des sélecteurs](selectors.md) · [Styles](styles.md) · [Définition W3C des pseudo-éléments générés](https://www.w3.org/TR/css-pseudo-4/#generated-content)
