# Dates, heures et couleurs

Sur la date du 31 janvier, appuyez sur Entrée, Page suivante, puis Entrée. Le calendrier ramène le jour à la fin de février. Modifiez la couleur pour changer le fond de l’échantillon.

```vue
<script setup>
const day = ref('2024-01-31')
const hour = ref('10:30')
const ink = ref('#1c7561')
</script>

<template>
  <main>
    <label for="date">Jour</label>
    <input id="date" type="date" v-model="day" />
    <label for="time">Heure</label>
    <input id="time" type="time" v-model="hour" />
    <label for="ink">Repère</label>
    <input id="ink" type="color" v-model="ink" />
    <div :style="{ backgroundColor: ink }"></div>
    <output>{{ day }} à {{ hour }} · {{ ink }}</output>
  </main>
</template>

<style>
main { padding: 18px; gap: 8px; }
div { width: 120px; height: 24px; }
</style>
```

| Champ | Exemple de valeur | Choisir au clavier |
| --- | --- | --- |
| `date` | `2024-02-29` | Flèches pour le jour, Page précédente ou suivante pour le mois. |
| `month` | `2024-02` | Mois dans la grille, déplacement par année. |
| `week` | `2026-W08` | Semaine ISO et année de cette semaine. |
| `time` | `17:30:45` | Haut et Bas pour la partie, Gauche et Droite pour la valeur dans le panneau. |
| `datetime-local` | `2024-02-29T10:00` | Validez d’abord le jour, puis réglez l’heure. |
| `color` | `#42b883` | Flèches dans la palette, Page suivante pour régler les trois canaux. |

Cliquez sur le sélecteur au bord du champ pour ouvrir le panneau. Vous pouvez ajuster les curseurs à la souris. Entrée valide le brouillon. Échap l’abandonne. Les dates ne modifient jamais l’horloge du firmware. Voir les [six sélecteurs en contexte](../examples/widgets/Pickers.vue).

[Référence des composants](compatibility.md#html) · [Exemples complets](examples.md)
