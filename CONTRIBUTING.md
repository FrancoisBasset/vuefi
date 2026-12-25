# Contribuer à VueFI

Une amélioration utile peut être un diagnostic plus clair, un cas d’essai, une correction de mise en page ou un exemple plus facile à lire. Commencez par le [guide](docs/guide.md) et le [chemin d’une compilation](docs/architecture.md).

## Démarrer depuis les sources

```sh
git clone https://github.com/FrancoisBasset/vuefi.git
cd vuefi
npm ci --ignore-scripts
node bin/vuefi.js doctor
npm run dev
```

Node ≥ 20.19 et npm suffisent pour le compilateur et l’aperçu. Le serveur utilise un port sur la boucle locale. Exécutez `node bin/vuefi.js build examples/counter` pour compiler un modèle. Les produits `dist`, les dépendances et les archives npm ne sont pas suivis dans Git.

## Petit tour du dépôt

| Dossier | Responsabilité |
| --- | --- |
| `bin` | Arguments, aide, messages et indicateurs du terminal. |
| `src/compiler` | Analyse, vérification, ressources et génération de C. |
| `src/dev` | Serveur HTTP local, liaison SSE et affichage Canvas. |
| `runtime` | ABI du firmware, rendu logiciel, disposition, événements et services. |
| `examples` | Modèles copiés par `new`. |
| `test` | Tests du langage, de la CLI, de la documentation, du paquet et du firmware. |
| `tools` | Génération des logos, du décor en pixel art et du volume de démonstration. |

## Vérifications avant une proposition

```sh
npm run format
npm run format:check
npm test
npm run test:package
npm run test:uefi
```

Le format JavaScript, HTML et CSS est vérifié avec Prettier. Les sources C suivent `.clang-format`. Les SFC d’exemple sont mis en forme manuellement pour conserver le sous-ensemble accepté.

- `npm test` compile la documentation, lance les modèles en WebAssembly et vérifie les interactions, la CLI, les erreurs, les limites et le rechargement. Le serveur de test choisit un port local libre.
- `npm run test:package` crée le véritable paquet, l’installe dans un répertoire temporaire, ouvre le serveur installé, teste un bouton dans l’aperçu puis compile un tableau de bord depuis un sous-répertoire. Le cache npm ou une connexion au registre est nécessaire.
- `npm run test:uefi` demande QEMU et OVMF, sans environnement graphique ni virtualisation matérielle obligatoire. Les essais utilisent QMP, un clavier et une souris USB virtuels, et vérifient les captures d’écran. Ils parcourent le volume et lancent deux EFI enfants.
- `npm run gallery -- --run` regroupe les exemples sur un volume de test et ouvre la galerie sous QEMU. `npm run gallery` se limite à la compilation.
- Pour sauvegarder les captures, utilisez `VUEFI_CAPTURE_DIR=./.vuefi/screens npm run test:uefi`. Inspectez les PNG avant d’actualiser les illustrations de `docs/images`.

Les commandes ci-dessus utilisent la syntaxe d’un shell POSIX. Pour reproduire un échec, indiquez les versions affichées par `doctor`, la commande exacte, le plus petit composant déclencheur et le comportement attendu. Évitez les clés, journaux contenant des chemins privés et images de disques personnels.

## Préparer une version GitHub

Depuis un clone propre, après `npm ci` et les tests, exécutez `python3 tools/pack-release.py`. Python 3 sert uniquement à assembler la distribution avec sa bibliothèque standard. Le script ne signe et ne publie aucun fichier.

Le dossier `dist/release` contient le paquet créé par `npm pack`, le compteur autonome `BOOTX64.EFI` issu de `test/fixtures/simple-counter.vue`, la galerie complète `vuefi-gallery-x64.zip` et le manifeste `SHA256SUMS`. Sous Linux, vérifiez les fichiers avec `cd dist/release && sha256sum -c SHA256SUMS`. Le ZIP inclut son propre manifeste. Le compteur et la galerie utilisent tous deux le chemin UEFI de secours, sur des volumes distincts.

La balise GitHub doit correspondre à la version de `package.json` précédée de `v`. Gardez le nom `vuefi-<version>.tgz` pour la pièce jointe. Les projets générés par la CLI téléchargent cette archive lorsqu’on y exécute `npm install`. Après publication, vérifiez l’installation depuis la balise dans un répertoire neuf et depuis un projet déplacé hors de son dossier parent.

## Ajouter une fonctionnalité

1. Décrivez le comportement observable dans un test court. Ajoutez un cas valide et un exemple de syntaxe ou de valeur refusée.
2. Limitez la grammaire, validez les types et utilisez les positions du composant pour les erreurs. Évitez toute évaluation dynamique du code applicatif.
3. Partagez autant que possible le rendu entre EFI et WebAssembly. Toute donnée de firmware simulée doit être identifiée dans [le guide UEFI](docs/uefi.md).
4. Pour une évolution native, faites démarrer un véritable EFI et vérifiez l’interaction. Documentez les limites qui subsistent avant de proposer un changement.
5. Mettez à jour [la référence](docs/syntax.md) et, si cela facilite la découverte, un modèle.

La licence du projet est la [licence MIT](LICENSE). Les données de police suivent les [mentions tierces](THIRD_PARTY.md). Fournissez uniquement du contenu dont la redistribution est autorisée.
