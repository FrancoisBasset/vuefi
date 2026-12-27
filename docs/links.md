# Liens et navigation

Un lien local peut faire défiler un panneau ou déclencher une action Vue. Cliquez sur **Aller à la fin**, puis appuyez sur Entrée pour ouvrir la seconde vue.

```vue
<script setup>
const next = ref(false)
</script>
<template>
  <main>
    <section v-if="!next">
      <a href="#end">Aller à la fin</a>
      <div>
        <p v-for="i in 8" :key="i">Contrôle {{ i }}</p>
        <button id="end" @click="next = true">Continuer</button>
      </div>
    </section>
    <section v-else>
      <h2>Parcours terminé</h2>
      <button @click="next = false">Retour</button>
    </section>
  </main>
</template>
<style>
main { padding: 16px; }
section { gap: 10px; }
div { height: 130px; overflow: auto; gap: 8px; }
</style>
```

- Utilisez un identifiant unique. La cible reçoit le focus si elle est interactive. Sinon, VueFI cherche le premier contrôle de son contenu.
- Pour réutiliser plusieurs écrans, passez des composants importés à [`component :is`](reactivity.md). `v-if` retire les éléments de l’écran. `v-show` conserve les contrôles masqués.
- `<a href="/EFI/Tools/Demo.efi">Ouvrir</a>` demande au firmware de lancer une application disponible sur le volume. Prévoyez le fichier sur le support. Utilisez des exécutables de confiance. La [prévisualisation](uefi.md) indique la demande sans lancer de programme.
- Donnez un `target` au lien et le même `name` à un `iframe` pour ouvrir un fichier du projet. La [régie miniature](navigation.md) alterne entre une vidéo et un son dans le même cadre.
- `area` dans une [carte d’image](documents.md#images-et-navigation) accepte les mêmes destinations. Les URL réseau ne sont pas disponibles.

[Référence des composants](compatibility.md#html) · [Exemples complets](examples.md)
