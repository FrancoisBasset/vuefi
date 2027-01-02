# Architecture et choix techniques

[Guide du développeur](guide.md) · [Temps de rendu et mémoire](performance.md) · [Contribuer](../CONTRIBUTING.md)

## Deux cibles pour une seule application

Le [pipeline multimédia](media.md#pourquoi-cette-architecture) fournit aux deux cibles les mêmes lecteurs et le même mixeur. FFmpeg peut préparer les ressources sur le poste de développement. Un fichier compatible avec un lecteur natif peut aussi être conservé tel quel.

```text
App.vue + composants locaux + images et médias
          │
          ├── Analyse du SFC et du template      @vue/compiler-dom
          ├── Analyse des expressions             @babel/parser
          ├── Lecture des règles de style         PostCSS
          ├── Génération des utilitaires           Tailwind CSS
          └── Résolution et vérification          VueFI
                        │
              C généré + ressources
                        │
       Moteur de rendu et d’événements partagé
                   ┌────┴────┐
                   │         │
             x86-64 COFF   wasm32
               lld-link    wasm-ld
                   │         │
               PE32+ EFI   Aperçu local
                   │         │
              GOP + UEFI   Canvas + entrées
```

Le compilateur analyse les scripts sans les lancer. Il reconnaît un ensemble explicite de nœuds de syntaxe et représente chaque expression par son type et sa forme C. Les noms de variables C sont attribués par le compilateur. Les chaînes passent par des codes numériques et les couleurs par des entiers validés. Un gestionnaire devient une suite d’instructions natives. Il n’existe aucune machine virtuelle de scripts dans l’EFI.

## Du module au code natif

[Le graphe](../src/compiler/modules/graph.js) résout les imports de valeurs et les réexportations à partir des usages. Les déclarations sont analysées avec Babel. Le [générateur](../src/compiler/modules/lower.js) spécialise les fonctions selon leurs arguments et émet les opérations en C. Les branches dont le type est connu peuvent disparaître dès la compilation. Les paquets restent des données pour le compilateur. Aucune installation automatique ni exécution de leur code côté hôte n’est nécessaire.

Le résolveur utilise une partie des [points d’entrée de Node.js](https://nodejs.org/api/packages.html#package-entry-points). Pour un CDN, le [téléchargeur](../src/compiler/modules/remote.js) valide les adresses DNS avant la connexion et répète ces contrôles après chaque redirection. Il conserve la validation TLS du nom d’origine de chaque requête. Le contenu est indexé par empreinte. Les règles de cache et les capacités vérifiées figurent dans [Modules](modules.md).

Certaines bibliothèques utilisent des environnements absents de l’UEFI. Une petite table explicite associe leur entrée et leur version majeure à des opérations natives. La CLI annonce les adaptations. Ce choix maintient une frontière nette entre le code réellement compilé et les API reproduites. La compatibilité reste limitée aux opérations documentées.

[Le moteur 3D](../runtime/three/render.h) partage le canvas et le compositeur avec les autres contrôles. Le compilateur prépare les maillages et réserve les surfaces, la profondeur et le suréchantillonnage optionnel. À chaque image, le moteur calcule les transformations hiérarchiques, découpe les triangles aux six plans de la caméra et interpole la texture en perspective. Le même C est compilé pour l’aperçu et le firmware. L’absence de pilote GPU facilite le déploiement, avec un coût CPU qui augmente avec le nombre de pixels.

## Du nom de classe au rendu natif

Le [collecteur](../src/compiler/tailwind/candidates.js) suit les valeurs qui alimentent `class` et `:class` dans les composants, y compris les props et les écritures sur des références. Ce choix évite par exemple qu’un libellé « hidden » soit traité comme une classe. Les choix réactifs doivent former un ensemble fini. [Le guide Tailwind](tailwind.md) explique comment le décrire explicitement si nécessaire.

Le [compilateur officiel](../src/compiler/tailwind/engine.js) génère les utilitaires à partir de ces noms, du thème et des directives locales. Un cache borné conserve le résultat pour une liste de classes et des directives identiques. Chaque nouvelle combinaison utilise un compilateur neuf, ce qui retire les classes supprimées pendant une session `dev`.

VueFI [traduit les sélecteurs](../src/compiler/tailwind/rules.js) puis [résout les valeurs](../src/compiler/tailwind/values.js) avec les mêmes contrôles que le CSS local. Les règles statiques sont résolues pendant la compilation et les variantes réactives deviennent des conditions dans le code généré. Les fonctions de dessin spécialisées sont activées selon les propriétés employées. Une application sans effet de flou n’a ainsi aucun tampon de flou à réserver.

## Pourquoi ces choix

| Question | Décision et compromis |
| --- | --- |
| Comment conserver une syntaxe familière ? | Utiliser le parseur de templates Vue et Babel sur le poste de développement. Ils fournissent des positions source fiables et évitent une grammaire de balises maison. L’analyse sémantique de VueFI reste spécifique. |
| Comment obtenir un fichier réellement natif ? | Émettre du C freestanding puis un objet COFF x64. Clang assure l’optimisation et la convention d’appel Microsoft x64. LLD produit le sous-système EFI Application. Cette voie permet de relire le code moteur et de partager sa logique entre cibles. Un backend assembleur maison demanderait un second générateur pour l’aperçu. |
| Comment installer les outils ? | [Zig distribué par npm](https://www.npmjs.com/package/@zigc/cli) fournit Clang et les éditeurs de liens. La CLI résout le binaire local, passe des arguments séparés et n’utilise aucun script de téléchargement à la compilation. Le coût est l’espace disque occupé à l’installation. |
| Pourquoi un moteur graphique dédié ? | Le firmware fournit une sortie graphique et des services d’entrée. Un moteur borné permet d’en maîtriser les allocations et de produire un rendu déterministe. Une couche HTML complète aurait considérablement élargi la surface à maintenir. |
| Pourquoi WebAssembly dans `dev` ? | La compilation du même programme vers wasm32 permet un retour rapide sans lancer une VM à chaque frappe. Le navigateur convertit le tampon en RGBA et transmet les entrées. QEMU vérifie ensuite le vrai chemin de chargement, l’ABI et les pilotes. |
| Pourquoi se limiter à x64 ? | Une cible donne une suite de référence vérifiable. Une deuxième architecture demanderait ses propres contrôles d’ABI, son image de firmware et des essais de démarrage dédiés. |

## Du fichier source aux pixels

1. [source.js](../src/compiler/source.js) délimite les blocs, rattache les diagnostics aux emplacements du composant et vérifie les chemins locaux. [styles.js](../src/compiler/styles.js) analyse les règles et [cascade.js](../src/compiler/cascade.js) applique la priorité des sélecteurs, les variables et l’héritage. Les propriétés utilisées déterminent les parties du moteur à inclure et les glyphes à conserver.
2. [script.js](../src/compiler/script.js) attribue une zone d’état à chaque instance statique, résout propriétés et événements, et développe les fonctions appelées. [expressions.js](../src/compiler/expressions.js) vérifie les opérandes, les accès aux tableaux et la liste fermée de services.
3. [template.js](../src/compiler/template.js) transforme les conditions, boucles et composants en construction d’arbre de rendu. Chaque appel à un gestionnaire se trouve à son emplacement lexical, y compris dans une boucle. Après mutation, une nouvelle passe actualise l’arbre. Les [observateurs](../src/compiler/lifecycle.js) comparent leurs valeurs. `watchEffect` enregistre les lectures réellement effectuées lors de chaque exécution. Une [vue dynamique](../src/compiler/dynamic.js) ou un [cadre nommé](../src/compiler/navigation.js) ne monte que la branche active.
4. [font.js](../src/compiler/font.js) convertit les tracés de police en masques de couverture avec quatre lignes d’échantillonnage par pixel. Les textes littéraux et les valeurs numériques utilisent des sous-ensembles de glyphes. Les champs et chaînes dynamiques gardent le jeu de base. Les [pictogrammes](unicode.md) et autres caractères supplémentaires demandés par l’application utilisent un index trié par point de code. Les [fonctions de parcours](../runtime/unicode.h) conservent les paires UTF-16 et les sélecteurs de présentation ensemble pour le rendu et les sélections. Les [images fixes du projet](../src/compiler/images.js) sont décodées sur le poste hôte et stockées en RGBA. Un [fichier choisi dans le firmware](../runtime/bitmap.h) emprunte un lecteur natif. Le moteur de [composition](../runtime/document.h) conserve les mêmes nœuds pour le texte enrichi, les [tableaux](../runtime/table.h) et les contrôles. Les cellules partagent les mêmes coordonnées de colonnes avant la mesure des lignes.
5. [build.js](../src/build.js) compile en répertoire temporaire, contrôle l’architecture, le point d’entrée, les imports et les relocalisations puis remplace chaque fichier par renommage. Les programmes secondaires sont liés avant le remplacement des images existantes. L’ensemble de plusieurs fichiers ne constitue pas une transaction atomique.
6. [layout.h](../runtime/layout.h) décrit une arène bornée et un arbre en ordre préfixe. Chaque élément connaît la fin de son sous-arbre. Les passes de mesure et de placement traitent les tailles naturelles, les proportions, les poids et la coupure du texte. [paint.h](../runtime/paint.h) réalise les aplats, bords arrondis, masques et images dans un tampon de 4 octets par pixel. Quand la mémoire le permet, un deuxième tampon permet de limiter les transferts au GOP aux zones modifiées. Voir les [mesures](performance.md).
7. [events.h](../runtime/events.h) gère focus et sélection. Les clés dépendent de la position de chaque balise dans le template et des clés de boucles. L’arrivée d’un voisin ne change donc pas l’identité du contrôle. Une activation rejoue la construction jusqu’à l’élément choisi pour retrouver ses variables locales, exécute l’action puis actualise l’affichage. La complexité d’un rendu croît avec le nombre d’éléments et les surfaces dessinées.

## Routage dans un seul exécutable

Une application qui contient `<RouterView />` active la [découverte des pages](../src/compiler/router/records.js). Le compilateur parcourt `pages/`, vérifie les noms et segmente les chemins avant de résoudre les styles et les ressources. Il émet des tables constantes, une branche par page ou disposition et des appels natifs pour les gardes. Les pages hors écran ne produisent aucun nœud. Les applications sans vue de routage n’émettent ni table de routes ni historique.

[Le moteur](../runtime/routing/match.h) travaille sur des segments décodés. Les correspondances de suffixe tiennent dans un masque de 64 bits, ce qui borne le travail même en présence de plusieurs paramètres facultatifs. [Le lecteur d’URL](../runtime/routing/url.h) garde séparément le chemin encodé et les champs décodés. Les adresses internes ne déclenchent aucune lecture de fichier et ne demandent aucun service réseau.

[Le moteur de navigation](../runtime/routing/history.h) prépare une destination en dehors de la page courante. Il exécute les gardes avant de déplacer le curseur. Il attend la fin de la phase de sortie si une transition a été demandée. Les branches quittées libèrent leurs tâches réseau. Le nouveau rendu active les branches entrantes et conserve les parents partagés. Une visite stocke une URL et des positions de défilement. Les composants et leurs lecteurs ne sont jamais copiés dans la pile des visites.

Dans l’aperçu, [la liaison avec l’historique du navigateur](../src/dev/routes.js) transmet les adresses au même moteur compilé en WebAssembly. Le moteur renvoie chaque navigation acceptée ou annulée. Les positions servent à réconcilier les déplacements de l’historique du navigateur après un rechargement. Les identifiants de routes internes au code généré restent propres à chaque compilation. [Exemples et limites](routing.md).

## Contrat natif

L’application forme une unité de traduction avec les en-têtes nécessaires du [moteur](../runtime). La compilation utilise C11 et passe en C23 quand les données utilisent `#embed`. Les programmes avec vidéo H.264 incluent une unité séparée [avc.c](../runtime/avc.c), optimisée pour la vitesse. Les autres programmes ne la compilent pas. La cible `x86_64-windows-msvc` fournit l’ABI x64 attendue. La liaison spécifie `/subsystem:efi_application`, `/entry:efi_main`, `/nodefaultlib` et un horodatage nul. Les compilations sur un même poste et avec les mêmes dépendances sont comparées octet par octet dans les tests.

Les structures du [tableau système](https://uefi.org/specs/UEFI/2.11/04_EFI_System_Table.html) et des protocoles nécessaires sont décrites dans [uefi/services.h](../runtime/uefi/services.h) et incluses par [efi.h](../runtime/efi.h), avec vérifications statiques de plusieurs décalages. Le firmware fournit les [services de démarrage](https://uefi.org/specs/UEFI/2.11/07_Services_Boot_Services.html). L’application alloue son écran via le pool du firmware, utilise `Blt` pour la présentation, attend les événements clavier et un temporisateur, et libère son tampon avant de retourner à l’appelant. Elle n’appelle jamais `ExitBootServices`.

[pointer.h](../runtime/pointer.h) interroge les interfaces [Simple Pointer et Absolute Pointer](https://uefi.org/specs/UEFI/2.10/12_Protocols_Console_Support.html) à tour de rôle. Les positions absolues sont converties en pixels selon les bornes déclarées par le firmware. Pour les mouvements relatifs, VueFI privilégie les périphériques directs et utilise le relais de console quand ils sont absents. Lire les deux peut répartir l’appui et le relâchement entre deux interfaces. Le bouton gauche est suivi par périphérique pour distinguer l’appui du maintien.

Simple Pointer exprime la résolution de chaque axe en unités par millimètre. Le [relais de console d’EDK II](https://github.com/tianocore/edk2/blob/master/MdeModulePkg/Universal/Console/ConSplitterDxe/ConSplitter.c#L3989-L3998) convertit les mesures à sa propre résolution. Avec une souris à 8 unités/mm et un relais à 65 536 unités/mm, le même geste produit 1 unité sur la souris et 8 192 sur le relais. VueFI convertit les deux en un pixel. Au-delà de 8 unités/mm, il multiplie le déplacement par 8 et le divise par la résolution de l’axe. En dessous, il conserve les unités reçues avant accélération, sauf pour les axes déclarés absents (résolution nulle). Chaque axe, molette comprise, conserve son reste signé entre les lectures et lors d’un nouvel inventaire des périphériques. Un changement de résolution remet ce reste à zéro.

Lorsqu’aucun de ces protocoles n’est installé sur l’interface USB, [usb.h](../runtime/usb.h) utilise USB I/O en lecture seule. Le code reconnaît le mode souris Boot déjà actif ou lit la disposition des champs décrite dans le [rapport HID](https://www.usb.org/sites/default/files/hid1_11.pdf). [hid.h](../runtime/hid.h) accepte les collections souris ou pointeur, les identifiants de rapport, les axes X et Y relatifs ou absolus, les deux boutons principaux et la molette verticale. Le décodage est limité à des paquets de 64 octets, des axes de 16 bits, quatre rapports de pointage par interface et des descripteurs de 4 Kio. Les entrées non reconnues sont ignorées. Aucune commande ne change le mode du périphérique.

Avec les réglages par défaut et après normalisation, VueFI applique la même accélération aux mouvements relatifs de Simple Pointer et de l’USB HID. Il prend la plus grande des deux amplitudes par rapport reçu. Jusqu’à 2 unités, le facteur vaut 1. Il croît linéairement jusqu’à 8 unités, où il atteint la longueur du grand côté de l’écran divisée par 640, bornée entre 1,5 et 4. Les deux axes partagent le même facteur et gardent leurs propres fractions. Chaque rapport déplace le curseur d’au plus un quart du petit côté sur l’axe dominant. La molette et les positions absolues ne passent pas par cette accélération.

[cursor.h](../runtime/cursor.h) calcule une fois les contours des pointeurs à l’échelle de l’écran. Chaque dessin temporaire est retiré du tampon après la copie vers le GPU. Quand seule la position du pointeur ou sa forme change, le firmware ne recopie que les rectangles concernés. Le navigateur utilise ses curseurs natifs sur les mêmes zones interactives.

[storage.h](../runtime/storage.h) énumère les volumes accessibles aux applications qui en ont besoin. Le chargement d’une autre application reste limité au volume de démarrage, identifié via [Loaded Image](https://uefi.org/specs/UEFI/2.11/09_Protocols_EFI_Loaded_Image.html). Les API de liste et de lancement sont compilées à la demande. L’heure est obtenue par [GetTime](https://uefi.org/specs/UEFI/2.11/08_Services_Runtime_Services.html). Le même code de vue est généré pour l’[aperçu](../runtime/preview.h), dont les informations machine et le système de fichiers sont simulés.

## Médias et contrôles avant le démarrage

Le choix du lecteur dépend de la provenance du fichier.

| Source | Préparation et lecture |
| --- | --- |
| `src` local | FFmpeg décode sur le poste de développement. VueFI prépare un [MP4 H.264 externe](large-video.md) pour les grandes vidéos, ou une suite d’images indexées et du PCM. Le [lecteur VFM](vfm.md) réutilise la dernière image et lit les différences quand le format le permet. |
| `direct src` | Le compilateur conserve les octets et sélectionne les [lecteurs nécessaires](../src/compiler/formats.js) d’après les sources possibles. Les lecteurs peuvent utiliser ces octets dans l’EFI ou sur le volume. |
| `src` HTTP(S) | Le [lecteur réseau](../runtime/net/remote.h) présente au décodeur la même interface de lecture par position que le disque. Chaque bloc manquant donne la main à la boucle d’événements. |
| `:file` | Le chemin vient de l’application au démarrage. L’attribut `formats` peut limiter les lecteurs disponibles. Les erreurs sont signalées sur le lecteur concerné. |

Pour `direct`, [le vérificateur](../src/media/probe.js) produit un module WebAssembly avec les lecteurs requis. Il n’inclut aucun gestionnaire de l’application. Les petits fichiers résident en mémoire. Pour les [grands films](large-video.md), la sonde demande au poste de développement des plages du fichier vérifié. L’aperçu possède aussi un import de lecture bornée pour cette configuration. Le chemin de fichier n’entre jamais dans l’adresse servie au navigateur.

La sonde appelle les mêmes [lecteurs](../runtime/stream.h) et le même [décodage vidéo](../runtime/decode.h) que l’exécutable. Elle vérifie les index requis, le début et la fin. Un défaut au milieu d’un fichier peut donc encore être signalé à la lecture. Le firmware garde une fenêtre de lecture pour le son et partage une surface vidéo RGB565. Les décodeurs H.264 disposent de leurs propres images de référence. Les lecteurs libèrent leurs ressources lors du retrait du composant. Les formats et budgets sont précisés dans les guides [MP4](mp4.md), [AVI](avi.md) et [audio](audio.md).

Le [mixeur](../runtime/media.h) produit du PCM stéréo avec une horloge interne à 48 kHz. La [sortie](../runtime/output.h) privilégie le protocole Audio I/O, puis AC’97 ou HD Audio Intel et AMD. Le [pilote USB](audio.md#casque-et-haut-parleurs-usb) exige une interface et des transferts compatibles. Sans sortie disponible, la vidéo avance avec l’horloge de l’application. Les pilotes font l’objet de tests distincts sur les périphériques virtuels. Une validation physique reste nécessaire pour une machine donnée.

## Entrées et sorties réseau

Les fonctions asynchrones prises en charge sont [compilées en machines à états](../src/compiler/async.js). Chaque attente rend la main au rendu et aux pilotes. L’exécution reprend avec les variables de cette invocation. Les [requêtes HTTP](../runtime/net/http.h) possèdent des limites indépendantes pour les en-têtes, le corps et les envois. Le JSON et les erreurs sont traités dans le même code natif dans l’EFI et dans l’aperçu.

Le choix d’une pile [lwIP](network.md) embarquée à la demande permet d’utiliser les mêmes clients TCP, DHCP et DNS au-dessus du protocole Ethernet du firmware et du pilote RNDIS USB. Le [Wi-Fi](wifi.md) fait appel à l’interface Wi-Fi 2 en priorité sur le firmware. Pour la [variante Intel 9560 ciblée](intel9560.md), le projet peut fournir son propre pilote UEFI. [Mbed TLS](https.md) vérifie les certificats en firmware. L’aperçu s’appuie sur les règles réseau et les certificats du navigateur. Les requêtes ne sont pas relayées par le serveur de développement.

Le [chargeur](../runtime/net/intel9560.h) utilise les services `LoadImage` et `StartImage`. Le pilote est compilé et chargé séparément. Cette séparation permet au firmware d’appliquer sa politique de démarrage à chaque image et aux autres applications de conserver leur taille. Le [pilote Intel](../drivers/iwm9560/port/main.c) publie les interfaces Wi-Fi 2 et Supplicant, puis une interface SNP quand l’adresse matérielle est connue. Il utilise un événement périodique UEFI pour traiter les notifications de la carte. Le protocole PCI I/O fournit les adresses DMA, qui peuvent différer des adresses du processeur. Le [test OVMF](../test/intel9560.qemu.js) exerce ce chemin avec un contrôleur simulé et le même binaire pilote que celui du build.

Trois lecteurs partagent le client de transport. Les [films indexés](streaming.md) suivent les positions demandées et conservent jusqu’à 32 Mio de pages. [La radio](radio.md) consomme les paquets MP3 dans leur ordre d’arrivée. [Les téléchargements](downloads.md) écrivent vers un volume choisi après confirmation. Chaque lecteur contrôle sa file et freine la réception lorsque la file est pleine.

### Pourquoi les films utilisent des plages HTTP

Une position temporelle dans un MP4 classique se traduit en numéros de paquets puis en positions de fichier. Un seul index et des adresses sur 64 bits permettent de traverser les parties FAT32 comme les plages d’un serveur HTTP. L’augmentation de la taille des requêtes sur une liaison rapide conserve les mêmes images encodées.

[HLS](https://www.rfc-editor.org/rfc/rfc8216.html#section-6.3) demanderait en plus la lecture de listes, la sélection des variantes, la gestion des discontinuités et le rechargement des listes en direct. [DASH](https://dashif.org/guidelines/iop-v5/) utilise un manifeste et une correspondance temporelle entre représentations et segments. Pour du [MP4 fragmenté](https://www.w3.org/TR/mse-byte-stream-format-isobmff/#media-segments), le lecteur devrait associer une initialisation à des fragments dont chacun fournit ses métadonnées. Le lecteur actuel repose sur l’index global d’un fichier ordinaire. Il n’interprète ni manifeste HLS ou DASH, ni chiffrement de contenu.

## Une image pour deux modes de démarrage

L’assembleur d’image est écrit en JavaScript et s’exécute uniquement sur le poste de développement. Un outil comme `xorriso` sait produire des images bien plus générales. Pour le petit arbre fixe de VueFI, cet assembleur évite d’imposer un utilitaire externe, un montage de volume ou des droits administrateur. Il utilise les tampons contrôlés par le compilateur, sans relire le dossier de sortie.

- [fat.js](../src/media/fat.js) place `EFI/BOOT/BOOTX64.EFI`, les applications secondaires, les pièces jointes et les médias externes dans une partition FAT16 ou FAT32. Les noms longs utilisent VFAT. Chaque fichier occupe des groupes de secteurs contigus de 2 à 32 Kio, alignés sur les blocs optiques.
- [iso.js](../src/media/iso.js) décrit les mêmes octets dans les arbres ISO 9660 et Joliet. Un [catalogue El Torito](https://uefi.org/specs/UEFI/2.11/13_Protocols_Media_Access.html) désigne le volume FAT comme image EFI sans émulation. Au-delà de 65 535 secteurs de 512 octets, le compteur du catalogue vaut zéro pour indiquer que le volume s’étend jusqu’à la fin du support.
- Une [entrée MBR de type `0xEF`](https://uefi.org/specs/UEFI/2.11/05_GUID_Partition_Table_Format.html) désigne cette même partition à partir du premier Mio. Le démarrage sur clé USB utilise des secteurs logiques de 512 octets. L’image ne contient aucun chargeur BIOS.

La partition FAT16 croît entre 9 et 512 Mio, métadonnées comprises. Au-delà, le générateur utilise FAT32. Les [plages de fichiers](../src/media/extent.js) alimentent l’image par blocs de 1 Mio. Les allocations de la table restent en mémoire, les données volumineuses restent sur disque. La somme des fichiers est limitée à 128 Gio. Les tables de répertoires ISO doivent tenir dans le premier Mio. Si une limite est atteinte, la compilation indique comment utiliser `vuefi build --no-iso`. Les dates sont fixes et les identifiants de volume dépendent du contenu. Chaque image est préparée avant le remplacement des fichiers de sortie.

## Serveur de développement

Le serveur écoute uniquement sur `127.0.0.1` et sert une liste fixe de ressources. Il compare les métadonnées des fichiers toutes les 150 ms, hors répertoires cachés, `node_modules` et `dist`. Il vérifie que les modifications se stabilisent pendant 60 ms et écarte les résultats devenus obsolètes en cours de compilation. Les compilations sont sérialisées. Des événements SSE annoncent les changements. Aucun script source ne passe dans le navigateur pour y être évalué.

Le serveur conserve en mémoire les [conversions terminées](../src/dev/media-cache.js) dans la limite de 96 Mio de données et d’index, avec au plus 64 entrées. Il écarte les moins récemment utilisées. La clé inclut le chemin, une empreinte SHA-256 du contenu, le type de lecture, le profil vidéo et le choix des outils. L’empreinte est revérifiée avant de conserver une nouvelle conversion. Les plafonds de stockage restent appliqués même lors d’une réutilisation.

Dans `dev`, le compilateur isole jusqu’à 65 536 entiers CSS dans un fichier C de données. Le [cache de code](../src/dev/cache.js) conserve un seul objet compilé. Il ignore les blocs vides de 64 Kio et limite le reste à 64 Mio. Les fichiers objets de plus de 512 Mio sont écartés. Une empreinte du code C généré, des ressources, des identités de conversion et des arguments du compilateur permet de le réutiliser. La nouvelle table de valeurs est compilée puis liée avec cet objet. Une modification du texte, des sélecteurs ou des polices qui change le code ou les ressources nécessite une compilation complète. Le serveur suppose le framework et la chaîne de compilation constants pendant la session. Redémarrez-le après leur mise à jour. La cible EFI utilise toujours les constantes directement dans le code généré et ne consulte aucun de ces caches.

À chaque publication, le serveur compare l’empreinte au dernier résultat servi. Lorsque seuls les entiers de style changent, l’instance active peut garder ses tampons, son focus et ses horloges. Elle reçoit une table de 4 octets par entier. L’URL est liée à une révision précise et la table doit correspondre à la taille exportée par le module. Le client redessine ensuite l’image. Pour une ouverture dans un autre onglet, le serveur dispose toujours du module complet et autonome.

Lorsqu’une nouvelle instance est nécessaire, le serveur compare localement les scripts, instances et références. Si la disposition des valeurs est compatible, le client recopie uniquement les zones explicitement exposées par la cible d’aperçu, puis relance le rendu. Une erreur de compilation suspend les valeurs jusqu’à la prochaine compilation réussie. Cette fonctionnalité ne modifie ni le stockage du firmware ni les images EFI. Une reconnexion, une erreur d’exécution ou une application qui lit un volume conduit à un nouvel état. La simulation n’a aucun import WebAssembly et n’accède à aucun fichier du poste.

## Compilateur système en option

Pour travailler sur la chaîne native ou utiliser les binaires disponibles localement, définissez `VUEFI_TOOLCHAIN=system`. Le `PATH` doit contenir `clang`, `lld-link` et `wasm-ld` avec les cibles nécessaires.

```sh
VUEFI_TOOLCHAIN=system node bin/vuefi.js doctor
VUEFI_TOOLCHAIN=system node bin/vuefi.js build examples/counter
VUEFI_TOOLCHAIN=system npm run test:uefi
```

Les tests locaux ont également exercé ce mode avec Clang et LLD 23 sur Linux x64. Cette option ne désinstalle pas la chaîne fournie par npm.
