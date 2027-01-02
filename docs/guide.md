# Votre première application VueFI

Un ordinateur doté d’un firmware UEFI sait lancer des programmes avant de charger un système d’exploitation. VueFI permet d’écrire un de ces programmes dans un fichier `App.vue`. Une fois compilé, le fichier `.EFI` contient à lui seul le code, la police et les images de l’application.

[Compatibilité](compatibility.md) · [Référence du langage](syntax.md) · [Services UEFI](uefi.md) · [Exemples et modèles](examples.md) · [Architecture](architecture.md) · [Contribuer](../CONTRIBUTING.md)

Vous souhaitez d’abord voir une application tourner ? Le [kit de démarrage](kit.md) contient quatre ISO, leurs exécutables EFI et l’archive npm correspondante. Le [sommaire](README.md) réunit les références et les exemples.

## 1. Installer le framework

Vous avez besoin de Node.js à partir de 20.19 et de npm. Vérifiez votre installation avec `node --version` et `npm --version`. La chaîne de compilation Zig, qui fournit Clang et LLD, arrive avec les dépendances npm. Prévoyez environ 420 Mio pour une installation Linux x64. Aucun SDK firmware à configurer. Pour convertir une [vidéo ou un son](media.md) du projet, installez aussi FFmpeg et ffprobe sur le poste de développement. Les lecteurs de fichiers [MP4, M4V, MOV](mp4.md), [AVI Motion JPEG](avi.md), [WAV, MP3, AAC et Ogg Vorbis](audio.md) fonctionnent aussi sans ces outils avec `direct` ou `:file`. Essayez `npx vuefi new signal -t testcard` pour un premier [diagnostic vidéo et stéréo](testcard.md).

VueFI est distribué depuis GitHub et sous forme d’archive npm. Le nom court `npm install vuefi` nécessite une publication sur le registre. Depuis un nouveau répertoire de travail, utilisez les commandes suivantes.

```sh
mkdir atelier
cd atelier
npm init -y
npm install FrancoisBasset/vuefi
npx vuefi doctor
```

La commande courte utilise Git. Sans Git, remplacez la ligne d’installation par `npm install https://codeload.github.com/FrancoisBasset/vuefi/tar.gz/refs/heads/master`. Si vous avez déjà l’archive, utilisez `npm install ./vuefi-0.100.0.tgz`, en adaptant son chemin. Avec un clone Git, utilisez `npm ci` à la racine du dépôt puis `npm run dev` pour ouvrir le serveur de l’exemple compteur, ou `node bin/vuefi.js help` pour voir toutes les commandes.

**Installation globale.** Pour utiliser la commande `vuefi` depuis plusieurs dossiers sur Linux, installez l’archive GitHub dans le préfixe de la version active de Node. Cette commande inclut les dépendances facultatives de la chaîne de compilation.

```sh
npm install --global --include=optional https://codeload.github.com/FrancoisBasset/vuefi/tar.gz/refs/heads/master
vuefi --version
vuefi doctor
vuefi new --list
```

Si le terminal ne trouve pas la commande, vérifiez que le sous-dossier `bin` du chemin donné par `npm prefix -g` figure dans votre `PATH`. Si vous utilisez un gestionnaire de versions de Node, sélectionnez la même version dans les nouveaux terminaux. Dans un projet, comparez `vuefi --version` à `npx vuefi --version` pour identifier une dépendance locale plus ancienne. Avec l’installation globale seule, tapez `vuefi dev` puis `vuefi build` dans le projet.

