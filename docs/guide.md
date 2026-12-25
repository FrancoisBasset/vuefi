# Votre première application VueFI

Un ordinateur doté d’un firmware UEFI sait lancer des programmes avant de charger un système d’exploitation. VueFI permet d’écrire un de ces programmes dans un fichier `App.vue`. Une fois compilé, le fichier `.EFI` contient à lui seul le code, la police et les images de l’application.

[Référence du langage](syntax.md) · [Services UEFI](uefi.md) · [Huit exemples](examples.md) · [Architecture](architecture.md) · [Contribuer](../CONTRIBUTING.md)

## 1. Installer le framework

Vous avez besoin de Node.js à partir de 20.19 et de npm. Vérifiez votre installation avec `node --version` et `npm --version`. La chaîne de compilation Zig, qui fournit Clang et LLD, arrive avec les dépendances npm. Prévoyez environ 420 Mio pour une installation Linux x64. Aucun SDK firmware à configurer.

Installez [VueFI 0.1.0 depuis GitHub](https://github.com/FrancoisBasset/vuefi/releases/tag/v0.1.0) dans un nouveau répertoire de travail. Cette commande utilise Git et npm.

```sh
mkdir atelier
cd atelier
npm init -y
npm install FrancoisBasset/vuefi#v0.1.0
npx vuefi doctor
```

Sans Git, téléchargez [vuefi-0.1.0.tgz](https://github.com/FrancoisBasset/vuefi/releases/download/v0.1.0/vuefi-0.1.0.tgz) dans `atelier`, puis remplacez la ligne d’installation par `npm install ./vuefi-0.1.0.tgz`. Avec un clone Git, utilisez `npm ci` à la racine du dépôt puis `npm run dev` pour ouvrir le serveur de l’exemple compteur, ou `node bin/vuefi.js help` pour voir toutes les commandes.

Vous souhaitez d’abord essayer les applications ? Décompressez [la galerie x64](https://github.com/FrancoisBasset/vuefi/releases/download/v0.1.0/vuefi-gallery-x64.zip) et suivez le fichier `README.txt` pour lancer les huit exemples dans QEMU. Cette méthode ne nécessite ni Node.js ni compilation.

Le paquet de compilation déclare des binaires x64 et arm64 pour Linux, macOS et Windows. La configuration vérifiée localement est Linux x64. **La cible produite est toujours UEFI x86-64**, indépendamment du processeur du poste de développement.

## 2. Créer un projet

```sh
npx vuefi new
```

Donnez un nom au projet puis saisissez le numéro ou le nom du modèle. Choisissez `counter` pour commencer. Pour retrouver exactement le même projet dans un script, lancez directement la commande suivante.

```sh
npx vuefi new my-first-app --template counter --yes
cd my-first-app
npx vuefi dev
```

La CLI refuse d’écraser un répertoire existant. Le nom accepte 1 à 64 lettres minuscules, chiffres, tirets ou soulignements et commence par une lettre ou un chiffre. Le projet peut utiliser l’installation npm de son répertoire parent dès sa création. Son `package.json` déclare la version exacte de VueFI utilisée pour le créer. Si vous déplacez le dossier, exécutez `npm install` dedans et conservez son `package-lock.json` pour figer les dépendances.

## 3. Faire sa première modification

Ouvrez l’adresse locale affichée, habituellement `http://127.0.0.1:5173`. Appuyez trois fois sur Entrée. Dans `App.vue`, changez la couleur du panneau de `#191f30` en `#492669`. Enregistrez. Le compteur doit toujours indiquer 3, avec la nouvelle couleur.

La CLI surveille les fichiers `.vue` et `.png`. Le navigateur exécute une version WebAssembly du rendu natif. Le bouton **Restart** réinitialise l’état. Le menu des résolutions fait varier la taille de l’écran virtuel. Placez le focus dans l’aperçu pour taper, utilisez Maj+Tab pour revenir aux commandes du navigateur.

Lors d’une modification compatible du style ou du texte, VueFI recopie les valeurs des `ref`. Le script, les instances ou les références qui changent provoquent un redémarrage. Les applications qui lisent un répertoire repartent toujours à la racine au rechargement. Une erreur affiche son emplacement dans le terminal et dans l’aperçu. Corrigez-la et enregistrez de nouveau. Même après une erreur de compilation, la dernière valeur des références est rétablie si le composant corrigé reste compatible.

## 4. Écrire une application à deux vues

Remplacez tout le contenu de `App.vue` par ce composant. Le bouton change la valeur d’un booléen. La deuxième vue lit le nom du firmware. Dans `dev`, le fournisseur simulé s’appelle VueFI Preview.

```vue
<script setup>
const details = ref(false)
const name = ref('')

function toggle() {
  details.value = !details.value
}
</script>

<template>
  <main>
    <section v-if="!details">
      <h1>Bonjour, UEFI !</h1>
      <input v-model="name" placeholder="Votre prénom" />
    </section>
    <section v-else>
      <h1>Salut {{ name.length > 0 ? name : 'ami' }} !</h1>
      <p>Firmware · {{ uefi.vendor }}</p>
      <p>Écran · {{ uefi.width }} × {{ uefi.height }}</p>
    </section>
    <button @click="toggle">{{ details ? 'Retour' : 'Continuer' }}</button>
  </main>
</template>

<style>
main {
  background: #101520;
  align-items: center;
  justify-content: center;
  gap: 24px;
}
section { width: 400px; gap: 18px; }
button { padding: 12px 22px; background: #66efbc; }
</style>
```

Saisissez un prénom, appuyez sur Tab puis Entrée. Une seconde activation permet de revenir au premier écran. Le champ garde son contenu parce que la référence appartient au composant racine.

## 5. Compiler et démarrer

Arrêtez le serveur par Ctrl+C, ou ouvrez un autre terminal dans le projet.

```sh
npx vuefi check
npx vuefi build
```

Vous obtenez `dist/EFI/BOOT/BOOTX64.EFI`. Si le projet contient des applications secondaires sous `apps/`, VueFI les compile dans `dist/EFI/`. Les fichiers `.vue` et `node_modules` restent sur la machine de développement. Un fichier EFI est destiné au firmware, le double-clic dans un explorateur de bureau ne le lance pas.

Installez les outils facultatifs [QEMU et OVMF](uefi.md), puis utilisez `npx vuefi run`. Cette commande recompile le projet et démarre une machine virtuelle. Vous pouvez vérifier les entrées, les données du firmware et les échanges entre exécutables sans redémarrer votre ordinateur.

## Aide-mémoire de la CLI

| Commande | Comportement |
| --- | --- |
| `new [nom] [-t modèle] [-y]` | Assistant interactif. `--template` choisit le modèle. `--yes` ou une entrée non interactive utilise `my-first-app` et `counter` par défaut. |
| `dev [dossier] [--port 5173]` | Aperçu local. Sans option, le serveur essaie les ports 5173 à 5183. Une valeur explicite, entre 1 et 65535, impose le port. |
| `check [dossier]` | Analyse les composants, styles et ressources des applications sans appeler le compilateur natif. |
| `build [dossier]` | Produit et vérifie les EFI. Le chemin par défaut est le dossier courant. |
| `run [dossier]` | Compile et lance QEMU avec le dossier `dist` comme volume FAT en lecture seule. |
| `doctor` | Affiche les versions des outils et détecte QEMU et OVMF. |
| `help`, `-h`, `--help` | Liste les commandes, les options et les modèles. |
| `-v`, `--version` | Affiche la version de VueFI. |

Préfixez chaque commande par `npx vuefi`. Dans les projets générés, les équivalents sont `npm run dev`, `npm run check`, `npm run build` et `npm run qemu`. Une erreur de commande ou de compilation donne un code de sortie non nul. `CI=true` et `NO_COLOR=1` conviennent aux journaux automatisés.

## Dépannage

| Symptôme | Action |
| --- | --- |
| `npm` renvoie 404 pour `vuefi` | La distribution se fait sur GitHub. Utilisez `npm install FrancoisBasset/vuefi#v0.1.0` ou l’archive indiquée plus haut. |
| `No App.vue` | Placez-vous dans le projet généré, ou passez son dossier à la commande. Vérifiez la casse du nom. |
| `No bundled toolchain` | Réinstallez avec `npm install --include=optional`. Vérifiez l’architecture de Node. L’alternative système est détaillée dans [l’architecture](architecture.md). |
| `Port in use` | Essayez `npx vuefi dev --port 5180`. Utilisez exactement l’adresse imprimée, avec `127.0.0.1`. |
| `Unknown variable` | Vérifiez l’orthographe et la déclaration avant utilisation dans `<script setup>`. |
| `Expected number, got string` | `ref('0')` crée du texte. Utilisez `ref(0)` pour le calcul. |
| `Unsupported CSS property` | Consultez [les propriétés natives](syntax.md). Pour espacer des enfants, utilisez `gap` sur leur parent. |
| L’application ne reçoit pas les touches | Cliquez dans l’aperçu ou la fenêtre QEMU. Tab doit faire apparaître le focus sur un bouton ou un champ. |
| Le firmware démarre sur son menu | Consultez [le guide UEFI](uefi.md) pour le chemin de secours, les variantes OVMF et la signature. |

Passez ensuite aux [exemples commentés](examples.md) pour ajouter vos propres composants ou réaliser une interface de démarrage.
