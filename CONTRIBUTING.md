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

Utilisez Node ≥ 20.19 et npm. Pour les tests et les exemples multimédias, installez FFmpeg avec ffprobe et les codecs AAC, MPEG-4, VP8, MP3, Vorbis, Opus et FLAC. Le serveur utilise un port sur la boucle locale. Exécutez `node bin/vuefi.js build examples/counter` pour compiler un modèle. Les produits `dist`, les dépendances et les archives npm ne sont pas suivis dans Git.

## Petit tour du dépôt

| Dossier | Responsabilité |
| --- | --- |
| `bin` | Arguments, aide, messages et indicateurs du terminal. |
| `src/compiler` | Analyse, vérification, ressources et génération de C. |
| `src/compiler/modules` | Résolution des imports, cache CDN, spécialisation du code et adaptateurs. |
| `src/dev` | Serveur HTTP local, liaison SSE et affichage Canvas. |
| `src/media` | Création du volume FAT et de l’ISO hybride pour USB et CD. |
| `runtime` | ABI du firmware, rendu logiciel, disposition, événements et services. |
| `runtime/three` | Géométrie, transformations, découpage et rastérisation des scènes 3D. |
| `examples` | Modèles copiés par `new`. |
| `samples` | Projets de référence utilisant des dépendances npm et CDN. |
| `test` | Tests du langage, de la CLI, de la documentation, du paquet et du firmware. |
| `tools` | Génération des logos, du décor en pixel art et du volume de démonstration. |

## Vérifications avant une proposition

```sh
npm run format
npm run format:check
npm test
npm run test:package
npm run test:uefi
npm run test:showcase
```

Le format JavaScript, HTML et CSS est vérifié avec Prettier. Les sources C suivent `.clang-format`. Les SFC d’exemple sont mis en forme manuellement pour conserver le sous-ensemble accepté.