**Projet existant.** Dans le dossier de votre `App.vue`, exécutez `npm install -D FrancoisBasset/vuefi` puis `npx vuefi --version`. La version 0.3.0 apporte la [sensibilité adaptative de la souris](uefi.md#souris-et-pavé-tactile) et modifie les [styles par défaut](syntax.md#styles). Vérifiez l’aperçu, en particulier le contraste des textes sur les fonds sombres, puis relancez `npx vuefi build`.

Le paquet de compilation déclare des binaires x64 et arm64 pour Linux, macOS et Windows. La configuration vérifiée localement est Linux x64. **La cible produite est toujours UEFI x86-64**, indépendamment du processeur du poste de développement.

## 2. Créer un projet

```sh
npx vuefi new
```

Donnez un nom au projet puis saisissez le numéro ou le nom du modèle. Entrée choisit [`minimal`](../examples/minimal/App.vue), une application sans bloc `<style>`. Pour un exemple déjà mis en forme, choisissez `counter` ou un autre modèle de la [galerie](examples.md). Vous pouvez aussi créer directement le projet minimal.

```sh
npx vuefi new my-first-app --yes
cd my-first-app
npx vuefi dev
```

La CLI refuse d’écraser un répertoire existant. Le nom accepte 1 à 64 lettres minuscules, chiffres, tirets ou soulignements et commence par une lettre ou un chiffre. Le projet peut utiliser l’installation npm de son répertoire parent dès sa création. Si vous déplacez le dossier, exécutez `npm install` dedans et conservez son `package-lock.json` pour figer la version résolue.

Les classes [Tailwind CSS](tailwind.md) sont disponibles dès la création du projet. Ajoutez `class="bg-teal-700 text-white rounded-xl px-5 py-3"` à un bouton, puis enregistrez. Pour explorer un exemple complet avec choix du thème, lancez `npx vuefi new tableau -t tailwind`.

## 3. Faire sa première modification

Ouvrez l’adresse locale affichée, habituellement `http://127.0.0.1:5173`. Tapez votre prénom dans le champ. Le titre se met à jour. Ajoutez ce bloc à la fin de `App.vue` et enregistrez. Le titre conserve votre prénom et prend la couleur choisie.

```html
<style>
h1 { color: #234567; }
</style>
```

La CLI surveille les composants, documents, feuilles de style et ressources locales du projet. Le navigateur exécute une version WebAssembly du rendu natif. Le bouton **Restart** réinitialise l’état. Le menu des résolutions fait varier la taille de l’écran virtuel. Placez le focus dans l’aperçu pour taper, utilisez Maj+Tab pour revenir aux commandes du navigateur.

Modifiez ensuite `#234567` dans le même bloc. La mention `relinked` dans le terminal indique que VueFI a réutilisé le code compilé. Si l’aperçu indique **Styles**, le serveur n’envoie que les valeurs de style à l’application en cours. Vous conservez le point de lecture, le focus et les pixels du Canvas. Sur les modèles vidéo et audio, `cached clips` indique combien de conversions ont pu être évitées. Une modification de la logique reconstruit le code et peut conserver les conversions. Les changements de polices et de fichiers VFM déclenchent eux aussi un rechargement. Le cache disparaît avec le serveur. `vuefi build` repart toujours des sources.

Lors d’une modification compatible du style ou du texte, VueFI recopie les valeurs des `ref`. Le script, les instances ou les références qui changent provoquent un redémarrage. Les applications qui lisent un répertoire repartent à la racine si l’application est remplacée. Une retouche effectuant uniquement une mise à jour des styles conserve le répertoire. Une erreur affiche son emplacement dans le terminal et dans l’aperçu. Corrigez-la et enregistrez de nouveau. Même après une erreur de compilation, la dernière valeur des références est rétablie si le composant corrigé reste compatible.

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
  color: white;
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

Le dossier de sortie d’un projet simple ressemble à ceci.

```text
dist/
├── EFI/
│   └── BOOT/
│       └── BOOTX64.EFI
└── my-first-app.iso
```

`BOOTX64.EFI` est le programme natif. `my-first-app.iso` est une image amorçable pour CD et clé USB. Le nom vient du champ `name` de `package.json`, sans le préfixe `@organisation/`. VueFI utilise sinon le nom du dossier puis `vuefi` si aucun nom ne convient au système de fichiers. Une [image avec profil Wi-Fi](wifi.md) garde le même nom dans un sous-dossier `private/`. Les programmes secondaires de `apps/` sont compilés dans `dist/EFI/` et inclus dans cette image. Les [films volumineux](large-video.md) peuvent aussi produire des fichiers MP4, des parties accompagnées d’un index `.VFS` ou des médias `.VFM` dans `dist/EFI`. Les [pièces jointes](images.md#fournir-les-fichiers-de-départ) telles que les photos ou les [MP3](audio.md#ouvrir-un-mp3-depuis-une-clé) et [Ogg Vorbis](audio.md#ouvrir-un-ogg-vorbis) y sont copiées intactes. Pour les gros volumes, le générateur écrit l’ISO par blocs à partir des exécutables et des médias de la compilation en cours. Les sources, les dépendances, les anciens fichiers EFI et les autres documents de `dist` en sont exclus.

Installez les outils facultatifs [QEMU et OVMF](uefi.md), puis utilisez `npx vuefi run`. Cette commande recompile le projet et démarre l’ISO sur une clé USB virtuelle. Pour tester la voie optique, utilisez `npx vuefi run --media cdrom`. Pour un PC physique, lisez [Démarrer sur une clé USB](uefi.md#démarrer-sur-une-clé-usb) avant toute écriture.

### Production et développement

| Commande | Mode | Sortie |
| --- | --- | --- |
| `vuefi build` | Production | EFI et ISO dans `dist/` |
| `vuefi build --dev` | Développement sur PC ou en VM | EFI et ISO dans `dist/dev/` |
| `vuefi dev` | Développement dans le navigateur | Aperçu en mémoire |
| `vuefi run` | Développement dans QEMU | Fichiers dans `dist/dev/` |

En production, VueFI retire ses écrans de diagnostic et leurs raccourcis à la compilation, y compris dans les programmes de `apps/`. Les composants gardent leurs propres touches, messages, contrôles et compteurs. Utilisez `try/catch` avec [fetch](fetch.md) et `@error` sur les images et les lecteurs pour présenter vos erreurs. Une erreur irrécupérable, par exemple une division par zéro, arrête l’application sans afficher le panneau technique. Les contrôles de sécurité restent actifs.

Pour examiner une erreur sur le PC, lancez `vuefi build --dev` ou `npm run build -- --dev`. Démarrez l’image indiquée par la CLI. Les deux modes peuvent coexister. Sur [Acer](acer9560.md), gardez le chargeur et son pilote de la même compilation ensemble. Le choix du mode ne change pas la confidentialité du profil Wi-Fi. **Avant de partager une image, utilisez `--public` et envoyez uniquement l’ISO indiquée.**

## Aide-mémoire de la CLI

| Commande | Comportement |
| --- | --- |
| `new --list` | Affiche les modèles par catégorie et les besoins en FFmpeg, sans créer de dossier. |
| `new [nom] [-t modèle] [-y]` | Assistant interactif. `--template` choisit le modèle. `--yes` ou une entrée non interactive utilise `my-first-app` et `minimal` par défaut. |
| `new facet -t three` | [Modèle 3D](three.md) utilisable hors ligne, avec cube animé et modèle glTF. |
| `deps [dossier]` | Analyse les [imports npm et CDN](modules.md) et prépare les téléchargements. |
| `cache clean` | Supprime le cache de modules du projet courant et conserve `vuefi.lock.json`. |
| `new atlas -t router` | Crée [Waypost](routing.md), un atlas hors ligne avec plusieurs pages. |
| `routes [dossier]` | Affiche les chemins, noms, fichiers, dispositions et redirections de l’application. |
| `new ma-cle -t pc-kit` | [Crée un menu et quinze applications EFI](pc-kit.md) pour les essais sur PC. |
| `new station --network acer9560` | Crée un lanceur Vue pour la [station ACPI du PH317-52](acer9560.md). |
| `new station --network intel9560` | Ajoute le [pilote expérimental Intel Wireless-AC 9560](intel9560.md) au modèle Wi-Fi interactif. |
| `new salle -t streaming --network wifi` | [Configure le réseau du projet](network.md#choisir-la-connexion-à-la-création-du-projet). Les modèles connectés acceptent `wifi`, `usb`, `ethernet` et `intel9560`. |
| `dev --network slow` | [Simulez une liaison lente ou une panne](network.md#tester-un-réseau-lent-ou-interrompu) avec `slow` ou `offline`. `auto` suit le navigateur. |
| `dev [dossier] [--port 5173]` | Aperçu local. Sans option, le serveur essaie les ports 5173 à 5183. Une valeur explicite, entre 1 et 65535, impose le port. |
| `check [dossier]` | Analyse les composants, styles et ressources, y compris les utilitaires de `apps/`. Vérifie les médias `direct` avec leurs décodeurs natifs sans créer de dossier `dist`. |
| `wifi --network auto` | Relance la détection. Utilisez `firmware`, `intel9560` ou `acer9560` à la place de `auto` pour choisir la cible d’un autre PC. |
| `wifi [dossier]` | Détecte le pilote et le mémorise dans `vuefi.config.json`. Complète `.env` pour une [ISO Wi-Fi privée](wifi.md). Renseignez vos identifiants puis lancez `build`. Sur [Acer PH317-52](acer9560.md) avec un profil valide, le passage ACPI est automatique. |
| `build [dossier]` | Produit les EFI et l’ISO de production au nom du projet. Les images avec profil se trouvent sous `private/`. **Le mot de passe est en clair.** `--public` produit une image séparée sans profil. `--no-iso` laisse les ISO existantes intactes. |
| `build --dev [dossier]` | Conserve les diagnostics sous `dist/dev/`. Compatible avec `--no-iso`, `--public` et les options de stockage. |
| `media fichier [--quality hd] [--fps 30] [--compression h264]` | Prépare un média VFM ou MP4. `--vfm1` cible les anciens lecteurs. `--inspect` contrôle [un film](large-video.md) sans le convertir. `--split` seul vérifie et fractionne un film compatible. |
| `network --demo [--port 8181] [--video film.mp4]` | Lance le serveur local pour [tester fetch](fetch.md) depuis QEMU et la prévisualisation. `--video` ajoute [un film de votre choix](streaming.md#lire-votre-propre-film). |
| `network --acer9560` | Produit l’[ISO autonome pour Acer PH317-52](acer9560.md) dans `dist/acer9560/`. |
| `network --prepare` | Commande de compatibilité pour exporter un profil séparé. La création d’une ISO privée utilise directement `.env`. |
| `run --network nat` | Fournit une carte Ethernet virtuelle à l’application. Consultez le [guide réseau](network.md). |
| `devices`, `audio`, `network` | [Identifiez les contrôleurs de la machine hôte](devices.md) sous Linux. |
| `run [dossier] [--media usb] [--audio auto] [--network none]` | Compile et lance QEMU en lecture seule. Choisissez `usb` (par défaut), `cdrom` ou `folder` pour présenter tout le dossier `dist/dev`. Pour le [son](audio.md), choisissez `auto`, `ac97`, `hda` ou `none`. |
| `doctor` | Affiche les versions des outils et détecte QEMU et OVMF. |
| `help`, `-h`, `--help` | Liste les commandes, les options et les modèles. |
| `-v`, `--version` | Affiche la version de VueFI. |

Les commandes `build` et `run` acceptent aussi `--media-storage auto`, `embedded` ou `external`. Voir [la distribution des médias](media.md#distribuer-les-médias).

Le contrôle des médias originaux lance la chaîne de compilation installée avec VueFI. Il lit les index nécessaires, le début et la fin de chaque piste, même derrière une condition. Il ne lance pas l’application. Les conversions complètes, l’assemblage des fichiers et la création de l’image sont réservés au build. Pour un média incompatible, retirez `direct` et laissez [la conversion automatique](media.md) préparer le fichier.

Préfixez chaque commande par `npx vuefi`. Dans les projets générés, les équivalents sont `npm run dev`, `npm run check`, `npm run build` et `npm run qemu`. Une erreur de commande ou de compilation donne un code de sortie non nul. `CI=true` et `NO_COLOR=1` conviennent aux journaux automatisés.

Sur `dev`, `check`, `build`, `run`, `routes` et `deps`, l’option `--offline` impose le cache local pour les imports HTTPS. `--frozen-lockfile` impose des URL déjà verrouillées. [Préparer une compilation reproductible](modules.md#charger-depuis-un-cdn-à-la-compilation).

## Dépannage

| Symptôme | Action |
| --- | --- |
| `npm` renvoie 404 pour le nom court | Utilisez l’URL GitHub ou le fichier `.tgz` ci-dessus. |
| `No App.vue` | Placez-vous dans le projet généré, ou passez son dossier à la commande. Vérifiez la casse du nom. |
| Aucune ISO dans `dist` | Vérifiez `npx vuefi --version` (0.2.0 minimum), le dossier du projet et l’absence de `--no-iso`. |
| `No bundled toolchain` | Réinstallez avec `npm install --include=optional`. Vérifiez l’architecture de Node. L’alternative système est détaillée dans [l’architecture](architecture.md). |
| `Port in use` | Essayez `npx vuefi dev --port 5180`. Utilisez exactement l’adresse imprimée, avec `127.0.0.1`. |
| `Unknown variable` | Vérifiez l’orthographe et la déclaration avant utilisation dans `<script setup>`. |
| `Expected number, got string` | `ref('0')` crée du texte. Utilisez `ref(0)` pour le calcul. |
| `Unsupported CSS property` | Consultez [les propriétés natives](syntax.md). Pour espacer des enfants, utilisez `gap` sur leur parent. |
| L’application ne reçoit pas les touches | Cliquez dans l’aperçu ou la fenêtre QEMU. Tab doit faire apparaître le focus sur un bouton ou un champ. |
| Le firmware démarre sur son menu | Consultez [le guide UEFI](uefi.md) pour le chemin de secours, les variantes OVMF et la signature. |

Passez ensuite aux [exemples commentés](examples.md) pour ajouter vos propres composants ou réaliser une interface de démarrage.
