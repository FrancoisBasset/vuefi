# Sélectionner le texte d’une page

Cliquez sur le code de vol, appuyez sur **Ctrl+C** puis cliquez dans le champ et utilisez **Ctrl+V**. Essayez aussi de glisser depuis le nom du vol jusqu’à la porte. La consigne placée au milieu reste hors du texte copié.

![Dans QEMU, les trois lignes sélectionnées et le code collé dans le champ](images/selection.png)

```vue
<script setup>
const article = ref(null)
const memo = ref('')
const copies = ref(0)
</script>
<template>
  <main>
    <section id="station">
      <header>
        <svg width="128" height="22" viewBox="0 0 128 22">
          <path d="M7 11 H100" stroke="#7195ad" stroke-dasharray="3 4" />
          <circle cx="7" cy="11" r="5" fill="#18756b"/>
          <path d="M100 0 L126 11 L100 22 L104 13 L119 11 L104 9 Z" fill="#18756b"/>
        </svg>
        <strong>CARTE DE VOL</strong>
      </header>
      <h1>Note de mission</h1>
      <article ref="article" id="card" @copy="copies++">
        <p id="first">Vol <strong id="flight">ORION</strong> à 12 h.</p>
        <p id="code">FR-2418</p>
        <p id="tip">Sélectionnez le code en un clic.</p>
        <p id="last">Porte 6</p>
      </article>
      <nav>
        <button @click="article.value.copy()">Copier la note</button>
        <input id="memo" v-model="memo" placeholder="Coller ici" />
      </nav>
      <p id="status">Copies {{ copies }} · {{ uefi.selection.length }} caractères</p>
      <pre id="result">[{{ uefi.clipboard }}]</pre>
    </section>
  </main>
</template>
<style>
main { padding: 28px; background: #e8eef4; color: #172f42; }
section { width: 468px; max-width: 100%; padding: 24px; gap: 14px;
  background: white; border-radius: 14px; }
header, nav { display: flex; align-items: center; gap: 12px; }
header { justify-content: space-between; color: #18756b; letter-spacing: 1px; }
article { user-select: contain; padding: 18px; background: #e9f5ef;
  border-radius: 8px; gap: 8px; font-size: 19px; }
#code { user-select: all; color: #155e54; font-family: monospace;
  font-size: 24px; font-weight: bold; cursor: text; }
#tip, #status, #result { user-select: none; font-size: 15px; color: #506578; }
button, input { height: 40px; border-radius: 6px; padding: 8px 14px; }
button { color: white; background: #155e54; border: 0; }
input { flex: 1; min-width: 0; border: 1px solid #9db3c3; }
pre { background: #f3f6f9; padding: 10px; white-space: pre-wrap; min-height: 78px; }
</style>
```

Le bouton utilise `article.value.copy()` pour copier le groupe des trois lignes. La zone entre crochets montre le presse-papiers de cette application. Pour sélectionner le groupe sans le copier, utilisez `article.value.select()`.

## Règles CSS

| Valeur de `user-select` | Effet |
| --- | --- |
| `auto` | Suit la restriction du parent ou autorise une sélection ordinaire. |
| `text` | Sélection des caractères et des mots, même dans un groupe marqué `none`. |
| `all` | Sélection du groupe en un clic. Un glissement qui atteint un de ses libellés incorpore le groupe entier. |
| `none` | Ignore ce texte lors du glissement et de la copie. Cliquer sur la consigne conserve la sélection en cours. |
| `contain` | Quand la sélection démarre dans la boîte, elle y reste. **Ctrl+A** étend la sélection à ce groupe. |

- Faites glisser dans les deux sens. Double-cliquez sur un mot pour le sélectionner. **Maj+clic** déplace l’extrémité. **Échap** efface la sélection avant de quitter. Une référence pointée dans une boucle suit sa clé. Si une extrémité disparaît, la sélection est effacée.
- Le texte est copié dans l’ordre logique du template. Les changements de style et les retours automatiques ne créent pas de saut de ligne. Deux paragraphes sont séparés par un saut de ligne. Deux cellules d’une même ligne de tableau sont séparées par une tabulation.
- `uefi.selection` contient le texte sélectionné dans la page. Les événements `@select` et `@copy` remontent depuis le point de départ. Sur un libellé, `$event.target.selectionStart` et `selectionEnd` sont les bornes locales en unités UTF-16. Utilisez `@copy.prevent` pour personnaliser la copie avec `uefi.copy(texte)`.
- Une sélection dépassant le [budget de texte](input.md#sélection-et-presse-papiers) expose son préfixe et `uefi.selectionTruncated` vaut vrai. Le presse-papiers reprend le même préfixe, sans couper un pictogramme en deux.
- Le compilateur active la sélection du document lorsqu’il rencontre ces styles, ces méthodes sur un groupe, ces propriétés, un gestionnaire de copie ou sélection sur la page, ou un champ de texte usuel. Pour la demander dans une page de lecture seule, écrivez `main { user-select: text; }`.

## Périmètre

Les champs conservent leur [sélection propre](input.md). Les boutons, le contenu généré, les objets à déplacer, le texte du Canvas, des SVG et des sous-titres ne font pas partie de la sélection du document. La sélection reste dans la vue locale et n’accède jamais au presse-papiers du système hôte. Elle suit les caractères affichés après transformation de casse. Le défilement automatique pendant le glissement n’est pas pris en charge.

[Interaction CSS](https://www.w3.org/TR/css-ui-4/#content-selection) · [Champs de saisie](fields.md) · [Unicode](unicode.md)