- `npm test` vérifie la [matrice de compatibilité](docs/compatibility.md), compile les exemples Vue de la documentation en EFI, ISO et aperçu, lance les modèles en WebAssembly et vérifie les interactions, la CLI, les erreurs, les limites et le rechargement. Le serveur de test choisit un port local libre. En intégration continue, `node --test --test-concurrency=2 test/*.test.js` exécute deux fichiers à la fois avec Node 20 et 24. Chaque fichier doit pouvoir être lancé seul. Ajoutez vos fichiers `*.test.js` à [test/index.js](test/index.js) pour le parcours local.
- `npm run benchmark:sync` [compare la cadence](docs/performance.md#comparer-la-cadence-du-son-et-de-limage) de douze repères vidéo et audio dans QEMU. Lancez-le seul, sans autre machine virtuelle ni compilation en cours.
- `npm run benchmark:dev -- --all` mesure les retouches de style sur tous les modèles. Pour chaque projet, deux résolutions et trois instants sont comparés entre une mise à jour en place, une nouvelle liaison et une compilation sans cache.
- `npm run test:package` crée le véritable paquet, l’installe dans un répertoire temporaire, ouvre le serveur installé, teste un bouton dans l’aperçu puis compile un tableau de bord depuis un sous-répertoire. Il installe aussi cette archive dans un préfixe global temporaire et compile un compteur dans un dossier indépendant. Il vérifie la mire sans convertisseur. Il compile aussi un lecteur vidéo autonome et des lecteurs MP3, AAC, M4A, Ogg Vorbis et AVI sans convertisseur. Le cache npm ou une connexion au registre est nécessaire.
- `npm run test:package -- --export ./kit` conserve les fichiers installés et compilés par ce test dans un nouveau dossier. L’intégration continue dépose [l’archive npm et les deux démonstrations](docs/kit.md) dans `vuefi-starter-kit-x64`. Vérifiez le manifeste avec `sha256sum -c SHA256SUMS` dans le dossier décompressé.
- `npm run test:kit -- ./kit` démarre chaque ISO en DVD virtuel et chaque EFI comme unique fichier d’un volume temporaire. QEMU et OVMF sont nécessaires. Le test reprend les interactions des applications, compare les captures à l’aperçu et mesure les sorties stéréo. Les exécutables proviennent du kit. Seul l’aperçu est recompilé.
- Sur Linux x64, `node test/intel9560.test.js` vérifie le [pilote expérimental Intel 9560](docs/intel9560.md) sur un contrôleur PCI simulé. Pour contrôler les accès mémoire avec Clang et ses bibliothèques de test, lancez `VUEFI_SANITIZE=1 VUEFI_TOOLCHAIN=system node test/intel9560.test.js`. Les fichiers de simulation restent dans `test/`. Respectez la [provenance des sources et du microcode](drivers/iwm9560/ORIGINS.md) et contrôlez le contenu de l’archive de sources sur le support.
- `npm run test:acer9560` contrôle la [station du PH317-52](docs/acer9560.md#reproduire-les-tests), les décisions ACPI, les accès PCI, la connexion simulée et l’arrêt. Utilisez QEMU x86-64, OVMF et Python avec Pillow. Le banc ne nécessite aucune carte physique.
- `npm run test:network` valide les liaisons et le cycle de vie des interfaces. `npm run test:fetch -- --multi-gib` couvre HTTP, TLS et les [médias à distance](docs/streaming.md) avec des serveurs sur la boucle locale. OpenSSL est nécessaire pour les certificats jetables. L’option `--public` ajoute des essais sur Internet. La [lecture intégrale en HTTPS](docs/streaming.md#vérifier-une-lecture-continue) reste un test facultatif de longue durée.
- `npm run test:uefi` demande QEMU et OVMF, sans environnement graphique ni virtualisation matérielle obligatoire. Les essais envoient par QMP des événements de clavier, de souris relative et de tablette USB absolue. Ils vérifient les captures d’écran, les clics maintenus, la molette et le branchement à chaud. [pointer.c](test/pointer.c) teste aussi le décodage des rapports HID sans périphérique physique. Ils parcourent le volume et lancent les EFI enfants. Les tests de l’ISO présentent séparément un lecteur CD et une clé USB virtuelle plus grande que l’image, sans disque de secours.
- `npm run test:audioio -- /chemin/vers/AudioDxe.efi` est facultatif. Utilisez `X64/EFI/OC/Drivers/AudioDxe.efi` de l’archive RELEASE officielle [OpenCorePkg 1.0.8](https://github.com/acidanthera/OpenCorePkg/releases/tag/1.0.8). Le test vérifie l’empreinte SHA-256, charge le pilote uniquement dans OVMF puis mesure le son dans un fichier WAV temporaire. Ne copiez pas le pilote dans le dépôt. Le test natif des ports, du changement de fréquence et des arrêts en échec ne demande aucun binaire externe.
- `npm run test:virtualbox -- --network-only --capture` démarre trois invités temporaires successifs avec NAT et accès à la boucle locale. Les deux premiers vérifient DHCP et la lecture de JSON. Le troisième vérifie la lecture d’une vidéo de plus de 4 Gio en HTTPS avec déplacement temporel et capture audio. OpenSSL génère une autorité de test éphémère. La commande enregistre des captures dans `dist/captures/`. Consultez les [réglages réseau](docs/network.md#virtualbox).
- `npm run test:virtualbox` est facultatif. Utilisez VirtualBox 7.2, la virtualisation matérielle et FFmpeg. Chaque invité éphémère démarre une ISO sans réseau, sans micro ni disque hôte. Les tests vérifient les changements d’image, la pause, le plein écran et la fréquence du signal stéréo sur Intel HD Audio et AC97. Ils lisent aussi les formats MP3, AAC, M4A, Ogg Vorbis et AVI directement depuis la partition de démarrage, ouvrent les photos attachées et comparent les deux panneaux de dessin avec l’aperçu. Sur un bureau Linux avec systemd, si le frontal de VirtualBox doit être lancé par le gestionnaire de session, utilisez `VUEFI_VBOX_LAUNCHER=systemd npm run test:virtualbox`.
- `npm run test:showcase` compile tous les modèles et démarre la galerie sur USB dans QEMU. Le test ouvre chaque modèle et revient au menu. `npm run showcase -- --run` permet la même exploration en mode interactif.
- `npm run gallery -- --run` regroupe les huit exemples historiques sur un volume de test et ouvre la galerie sous QEMU. `npm run gallery` se limite à la compilation.
- Pour sauvegarder les captures, utilisez `VUEFI_CAPTURE_DIR=./.vuefi/screens npm run test:uefi`. Inspectez les PNG avant d’actualiser les illustrations de `docs/images`.

Les commandes ci-dessus utilisent la syntaxe d’un shell POSIX. Pour reproduire un échec, indiquez les versions affichées par `doctor`, la commande exacte, le plus petit composant déclencheur et le comportement attendu. Évitez les clés, journaux contenant des chemins privés et images de disques personnels.

## Vérifier les modules et le rendu 3D

Lancez `node --test test/modules.test.js test/cdn.test.js test/three.test.js`. Les fichiers utilisent les dépendances épinglées du dépôt et des réponses CDN simulées. Les contrôles du cache fonctionnent sans connexion. Ajoutez un cas positif, une erreur compréhensible et un test qui observe le résultat sur une entrée variable. Pour une opération adaptée, documentez les limites et vérifiez le résultat contre une version précise de la bibliothèque.

Pour tester les URL réelles, lancez `node bin/vuefi.js deps samples/cdn --frozen-lockfile`, puis `node bin/vuefi.js run samples/cdn --offline --network none`. Toute modification des empreintes du projet mérite une vérification des sources. Ne versionnez ni les caches, ni les profils privés.

## Ajouter une fonctionnalité

1. Décrivez le comportement observable dans un test court. Ajoutez un cas valide et un exemple de syntaxe ou de valeur refusée.
2. Limitez la grammaire, validez les types et utilisez les positions du composant pour les erreurs. Évitez toute évaluation dynamique du code applicatif.
3. Partagez autant que possible le rendu entre EFI et WebAssembly. Toute donnée de firmware simulée doit être identifiée dans [le guide UEFI](docs/uefi.md).
4. Pour une évolution native, faites démarrer un véritable EFI et vérifiez l’interaction. Documentez les limites qui subsistent avant de proposer un changement.
5. Mettez à jour [la référence](docs/syntax.md) et, si cela facilite la découverte, un modèle. Ajoutez les nouvelles pages au [sommaire](docs/README.md). Pour une nouvelle version, vérifiez le nom du paquet dans le README, [le guide](docs/guide.md) et [le kit](docs/kit.md).

La licence du projet est la [licence MIT](LICENSE). Les données de police suivent les [mentions tierces](THIRD_PARTY.md). Fournissez uniquement du contenu dont la redistribution est autorisée.
