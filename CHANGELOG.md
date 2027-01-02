# Changelog

## 0.100.0 · Modules et scènes 3D

- [Modules JS, TypeScript et JSON, npm et CDN](docs/modules.md) compilés par export, avec diagnostics et adaptateurs natifs partiels. Le verrou `vuefi.lock.json` permet de retrouver les mêmes sources HTTPS.
- `vuefi deps`, `vuefi cache clean`, `--offline` et `--frozen-lockfile`. Les URL concernent la compilation et ne nécessitent aucune connexion au démarrage.
- [Sous-ensemble Three.js](docs/three.md) sur canvas, géométries, projection, éclairage, textures, glTF et GLB statiques. Rendu logiciel, avec anticrénelage optionnel. Prise en charge de `renderer.setAnimationLoop`, `requestAnimationFrame` et `cancelAnimationFrame` avec arrêt des rappels en quittant la vue.
- Modèle `three` avec Facet, onglet **F9** dans la galerie et [quatre exemples de modules](samples/). Tests de l’aperçu, des dépendances réelles, du cache et des exécutables UEFI.

## 0.99.0 · Routage natif

- Créez des écrans dans `pages/` puis affichez-les avec `<RouterView />`. Les liens, les paramètres, les redirections, les dispositions, les gardes et les transitions sont compilés avec l’application. [Guide du routage](docs/routing.md).
- Essayez `vuefi new atlas -t router` puis `vuefi routes`. L’aperçu prend en charge les adresses directes, les boutons du navigateur et la reconstruction des pages pendant le développement.
- Utilisez `useRouter()` pour naviguer, `useRoute()` pour lire les paramètres et `watch` pour actualiser une fiche. L’historique garde les 64 dernières visites et leur défilement dans la session.
- Alt + gauche ou droite et les boutons latéraux des souris compatibles pilotent l’historique dans le firmware. Sur le PH317-52, recréez l’ISO complète pour mettre à jour ensemble le pilote et l’application.

## 0.98.0 · Tailwind CSS par défaut

- Utilisez les classes de [Tailwind CSS 4](docs/tailwind.md) dans les composants VueFI. Le compilateur officiel s’exécute sur la machine de développement. Les styles deviennent des données et des opérations natives pour l’aperçu et le firmware.
- Personnalisez le thème, appliquez des utilitaires dans vos règles CSS et faites varier les classes selon l’état, la largeur d’écran et les interactions. Les projets existants conservent leurs styles locaux et peuvent définir `"tailwind": false`.
- Essayez `vuefi new tableau -t tailwind` ou l’un des six autres modèles de la catégorie Tailwind CSS. La collection complète les regroupe sur la page F8.
- Le moteur de rendu gère aussi les anneaux, les ombres superposées, les dégradés coniques, le flou d’arrière-plan et les courbes de transition personnalisées.

## 0.97.2 · Molette USB sur Acer

- Après la connexion Wi-Fi avec `acer9560`, la molette verticale de la [Logitech 046d:c062](docs/acer9560.md#souris-usb-dans-lapplication) fait défiler la page et les conteneurs sous le pointeur. Le composant peut aussi écouter `@wheel`.
- Recréez la clé avec l’ISO complète issue de `vuefi build`. L’application et le pilote échangent désormais la valeur de la molette et doivent provenir de la même version.

## 0.97.1 · Libellé de connexion Wi-Fi

- Les modes `visible` et `blocking` affichent « Connecting to Wi-Fi » à gauche de la roue pendant l’initialisation Wi-Fi. Le texte reste fixe pendant l’animation et disparaît avec la roue.

## 0.97.0 · Indicateur de démarrage Wi-Fi

- Le réglage [`networkSpinner`](docs/network.md#indicateur-de-connexion-wi-fi) de `vuefi.config.json` accepte `off` (par défaut), `visible` et `blocking`. La roue apparaît en bas à droite si la première connexion Wi-Fi automatique prend plus de 250 ms.
- Le mode `blocking` suspend les interactions pendant cette initialisation. Les requêtes et le chargement des images continuent en arrière-plan et ne déclenchent jamais l’indicateur.

## 0.96.0 · Chargement progressif des images distantes

- Les [galeries et tableaux](docs/remote.md#listes-et-défilement) peuvent afficher plus de quatre images distantes. VueFI charge les lignes visibles et réutilise les vignettes au défilement dans l’aperçu et en UEFI.
- Les images fixes identiques partagent leurs pixels. Le cache des images décodées utilise au plus 32 Mio, récupère la mémoire des images hors écran et tient compte des consignes du serveur.
- Les [composants](docs/syntax.md#composants-et-événements) acceptent les listes en lecture seule et les déclarations de propriétés par nom avec `defineProps(['items'])`.

## 0.95.0 · Compilation de production et de développement

- `vuefi build` génère par défaut une application sans écrans ni raccourcis de diagnostic automatiques. Les contrôles de sécurité restent actifs. L’application peut traiter les erreurs réseau et afficher ses propres messages.
- `vuefi build --dev` conserve les diagnostics et écrit ses fichiers dans `dist/dev/`. `vuefi run` utilise ce même dossier. L’aperçu `vuefi dev` conserve les diagnostics.
- Sur [Acer avec le pilote `acer9560`](docs/acer9560.md), la production laisse F2, F4 et F8 au composant. Sans profil utilisable ou sur une machine incompatible, l’application démarre hors ligne. Après le passage ACPI, F10 reste réservé à l’arrêt. La station autonome conserve son interface.

## 0.94.1 · Images distantes dans l’aperçu

- Dans `vuefi dev`, si le navigateur masque `Content-Range` lors de la première lecture d’une [image distante](docs/remote.md#plages-http-cache-et-erreurs), VueFI redemande une fois le fichier entier, dans la limite de 1 Mio. Ce cas pouvait laisser une image vide après un appel à `fetch` réussi.
- Les plages suivantes, les requêtes `fetch` de l’application et les flux audio et vidéo conservent leurs contrôles de plage. Le lecteur UEFI reste inchangé.

## 0.94.0 · Souris USB dans les applications connectées sur Acer

- Sur le [PH317-52 avec le pilote `acer9560`](docs/acer9560.md#souris-usb-dans-lapplication), VueFI détecte la Logitech USB Laser Mouse `046d:c062` au démarrage ou en cours d’utilisation. Vous pouvez la rebrancher directement sur une autre prise sans relancer l’application. **F8** affiche le diagnostic sans interrompre le Wi-Fi.
- Le pilote réserve la mémoire nécessaire au contrôleur Intel xHCI. La souris fonctionne sur l’Acer testé après la correction du blocage à l’étape 16. Les tests sous QEMU couvrent la reconnexion sur quatre prises virtuelles.
- Dans ce mode, VueFI réinitialise le contrôleur USB au démarrage, même en l’absence de souris. Les autres périphériques du même contrôleur restent indisponibles pour la session. Le sélecteur Wi-Fi utilise le clavier intégré.

## 0.93.1 · Lecture HTTPS et HD Audio

- Pendant le chargement d’une vidéo par HTTPS, le contrôleur HD Audio peut continuer à lire des échantillons entre deux remplissages du tampon. VueFI comptabilise cette avance même si elle dépasse la moitié du tampon. Une lecture valide pouvait auparavant déclencher `Audio unavailable`.
- Le premier contrôle ignore le délai de préparation avant le démarrage du son. Si le contrôleur reste immobile pendant 300 ms après ce contrôle, VueFI signale toujours le blocage.

## 0.93.0 · L’application s’ouvre pendant la connexion Wi-Fi

- Sur l’[Acer PH317-52](docs/acer9560.md) avec un profil valide, le composant démarre dès le transfert UEFI. Le clavier, le rendu et les temporisations restent actifs pendant la recherche du réseau. Les appels à `fetch` attendent la connexion avant de décompter leur délai HTTP. F4 annule aussi les requêtes en attente.
- Après 10 ms de mesures initiales, la station demande le mode ACPI si nécessaire et poursuit dès que SCI_EN et l’autorisation radio sont stables depuis 100 ms. Le nouveau démarrage a été testé avec un contrôleur simulé et reste à confirmer sur le PC.
- [`vuefi wifi`](docs/wifi.md) enregistre le pilote dans `vuefi.config.json`. Les anciens projets peuvent relancer cette commande sans perdre leur fichier `.env`. Les commandes `vuefi check` et `vuefi build` reprennent le choix du projet.
- Le nom de l’ISO reprend le nom du projet. Les images avec profil Wi-Fi sont isolées dans `private/` et contiennent le mot de passe en clair. Pour partager une image sans profil, utilisez `vuefi build --public`.

## 0.92.0 · Connexion automatique sur Acer PH317-52

- Avec `vuefi build --network acer9560`, le [composant connecté](docs/acer9560.md) démarre sans menu après la connexion au profil intégré. Un profil valide sur le volume de démarrage entraîne la sortie des services UEFI sans confirmation.
- Sans profil compatible, le choix manuel reste disponible. **F4** permet de changer de réseau. La station autonome `vuefi network --acer9560` conserve son menu et sa confirmation.

## 0.91.1 · Réponses compressées dans l’aperçu

- `vuefi dev` lit désormais les réponses décompressées jusqu’à la fin du flux quand le navigateur masque `Content-Encoding` sur une requête CORS. Une réponse JSON valide pouvait être coupée à la taille compressée et provoquer `Invalid or oversized JSON`.
- `maxBytes` et la progression comptent les octets décodés. Les téléchargements vérifient que le nombre d’octets reçus correspond à la taille annoncée.

## 0.91.0 · Profil Wi-Fi dans une ISO privée

- `vuefi wifi` prépare [la configuration et le fichier local `.env`](docs/wifi.md) en conservant les valeurs et réglages existants. La commande ajoute les exclusions Git et active `network.wifi.embedInIso`.
- `vuefi build` intègre le profil au volume de démarrage de `vuefi-private.iso`. Les fichiers EFI séparés restent sans identifiants. Le même parcours fonctionne avec `build --network acer9560` et `network --acer9560`. Sur l’Acer, utilisez **F5** puis **Entrée**.
- **Le mot de passe est lisible en clair sur l’image et le support privé.** Utilisez `--public` pour produire `vuefi.iso` sans profil. Les projets existants conservent leur comportement tant que l’option reste désactivée.

## 0.90.0 · Applications connectées après ACPI sur Acer PH317-52

- `vuefi build --network acer9560` compile une [application VueFI avec la station ACPI](docs/acer9560.md) pour le PH317-52, BIOS Insyde V1.26. Les fichiers de démarrage et l’ISO sont dans `dist/acer-app/`. La cible standard et le lanceur de station restent disponibles.
- Le composant réutilise la connexion IP, le DNS et les sockets de la station pour `fetch` et les images distantes. Le clavier intégré permet de changer de réseau avec F4 et d’éteindre le PC avec F10. Le profil privé reste hors des images.
- `vuefi check --network acer9560` signale les incompatibilités avant le démarrage. Les tests sous OVMF utilisent une radio simulée et vérifient HTTPS, les images et la reprise après déconnexion. Sur le PC physique, seule l’obtention d’une adresse IP par la station est confirmée à ce stade.

## 0.89.0 · Station Wi-Fi autonome sur Acer Predator PH317-52

- La [station ACPI](docs/acer9560.md) pour Intel Wireless-AC 9560 a obtenu une adresse IP sur un PH317-52 avec BIOS Insyde V1.26. Elle démarre sans système d’exploitation. L’accès à Internet et les autres configurations matérielles restent à vérifier.
- `vuefi network --acer9560` crée une ISO autonome. `vuefi new station --network acer9560` génère un lanceur Vue. L’action `uefi.launchWifiStation('acer9560')` permet aussi d’ouvrir la station depuis un composant existant. Après confirmation, les services de démarrage sont terminés et la connexion reste dans la station jusqu’à l’arrêt du PC.
- Les deux pilotes Intel préservent les pointeurs de capacités PCIe. La station affiche les commandes PCI relues en cas d’erreur. Le pilote gère les groupes de calibration, la fin de la recherche passive et les changements d’autorisation radio.
- La commande `vuefi network` reconnaît la configuration Acer sous Linux. Les tests couvrent les conditions de refus, la reconstruction des sources fournies et les échanges avec une borne simulée sous QEMU.

## 0.88.1 · Réessayer après un blocage radio de l’Intel 9560

- Le pilote expérimental laisse le microcode d’initialisation lire les paramètres de la carte. Il vérifie ensuite le commutateur radio avant la calibration et autour du chargement du microcode principal. Une lecture indisponible et un blocage matériel ont des diagnostics distincts.
- Après un blocage au démarrage, **Scan** permet une nouvelle tentative sans quitter l’application. Recompilez votre projet et recopiez le dossier `dist/EFI` complet. Les nouveaux modèles Wi-Fi proposent aussi **F4**.
- Sous Linux, `vuefi network` affiche les blocages radio matériels et logiciels signalés par le système. Leur état peut changer au démarrage UEFI.
- Le [guide Intel 9560](docs/intel9560.md) détaille les codes. Le scénario de reprise a été testé avec un contrôleur simulé sous OVMF. Les échanges radio sur PC physique restent à confirmer.

## 0.88.0 · Pilote Wi-Fi expérimental pour Intel Wireless-AC 9560

- `vuefi network` reconnaît sous Linux la variante PCI `8086:A370`, sous-système `8086:0034`, révision `10`. Créez un projet avec `vuefi new station --network intel9560` pour essayer le [pilote UEFI natif](docs/intel9560.md).
- Le [PC Kit](docs/pc-kit.md) accepte aussi `--network intel9560`. Ses quatre programmes Wi-Fi partagent les mêmes fichiers de pilote et de microcode sur le support.
- VueFI privilégie le service Wi-Fi 2 du firmware. Si celui-ci manque, le projet configuré charge son propre pilote et le microcode Intel depuis son volume de démarrage. `useNetwork().wifiDriver` permet d’identifier le pilote sélectionné.
- Les tests sous QEMU et OVMF utilisent un contrôleur simulé et couvrent des connexions ouvertes et WPA2-Personal, DHCP, HTTP, HTTPS et le déchargement. **Le fonctionnement sur la puce physique reste à confirmer.**

## 0.87.1 · Films dont le son commence avant la première image

Lors de la conversion H.264, VueFI affiche la première image dès le début du son et conserve les horodatages des images suivantes. Les conversions de l’ancienne version sont régénérées au premier lancement. Si le lecteur refuse le MP4 converti, le diagnostic identifie ce fichier et ne conseille plus de retirer un attribut `direct` absent.

## 0.87.0 · Réveil des codecs HD Audio et connexions IPv4 et IPv6

Le pilote vérifie l’état réel du codec après la dernière attente et distingue un refus de réveil d’un dépassement de délai. Un composant déjà actif continue immédiatement. Le [test de routage](test/routes.c) couvre les délais de 0, 10, 64 et 200 ms, le refus explicite et le retour aux réglages d’origine après un échec.

Quand les adresses IPv4 et IPv6 arrivent à des moments différents, chaque requête attend la bonne adresse sans bloquer les autres. Le délai et l’annulation restent actifs. L’arrivée de la seconde adresse ne relance plus les gestionnaires `onOnline`. Un test OVMF vérifie HTTPS sur IPv6 avec un certificat dédié. Le [test VirtualBox](test/virtualbox.js) vérifie aussi la lecture HTTPS avec déplacement au-delà de 4 Gio et la présence du son stéréo.

## 0.86.0 · Une clé pour tester le PC

Le modèle `pc-kit` assemble quinze programmes et un menu natif. Lancez `vuefi new ma-cle -t pc-kit` puis compilez ce projet. Une même image propose les diagnostics matériels, le test audio, le lecteur de films et quatre outils réseau déclinés pour Ethernet, Wi-Fi et USB RNDIS. Le [guide PC Kit](docs/pc-kit.md) explique la sélection des interfaces et l’ajout facultatif d’un profil Wi-Fi privé.

## 0.85.0 · Vérifier un film et reprendre une connexion Wi-Fi

- `vuefi media film.mp4 --inspect` vérifie les index et les images aux deux extrémités, puis indique les pistes et le nombre de parties nécessaires sur FAT32. Ce contrôle en lecture seule utilise le décodeur de VueFI sans FFmpeg.
- Après un refus explicite du Wi-Fi ou la perte d’une liaison manuelle, `useNetwork().needsAction` signale qu’il faut demander une nouvelle connexion. Le minuteur de reconnexion et les requêtes `fetch` laissent le profil au repos. Les diagnostics distinguent la radio, la liaison USB et le câble Ethernet.

## 0.84.0 · Vérifier les pilotes sur son PC

Le modèle `devices` montre les protocoles réseau et audio détectés au démarrage. **F8** demande au firmware de lier ses pilotes réseau, sans lancer de connexion, et actualise les indicateurs. Le [rapport texte](docs/devices.md) précise les cinq résultats. Les composants peuvent lire `uefi.drivers` et appeler `uefi.detectNetworkDrivers()` indépendamment de la pile TCP/IP.

## 0.83.0 · Choose a network when creating a project and stream large movies over HTTPS

- `vuefi new theatre -t streaming --network wifi` prepares placeholders and a local setup guide. Other connected starters accept Wi-Fi, Ethernet and RNDIS as appropriate. Never copy a .env file or WIFI.CFG from a starter.
- Prefetch up to 4 MiB per sequential HTTPS range, validate the entity and publish complete 256 KiB pages as they arrive. Keep the previous frame visible during buffering. Cancel on seek and use smaller requests after a 416 response.
- Add native tests for generated projects and an optional continuous 720p HTTPS playback test. Document the command, memory limit and differences between firmware and preview.

## 0.82.0 · Avoid collisions with firmware audio streams

- Select a free HD Audio stream number shared by the chosen controller output and DAC. Exclude stream numbers already assigned to other outputs, including digital converters, even on an idle controller.
- Keep inherited routes intact. Test the reserved, exhausted and unassigned cases, the selected descriptor at both sample rates, and the analog paths on the ALC255 replay.

## 0.81.0 · Play an existing movie from the host

- Share one explicitly chosen MP4, M4V or MOV with the local demo catalogue using `vuefi network --demo --video ./film.mp4`. Serve byte ranges from disk on loopback. Reject changed files and unrecognised routes.
- Play a direct URL or open a JSON catalogue in the streaming starter. Exercise the demo, including a seek beyond the 4 GiB boundary, in OVMF.
- Add a reproducible 1080p AVC + AAC benchmark with pixel and stereo signal checks. Document streaming limits and the supported alternative to adaptive playlists.

## 0.80.0 · Show why a physical audio output could not start

- Report the failed HD Audio controller stage directly in Sound check, alongside the USB result. Keep the per-device inventory and add a summary to the optional hardware report.
- Expose `uefi.audio.status` and `uefi.audio.testTransferMs`. Count observed progress on HD Audio, AC97 and supported USB devices during the 600 ms signal. Firmware time alone cannot establish that the controller moved or that a speaker produced sound.
- Check reserved and active controller configurations by register replay. Verify the diagnostic, channel separation and recorded output with QEMU and OVMF.

## 0.79.0 · Check Internet access from Wi-Fi and USB

- Add the `usb-network` starter with on-demand DHCP and an explicit HTTPS check. Expose the same check in the Wi-Fi starter once an address is available.
- Test both applications with a local TLS 1.3 server. Wi-Fi association uses a firmware protocol double. The USB test runs with QEMU USB Ethernet. Neither test establishes physical compatibility.

## 0.78.0 · Offline SVG and font imports from HTTPS

- Add `vuefi asset <https-url> [--sha256 digest]`. Pin static SVG, TTF, OTF or WOFF files explicitly, verify their bytes on every build and keep the original URLs in components. Raster images, audio and video still load at runtime.
- Exercise rejected TLS certificates and redirects, local tampering, symlinks, invalid content and size limits. Compare an offline EFI with the preview using an imported vector and a generated typeface.

## 0.77.0 · Adaptive reads and multi-gigabyte H.264 validation

- Group consecutive 256 KiB range reads into requests up to 1 MiB for large movies on responsive links. Fall back to a single page after a seek or a slow reply. Keep the 32 MiB cache budget.
- Exercise 720p decoding on both sides of each 1 GiB FAT32 split, as well as a densely populated 5 GiB HTTP stream. Verify actual pixels after seeking to the last frame and rewinding. These are targeted checks rather than a sustained frame-rate benchmark.

## 0.76.0 · Opt-in USB networking without a firmware NIC driver

- Add `network.preferredInterface: "usb"` for Remote NDIS Ethernet with EFI USB I/O. Claim only a matching, unused control/data pair and release it on disconnect.
- Select the corresponding QEMU adapters for `run --network nat`, including builds with companion applications. The default VM still has networking disabled.
- Test DHCP, HTTP payloads, removal and reconnection with QEMU USB Ethernet. The optional public test verifies DNS and HTTPS over both transports. Physical USB tethering has not been validated.

## 0.75.0 · Audio controller compatibility and Wi-Fi rescans

- Select a free HD Audio output stream even if an earlier one was reserved. Support the optional immediate command interface on idle controllers without overwriting existing DMA rings.
- Keep Wi-Fi scan and connection tokens separate. Refresh signal quality on an active connection and retain the configured access point in crowded scans.
- Exercise DHCP and native JSON fetching over NAT on VirtualBox with Intel 82540EM and Virtio adapters. This test is opt-in.

## 0.74.0 · Link monitor and network profiles

- Simulate slow transfers or offline mode in `vuefi dev` and switch profiles without interrupting live reload.
- Add reactive HTTP counts, payload sizes, response timing and link uptime to `useNetwork()`. Inspect them in the connected-dashboard starter and the preview footer.
- Exercise interrupted transfers, fresh connections and exact byte counts in the preview and boot the monitor in OVMF.

## 0.73.0 · Downloads to a selected volume

- Inspect a file with HEAD, confirm size and ETag, verify reception without writing or save a new copy on a selected UEFI volume. Stream through a bounded queue and discard partial output on cancellation when possible.
- Add the Downloads starter, with a second confirmation before writing. The preview and default QEMU setup can verify receipt without writing to host disks.
- Test cancellation, two distinct payloads exceeding 1 MiB and exact byte comparison on a disposable FAT volume under OVMF.

## 0.72.0 · Live MP3 radio

- Add `useRadio()`, a three-second stereo buffer and a bounded streaming consumer for native HTTP and the development preview. Handle variable bitrate MP3, sample-rate conversion, optional in-band ICY metadata, stalls, stop and finite response completion.
- Try the Wideband starter with `vuefi network --demo`. Its local station uses a synthetic rain loop. No FFmpeg is needed to play it.
- Test long responses above 1 MiB without raising the ordinary fetch limit, 64-bit framing, reconnect by user action and continuous stereo capture in OVMF.

## 0.71.1 · USB audio detection

- Probe idle USB Audio Class 1 streaming interfaces. Only expose a compatible 48 kHz stereo output after the firmware accepts a silent isochronous transfer. Restore the alternate setting on exit and stop on removal.
- Report USB status on the audio bus and in the diagnostic export. OVMF detects the QEMU USB audio device and rejects unsupported transfers. Positive packet delivery is covered by a protocol double and still needs a capable physical host.

## 0.71.0 · Firmware audio outputs

- Prefer existing Audio I/O revision 4 output ports. The driver owns the controller and DMA. Keep the native HDA and AC97 paths for machines without that protocol.
- Select 48 or 44.1 kHz stereo, resample in place, keep asynchronous input valid until stop and bound the first handoff after a restart.
- Cover port order, unsupported revisions and failed stops in C. Add an optional OVMF recording test with a separately provided, checksum-verified AudioDxe 1.0.8. No third-party EFI driver ships in VueFI.

## 0.70.0 · Screening room

- Play compatible films and audio over HTTP(S) in the firmware and preview with validated 64-bit ranges, a bounded cache and native seeking.
- Add preload modes, buffering, transfer counters and progress, load and canplay events. Switch remote sources and release unmounted players.
- Try the streaming starter with a JSON catalog, remote posters and an audio/video player. Verify 4 GiB seeks, delayed playback and optional dense 1 GiB MOV transfers in OVMF.

## 0.69.0 · Photo journal

- Load PNG, GIF, JPEG and BMP from HTTP(S) with a reactive `:src`, optional local fallback, load/error events and CSS backgrounds.
- Share in-flight requests and validate byte ranges and entity versions. Keep local files separate from URL bindings.
- Exercise the new `remote-gallery` starter and an animated GIF over real HTTP in OVMF.

## 0.68.0 · Verified HTTPS from firmware

- Ship the native Mbed TLS 4.1.2 client, UEFI clock and entropy adapters, a trust snapshot from Node.js and optional project CA files. No system SDK, extra package or download is required at build time.
- Try the weather starter with Open-Meteo or a local sample. Test TLS 1.2 and 1.3, incorrect hostname, expiry, untrusted issuer and HTTPS downgrade on a loopback server under OVMF.
- Public DNS, HTTPS and live forecast requests can be tested explicitly with `npm run test:fetch -- --public`.

## 0.67.0 · Native fetch and JSON

- Compile async lifecycle hooks and handlers into native continuations. Add requests, cancellation, progress, response metadata, byte buffers and bounded JSON projection into reactive lists.
- Prefer a private UEFI Managed Network child to keep responses queued between frames. Exercise simultaneous TCP connections, all six methods, redirects and 1 MiB binary reads under OVMF.
- Add the HTTP client starter and `vuefi network --demo` for repeatable loopback tests. This version supports plain HTTP in the firmware. HTTPS is rejected in firmware until a verified TLS provider is included.

## 0.66.0 · Manage Wi-Fi profiles without embedding credentials

- [Wi-Fi starter](docs/wifi.md), scanning, signal quality, hidden SSID requests and wireless joins through firmware Wi-Fi 2 and its supplicant. Choose open networks, WPA2 PSK or advertised SAE support. Controllers require a compatible UEFI driver.
- `vuefi network --prepare` writes a private, unencrypted sidecar from local variables. Ordinary builds never read the password or copy this file into an ISO.
- Test missing drivers, filtering, selection, credential erasure, disconnect, real boot-volume I/O and UEFI events with a scripted Wi-Fi protocol over Virtio Ethernet. A physical radio has not been validated.

## 0.65.0 · Connect to a local network from firmware

- Add [useNetwork()](docs/network.md) and the Network starter. Request DHCPv4, listen for IPv6 router advertisements, configure an IPv4 address or a resolver and react to connection changes.
- Integrate the lwIP callback API with UEFI Simple Network adapters. Bind firmware drivers on demand after short USB boot paths. No network stack is linked into offline projects.
- `vuefi run --network nat` provides a virtual Ethernet controller. Test address assignment, disconnect, reconnect, manual configuration and the missing-driver diagnostic in an actual EFI application.

## 0.64.0 · Read long movies from disk, including beyond 4 GiB

- [Long distance](docs/large-video.md) opens a native MP4, M4V, MOV or VFS movie. Support 64-bit box and chunk offsets, a six-hour clock, bounded packet indexes, independent sound and picture seek, and 1080p input within the decoder profile.
- Convert long sources with FFmpeg on the development machine. Feed the player from an external MP4 or a set of 1 GiB parts. Verify and preview large originals through bounded reads.
- Write large images incrementally using a shared FAT32, El Torito and ISO layout. Test a real GiB of JPEG packets, a two-hour H.264 and AAC timeline, and a sparse movie that crosses 4 GiB in USB and optical OVMF boots.

## 0.63.0 · Route analog audio through mixers and selectors

- Trace stereo output paths, set input amplifiers, prefer a detected headphone and restore the codec when switching or quitting. Support independent CORB/RIRB lengths and 64-bit DMA on capable idle HD Audio controllers.
- Add [Sound check](docs/audio.md) to the starters and include both hardware utilities in the downloadable kit. Expose master gain, mute, a short stereo/channel test and manual output selection to components.
- Exercise an ALC255 speaker/headphone topology with a register replay. Check actual PCM channel isolation on emulated HDA and AC97. Physical sound is still unverified.

## 0.62.0 · See what the firmware actually finds

- Add the [devices starter](docs/devices.md), PCI inventory, audio initialization stages and a confirmed report export to an explicitly chosen writable volume.
- Inspect host controllers and codec IDs with `vuefi devices`, `vuefi audio` and `vuefi network`. Host output and firmware results are independent.
- Add a Hardware tab to the showcase and test two consecutive, non-overwriting exports in OVMF.

## 0.61.1 · Calibrate the six-second signal

- Fix the [Signal check](docs/testcard.md) film so the hand makes one revolution per loop. Earlier versions showed three turns in the same six seconds.
- Check every decoded frame, the illuminated center, the alternating left and right pulses and the first frame after looping.
- Compare twelve flashes with the captured output of HD Audio and AC97 in QEMU using [`npm run benchmark:sync`](docs/performance.md#comparer-la-cadence-du-son-et-de-limage).

## 0.61.0 · Try the native players before installing the tools

- Download [the starter kit](docs/kit.md) from a successful GitHub Actions run. It contains the tested npm package, standalone EFI and ISO builds of Cue Studio and Signal check, licenses and SHA-256 checksums. The full 26-app image is a separate download.
- Export the same files locally with `npm run test:package -- --export ./kit`. The test checks a project installation and an isolated global installation before writing to a new directory. Run `npm run test:kit -- ./kit` to boot all four outputs under QEMU with OVMF. GitHub runs this check before the upload.
- Start with the [French guide index](docs/README.md) or browse the media and starter tables in the README. Check documentation coverage and archive versions in CI.

## 0.60.0 · Fit a grid to its text

- Support `min-content`, `max-content` and `fit-content()` on grid tracks, including implicit tracks and spanning items. Give capped tracks their space before sharing it with fractional tracks. Respect weights below one and treat a default implicit column as 1fr.
- Share first and last text baselines across a grid row. Grow auto rows for the text above and below the shared line. See [the interactive route card](docs/sizing.md).
- Accept `fit-content(length)` in element dimensions and flex bases. Resolve the length using the final parent, font size and box sizing, including percentages and calculations.

## 0.59.0 · Position controls over a picture

- Align absolute and fixed children on either axis of a flex or grid container. Resolve explicit insets at the padding edge when box sizing is enabled. Distribute remaining space to auto margins and self alignment.
- Anchor overlays to grid areas, spans and negative lines without consuming cells or creating implicit tracks. Follow block siblings when both vertical offsets are automatic.
- Try [the three-chapter video player](docs/position.md). Its controls exercise alignment, seeking, focus retention and pointer hits in preview, with keyboard checks on bootable images.

## 0.58.0 · Check the original files before building

- Browse all 26 starters with `vuefi new --list`. Use the same categories and numbers in the project wizard.
- Run `vuefi check` to validate direct media, even inside conditional views or companion applications. Report the responsible component, line and column. Accept project-relative media names with or without a leading `./`.
- Build a separate verifier from just the required native readers, sharing one input window. Verify the bytes selected for the EFI and ISO before writing build outputs. See [the compiler architecture](docs/architecture.md).
- Test a separate global npm installation of the packed archive alongside local installation in CI. Document the global GitHub tarball command and PATH checks.

## 0.57.0 · Open local files in a named frame

- Direct links and image map regions to a named iframe in the same component. Load a native view, plain text, an image, a movie or an audio player from the project. Allow `direct` on links and embedded media.
- Dispatch `@load` after layout. Keep fragment links and explicit labels inside their own document. Preserve focus and the existing player on repeated activations of the same source.
- Run the [miniature control room](docs/navigation.md) with the two Signal check files. Change sources using the keyboard or pointer. Verify release of active audio when the frame changes.

## 0.56.0 · Align controls on a small screen

- Choose `safe` or `unsafe` overflow alignment, physical left and right, and edges relative to each item. Combine multiword positions with `place-items`, `place-self` and `place-content`.
- Respect `direction: rtl` in flex layouts, grid tracks, spanning cells and logical text alignment. Preserve the focus order.
- Collapse a flex item without losing the cross size of its original line. Remeasure the branch once regardless of nesting, compiling the extra pass only for applications that use it.
- Try the [interactive palette](docs/alignment.md) and its keyboard shortcuts in the preview and on the bootable image.

## 0.55.0 · One file to check a machine

- Use `<video direct src="./card.mp4" controls />` or `<audio direct src="./tone.wav" />` to keep compatible compressed media in one EFI. Validate the original with the native decoder at build time. Storage options also work with the original data. The default conversion path is unchanged.
- Create a [Signal check](docs/testcard.md) project with `vuefi new signal -t testcard`. Check the picture, pointer, keyboard, left channel and right channel without a converter. F5 opens this app in the [26-app showcase](docs/examples.md).
- Run matching event listeners in template order. Keep `.once` independent per listener across rerenders. Remounting the element restores those listeners.
- Check original bytes in the installed package, mixed output and frame advance in the preview, and isolated 600 Hz signals through the guest audio device. Test the fallback display without a sound card.

## 0.54.0 · Open a movie from disk

- Press **F7** in the [library](examples/library/App.vue) to play the supplied [Cove MP4](docs/mp4.md) directly on a bootable volume. Switch between film and soundtrack with the same file.
- Open local MP4, M4V and MOV files with H.264 Baseline or Motion JPEG and optional AAC-LC. Read variable timestamps, seek from indexed frames and synchronize audio on one clock. Other profiles still work through the normal `src` conversion path when supported by FFmpeg.
- Build the [freestanding decoder](runtime/vendor/README.md#h264bsd) in a separate object only for file readers that include these extensions. Reuse that object in development. To keep the earlier video reader set, specify `formats="vfm,avi"`.
- Compare reference images, seeks and audio samples, read the unconverted attachment in QEMU and exercise motion and stereo HD Audio in VirtualBox.

## 0.53.0 · Choose file decoders

- Set `formats="wav,mp3"` on `<audio :file>` or `formats="vfm"` on `<video :file>` to limit the extensions that a player can open. Omit it for the original behavior. Each reader has its own list, including in repeated components.
- Omit unrelated decoder sources and licenses from the EFI and reuse memory across track changes in the preview. [Compare sizes and audio samples](docs/performance.md#sélection-des-décodeurs).
- Exercise individual decoders with the installed package and both virtual machines. Check the same track after changing codecs several times.
- Fix a short AAC transient when the encoder switches window shape before a block of short transforms. A [regression test](test/aac.test.js) covers the exact bitstream across multiple loops.
- Run two independent test modules at a time in CI. Verify that the local runner includes every module once.

## 0.52.0 · Soundtracks on disk

- Play the first AAC-LC soundtrack from a local M4A, MP4 or MOV. The [library](examples/library/App.vue) opens original files from mounted volumes. The preview and firmware use the same code.
- Index local media chunks, respect the sample timeline and apply a simple edit list. A delayed soundtrack starts with silence. Short loops trim the encoder delay and padding.
- Compare mono and stereo [samples and seeks](test/m4a.test.js) with FFmpeg. Reject fragmented movies, external references and invalid packet tables through the player’s error event.

## 0.51.0 · AAC-LC from a volume

- Open an ADTS `.aac` file in the media library or through `<audio :file="path">`. The firmware reads original packets from a 64 KiB window and mixes one or two channels with the other players. The `src` conversion path remains available.
- Read optional ID3 tags and build a packet index. Reconstruct the preceding transform on seek, with separate state per track. Compare six sampling rates, two simultaneous tracks, errors and recovery with [the AAC tests](test/aac.test.js).
- Ship the 0BSD [Miniaac](runtime/vendor/README.md#miniaac) source in the package and include its notice in the native reader.

## 0.50.0 · Responsive edges and CSS comparisons

- Compile `min()`, `max()` and `clamp()` with nested arithmetic. Resolve parent percentages, font sizes and viewport units in native code.
- Use relative padding, margins and gaps, the `inset` shorthand and reactive percentages on individual sides. Grid items use the width of the tracks they occupy. See the [interactive tide card](docs/responsive.md).
- Bind `flexBasis`, `rowGap`, `columnGap` and CSS sides directly to reactive values. Bound dimensions accept up to 500 %, as in a style sheet.

## 0.49.0 · Select and copy the page

- Select a word with a double click, extend a range across styled paragraphs and copy it to the internal clipboard. Press Ctrl+A within a group or copy through an element reference. Try [the boarding card](docs/selection.md).
- Support `user-select` with `text`, `all`, `none`, `contain` and `auto`. Read `uefi.selection` and `uefi.selectionTruncated` from the template or a handler. Keep selections tied to stable keys, including reversed lists.
- Apply the same geometry to highlighting and pointer input after wrapping, transformation, scrolling and text reordering. Center explicit multiline labels using their full height. Ignore consecutive clicks far apart when detecting a double click.

## 0.48.0 · Ogg Vorbis from a volume

- Select an Ogg Vorbis file in the media library or open it with `<audio :file="path">`. The firmware and the preview use the same decoder, without a conversion step. See [the file reader](docs/audio.md#ouvrir-un-ogg-vorbis) for memory and input limits.
- Validate a single stream and its page checksums, seek to a sample, loop short effects and keep the mixer's working set in a fixed cache. Compare six sampling rates to independent PCM and test stereo output on a virtual sound card.
- Preserve OGG, OGA, AVI and GIF attachment names in the plain ISO directory as well as FAT and Joliet.

## 0.47.0 · Unicode pictograms

- Render supplementary characters from local fonts and monochrome symbols from Noto Emoji and Noto Sans Symbols 2. Use HTML references, CSS escapes, Vue bindings, Canvas and SVG text.
- Handle surrogate pairs and presentation selectors together across line breaks, directional runs, pointer selection, deletion, password masks and clipboard operations. Search extended glyphs by code point and fit wide masks into monospace cells.
- Match Unicode literals, ranges and escapes in form patterns. Quantifiers consume code points and input lengths still count UTF-16 units.
- Try [Journal de vol](docs/unicode.md). The firmware tests step through all three indicators and edit the flight name.

## 0.46.0 · High-precision audio sources

- Open 24-bit and 32-bit integer or 32-bit and 64-bit floating-point WAV files directly from a volume. The same reader plays uncompressed tracks in Motion JPEG AVI.
- Respect valid bits in extensible PCM headers, bound finite samples and silence invalid floating-point samples. Output stays stereo 16-bit. No additional file-sized buffers.
- Check decoded samples against FFmpeg across seeks and block boundaries. Exercise a 24-bit soundtrack and short floating-point loops on virtual HD Audio devices.

## 0.45.0 · WebVTT conversations

- Position up to four concurrent cues above the player controls. Support percentages, line numbers, independent alignment, voice labels, emphasis, underlines and named text colors.
- Compile overlapping intervals to a searchable timeline. Read the joined text, active count, first speaker, identifier and timestamps in Vue or `@cuechange` without disturbing the audio clock.
- Try [Radio du matin](docs/captions.md). The same example exercises a backward seek and caption switching in the preview, QEMU and VirtualBox.

## 0.44.0 · Faster live previews

- Relink compatible scalar CSS edits with the existing preview code. Reuse unchanged media conversions across component edits. Both caches are local to the running server and bounded in memory.
- Update the live style table in place. Keep the audio timeline, video frame, pointer focus, caret and Canvas intact during compatible edits.
- Watch local fonts and VFM attachments. Check content and conversion settings before reusing a clip and reapply storage budgets. Keep the EFI build independent.
- Use `npm run benchmark:dev -- --all` to compare each starter pixel by pixel with a fresh build at two resolutions.

## 0.43.0 · Group opacity

- Blend the complete group once after drawing the background, children, text, images and video. Preserve coverage with nested groups, filters, keyframes and transforms. Experiment with the [route overlay](docs/opacity.md).
- Allocate the firmware composition buffer on demand, grow only when needed and release it before starting a child EFI. Show an error even if allocation fails on the last frame.
- Blend aligned groups in pixel rows, retaining the fast video path. Exercise every opacity level in the native test and compare the layered SVG against the preview in QEMU and VirtualBox.

## 0.42.0 · Generated content

- Style `::before` and `::after` with a separate cascade, variables and native layout. Combine escaped strings, `attr()` and reactive data attributes. Use `content: ""` for shapes or backgrounds.
- Keep generated content outside structural and relational selector counts, focus order and event targeting. Anonymous text fragments inherit styles without matching explicit span selectors.
- Use the same [weather station](docs/generated.md) in the preview and on the bootable image. Check that clicking a generated count reaches the source button.

## 0.41.0 · GIFs from disk

- Open a GIF directly from a firmware volume with `<img :file="path">`. Preserve transparency, patch disposal, interlacing, per-frame delays and finite loops. Read from a 64 KiB window and drop the reader when the picture is removed.
- Pause, play or restart the animation from an image ref. Copy the current frame to a Canvas. The existing `src` path still supports video conversion for a single-file EFI.
- Press **G** in [Landscapes](docs/images.md) for a 48-frame animated postcard. Compare every frame against FFmpeg, test independent players, reloading and a truncated frame, and exercise the reader under QEMU and VirtualBox.

## 0.40.0 · Cue Studio

- Open [Cue Studio](docs/studio.md) with F4 in the gallery or create a project with `vuefi new desk -t studio`. Annotate a twelve-second stereo film, drag its waveform, step one frame at a time and jump between named cues. The default build embeds the film and sound effect in a single EFI.
- Read per-channel peaks with `peakAt(column, columns)`. Only referenced sources carry the index. Draw the full track without touching disk, even if a converted movie is external.
- Combine screen queries with commas, exact dimensions, aspect ratios and negation. Reflow nested columns and grids when automatic rows stretch them. Disabled controls now respect rounded corners and CSS opacity.
- Exercise the studio in the two preview sizes, QEMU, VirtualBox and an isolated npm installation. Boot all 25 templates from one hybrid image.

## 0.39.0 · Tables with shared borders

- Keep vertical spans inside their row group. Use `rowspan="0"` to follow the remaining rows of a dynamic group. Choose `table-layout: fixed` to size tracks from columns and the first visible row or leave automatic sizing to account for long words.
- Resolve collapsed cell borders one segment at a time. Honor hidden edges, stroke widths, patterns, transparency and merged cells. Restore `border-spacing` when switching back to separate borders.
- Add `caption-side`, `empty-cells` and a [shooting schedule](docs/timetable.md). Exercise the same keyboard sequence in the preview and in both virtual machines. Omit table layout code and collapsed border maps from unrelated applications.

## 0.38.0 · Styling groups of controls

- Select an ancestor or an earlier sibling using `:has()`, including direct children, adjacent or later siblings and nested paths. Compile each component’s paths once and match them together in reverse tree order.
- Use `:placeholder-shown`, `:in-range` and `:out-of-range` on fields. Keep `:enabled` and `:optional` off unrelated text. Distinguish `:read-only` from an explicit `[readonly]` attribute.
- Run a [preflight checklist](docs/relations.md) in the preview, QEMU and VirtualBox. Cover conditional, hidden and reordered nodes, selector limits, live field constraints and reset.

## 0.37.0 · Motion JPEG from the drive

- Open [classic MJPEG AVI](docs/avi.md) through `<video :file>`, including an optional PCM soundtrack. Support original files attached to the ISO or selected after boot. Other codecs in a `src` video still use automatic build-time conversion.
- Index RIFF chunks in file order. Reuse the JPEG decoder, video buffer and PCM mixer. Time each frame using the exact stream ratio, available as `frameRateNumerator` and `frameRateDenominator`.
- Compare unconverted samples across seeks and a loop. Exercise missing indices, held frames, invalid headers, unsupported codecs and recovery. Boot the file picker example from a virtual USB drive and check stereo output in QEMU and VirtualBox.


## 0.36.0 · Keyed audio and video players

- Use `v-for` with video, audio and animated GIFs. Reordering a keyed list keeps each decoder, playhead, focus and volume with the same item. Recycle removed players before opening new files.
- Get the rendered order with a [template ref list](docs/media.md#lecteurs-dans-une-boucle). Use `pads.value[i].play()` or the corresponding controls and events in each row. Reject ambiguous refs and duplicate keys.
- Test simultaneous mixing, full replacement of 16 players and nested lists. Compare the same ISO with the preview while seeking and reordering in both QEMU and VirtualBox.


## 0.35.0 · Indexed JPEG video

- Add [`compression="jpeg"`](docs/media.md#réduire-la-taille-dun-film) and `vuefi media --compression jpeg` for detailed films. Keep RGB565 adaptive compression as the default. Use the same audio track and timing in both modes.
- Decode independent [VFM3 packets](docs/vfm.md#images-jpeg-de-vfm3) into the video buffer. Support embedded clips, streamed files and `:file`. Reuse the optional MIT-licensed JPEG decoder without pulling in PNG for video.
- Exercise odd frame dimensions, corrupt packets and recovery. Compare the preview with independent decoded samples. Verify seeking, captions, moving images, pause, looping and both audio channels in firmware.


## 0.34.0 · Intrinsic sizes and flexible lines

- Size elements from their live content with `min-content`, `max-content`, `fit-content` and `flex-basis: content`. Keep `inline-flex` compact in an ordinary parent.
- Resolve auto bases before min and max constraints. Recalculate available column space after text wraps. Lay out percentage children at the final stretched size.
- Respect right-to-left flex axes, logical and reversed alignment, last baselines and odd-pixel auto margins. The default multi-line flex alignment now stretches rows. Use `align-content: flex-start` for compact lines. Set `min-width: 0` or `min-height: 0` to let an explicit flex container shrink its children below their automatic minimum.
- Boot the [departure board guide](docs/flex.md) and compare the panel to the preview after switching the wrap and direction. Test keyboard focus and pointer hit areas.

## 0.33.0 · MP3 files on disk

- Open local MP3 files through [`<audio :file>`](docs/audio.md#ouvrir-un-mp3-depuis-une-clé) and browse them in Media library. Keep compressed attachments intact across preview, ISO and FAT.
- Index Layer III frames once and decode on demand. Restore the bit reservoir and filter state on seeks. Honor Xing and Info trim fields for mono and stereo, including variable bit rates.
- Compile the [CC0 decoder](runtime/vendor/README.md#minimp3) only for applications with an audio file reader. Share the 64 KiB input window with the existing PCM reader.
- Compare decoded samples to an independent reference at six rates. Test malformed files and recovery. Capture a 600 Hz signal from a compressed file on both channels in QEMU and VirtualBox.

## 0.32.0 · Reactive paths and gradients

- Draw [elliptical arcs and calibrated dashes](docs/svg.md) from live SVG coordinates. Support skew, separate corner radii, gradient transforms, focal circles, reflection and repeat.
- Add Canvas `arcTo`, per-corner `roundRect` radii, dashes, bevel and miter joins, two-circle radial gradients and [fractional drawing constants](docs/canvas.md#contours-et-lumière). Show moving dashes and an offset light in Orbit lab.
- Merge a stroke's coverage before compositing. Process only active edges on each scanline, share one 64 KiB stroke mask and accelerate common gradients. Check the optimized output against individual fills and compare the two vector panels with the preview in QEMU and VirtualBox.
- [Benchmark simultaneous HD video and two animated drawings](docs/performance.md#vidéo-et-tracés-simultanés) using the same clock, player and renderer as an ordinary project.

## 0.31.0 · Pictures from disk

- Open PNG and JPEG files from a firmware volume in the [viewer and media library](docs/images.md). Read in 64 KiB windows. Preserve PNG transparency and clear partial results on failure.
- Include the [Wuffs readers and license](runtime/vendor/README.md) only for dynamic images. Keep the counter executable unchanged in size. Preserve four-letter extensions across FAT, ISO and preview attachments.
- Hoist function declarations in setup. Allow a computed value to call a function declared further down and retain the effect's dependencies.
- Verify every pixel of a PNG in the preview. Exercise format changes, a truncated JPEG and a second load in QEMU and VirtualBox.

## 0.30.0 · Stereo balance and precise playback

- Keep fractional sample positions through speed changes, seeks and short loops. Read raw WAV samples at the source rate and interpolate across the loop boundary. Keep the decoded video frame and exposed frame number on the same clock.
- Add [stereo balance](docs/audio.md#balance-et-boucles) to audio and video. Try the slider in Field radio. Meter each channel after gain and update the native controls with inherited or reactive `accent-color`.
- Size nested controls with a fixed, inflexible basis before spacing the row. Keep the reset button inside the player when its caption changes.
- Capture an 80-frame WAV on an ISO, test both channels in QEMU and VirtualBox and check channel isolation in QEMU. Compare mixed samples against their exact expected values in the preview.

## 0.29.0 · Constraint validation and radio groups

- Compile literal input patterns to bounded native tables. Check individual addresses in multiple email fields. Expose [validation flags, messages and control methods](docs/validation.md).
- Report errors next to the first unhandled control. Support localized messages, reactive constraints, draft submissions, per-field invalid events and form-level CSS states.
- Isolate radio groups in separate forms and embedded views. Check required groups consistently and cycle between enabled options with the arrow keys.
- Exercise the same keyboard sequence on a bootable ISO and in the preview. Test an invalid handler that removes another field, lookups before binding, reset and submission.

## 0.28.0 · Box sizing, responsive dimensions and media framing

- Implement explicit `box-sizing: content-box` and `border-box`. Count padding and independent edge widths once across flex, grid, input, image and positioned layout. Retain the previous defaults when no mode is specified.
- Resolve [dimension expressions](docs/styles.md#dimensions-et-calculs) with parentheses, arithmetic, fractional percentages and relative lengths. Reject incompatible units and division by zero at the declaration.
- Apply `aspect-ratio`, `object-position` and `background-position`. Preserve the intrinsic width of an image given just its height. Keep image maps aligned with visible pixels after cropping.
- Compare a bootable ISO with the preview for fractional flex widths, pointer activation, text editing, reactive sizing and moving an image, wallpaper and decoded video inside their frames.

## 0.27.0 · Wrapped text and directional labels

- Share lines between text, nested links, emphasis and highlights in [mixed paragraphs](docs/documents.md#composer-une-ligne). Keep punctuation with its word, support optional breaks and preserve nonbreaking spaces. Place inline blocks as units.
- Use the same line fragments for drawing, focus outlines and pointer interactions. Keep an element's identity through reflow. Compare narrow and wide layouts on a booted ISO.
- Resolve `dir="auto"` and isolate `bdi` labels using the letters available in the app. Preserve digit order in simple right-to-left labels. Test the visual order independently of the original logical value with a generated OpenType face.

## 0.26.0 · Menus and visible lists

- Render [styled options](docs/choices.md) with local images, native SVG, inline formatting and checked or disabled styles. Use `selectedcontent` in the first button to display the active option. Try the aircraft menu in the forms starter.
- Set `size` on a select to keep several rows visible. Navigate with the keyboard, mouse and wheel. Extend multiple selections with Shift. Restore default selections on reset.
- Preserve the highlighted value after a reactive reorder. Dismiss an empty menu. Test the menu, visible list and form on bootable images and compare them with the preview.

## 0.25.0 · Lossless frame compression

- Choose an encoding per frame using literal pixels, solid runs, repeated spatial patterns and at most eight consecutive temporal updates. Preserve RGB565 pixels and reuse the same decode buffer after random seeks.
- Play [VFM1 and VFM2](docs/vfm.md) in firmware and preview. Export to an older application with `vuefi media --vfm1`. Report the actual format, dimensions, cadence, duration, sound and file size.
- Check every visible pixel of two independent synthetic films, compare forward and reverse seeks on a booted ISO, validate corrupt indices and exercise both versions of the format. Reproduce size comparisons with `npm run benchmark:media`.

## 0.24.0 · Multilingual captions

- Select up to eight local [WebVTT tracks](docs/media.md#sous-titres) with a native CC button, the C key, a reactive binding or a video ref. Keep captions in sync through seeks, pauses and loops.
- Preserve line breaks, wrap to the available space and expose track metadata, cue text and change events. Report unsupported WebVTT formatting at build time.
- Switch between English, French and hidden captions in the cinema starter. Compare the paused HD frame and its caption area in the preview and on bootable images.

## 0.23.0 · Video profiles and synchronization

- Set a [video conversion size and frame rate](docs/media.md#choisir-la-qualité) in the template or in `vuefi media`. Keep the 480 × 270, 24 fps default and add profiles up to 1280 × 720, with a portrait orientation for vertical sources.
- Correct non-square pixels, honor rotation metadata and preserve audio and video track start offsets. Index a delayed video over a single shared black frame.
- Size the shared decode buffer to the actual video dimensions. Keep support for earlier VFM files. Expose `frameRate`, `frameCount` and `currentFrame` on video refs. Synchronize metadata even when a label precedes the player.
- Compare 30 fps HD material with the preview after seeking in QEMU. Test seeking, playback, pause, looping and both stereo channels under VirtualBox on HDA and AC97. Measure video frame changes separately from UI callbacks in the benchmark.

## 0.22.0 · Component reference and navigation

- Publish [compatibility tables](docs/compatibility.md) for HTML, all 22 input types, CSS, Vue, events, SVG, MathML, formats and hardware. Check the tables against compiler registries and parse a sample for every documented CSS property.
- Add twelve native [component guides](docs/forms.md) with runnable code. Exercise their interactions and build the documented applications as EFI, ISO and preview.
- Fix pointer navigation to fragment targets inside nested scroll areas. Test ordinary content, keyboard focus and the last cell of a table with sticky headings on a booted ISO.
- Test M4V, OGA and JPEG extensions alongside other local media inputs.

## 0.21.0 · Reactive selectors and data attributes

- Compile inherited [CSS variables](docs/selectors.md) with fallbacks, class and state changes, media queries and local overrides. Limit the number of compiled alternatives per declaration.
- Style sibling elements with `+` and `~`, group selectors in `:is()`, `:where()` and `:not()` and count elements by position or type. Recompute positions when conditional children change.
- Match attributes by word, prefix, suffix or substring. Read reactive `data-*` values through `dataset` on element references, event targets and listener owners.
- Preserve the clicked child through native button activation and check the same selector interactions on a booted ISO and in the preview.

## 0.20.0 · Scrolling and borders

- Add [two-axis viewports](docs/table.md) with draggable thumbs, sticky columns, keyboard paging, nested scroll chaining and stable position by element identity. Expose dimensions and scroll offsets to native refs and event handlers.
- Fix duplicate movement when keyboard focus reveals a control. Clamp positions after content shrinks and coalesce position changes into the final scroll event.
- Measure preformatted lines independently and preserve long lines in `pre`. Set `white-space: pre-wrap` for wrapping.
- Render independent border styles, colors and widths, including dashed, dotted and double lines. Use the same edges for image sizing, maps, video controls and pointer input.
- Boot a table on an ISO, drag both bars with a USB tablet, select the last cell and compare the results with the preview.

## 0.19.0 · Native layout

- Place responsive, nested [CSS grids](docs/grid.md) with named areas, rows, columns, spans, implicit tracks, dense placement, fractional sizes and per-cell alignment. Include the placement engine only when a component uses grid features.
- Improve Flexbox sizing when siblings hit opposing constraints, add fractional factors, `wrap-reverse` and align the first text baselines. Explicit `display: flex` now defaults to a row. Use `flex-direction: column` to retain the old direction. Unstyled containers still stack vertically.
- Test keyboard focus across a reactive rearrangement of a nested grid. Compare three frames of the booted ISO with the preview.

## 0.18.0 · Intel HD Audio

- Add a second native [audio driver](docs/audio.md) for available Intel HD Audio controllers and direct analog stereo outputs, with 48 kHz and 44.1 kHz playback. Keep AC97 support and silent playback without a compatible device.
- Defer codec output settings until playback. Check the stream and command engines before releasing DMA memory.
- Select a QEMU device with `vuefi run --audio hda`, `ac97`, `auto` or `none`. Run `npm run test:virtualbox` to capture both stereo channels in a second emulator.
- Verify Intel ICH6 and ICH9 in QEMU and the emulated STAC9221 and AC97 in VirtualBox. Physical hardware remains unverified.

## 0.17.0 · Display and memory

- Retain the previous frame when memory allows. Send changed bands to GOP, restore the cursor and invalidate the screen after launching another EFI. Keep a single-buffer fallback.
- Speed up opaque fills, native video scaling and image compositing. Upload only the changed area in the preview.
- Budget node storage from the expanded component tree and literal loop bounds. Exclude video buffers and decoding from audio-only programs.
- Add a [repeatable benchmark](docs/performance.md) for QEMU and WebAssembly, plus exact pixel and allocation fallback tests.

## 0.16.0 · One boot, 24 apps

- Add [Firefly ferry](examples/lantern/App.vue), a playable Canvas game, [Frame monitor](examples/pulse/App.vue) for live timing samples, and [Departures](examples/departure/App.vue), a video launcher with two native utilities.
- Build a single [showcase image](docs/examples.md) containing all 24 starters, their four companion EFI programs and three external media files. Keep the eight-app gallery available without FFmpeg.
- Exercise the actual showcase ISO over emulated USB, returning from every app before publishing the build artifact. Share QMP and pixel checks across the firmware tests.

## 0.15.0 · Ink & paper

- Add [interactive drawing](examples/sketch/App.vue), Canvas pixel buffers, nested path clips, erasing and painting behind existing strokes. Copy the current image from a video or image ref. Cache repeated video frames.
- Compile SVG clip paths, alpha and luminance masks, reactive path commands, transforms and points. Respect coverage for pointer interaction.
- Test native tablet drawing and undo against preview, plus masks, image references, channel bounds and captures before and after a video seek.

## 0.14.0 · Media library

- Read [PCM WAV](docs/audio.md) directly from a volume and convert mono, stereo, 8 and 16-bit streams to the native mixer rate. Expose both channel levels.
- Open [BMP images](docs/images.md) at runtime. Observe intrinsic dimensions, completion and load errors. Package explicit local attachments on the boot media and in preview.
- Add three starters for playlists, interactive picture viewing and the media browser. Test malformed files, attachment collisions, installer coverage, pixel comparisons and recorded audio in QEMU.

## 0.13.0 · Volumes

- Browse up to 32 mounted filesystems in the native file picker and explorer, with volume labels, free space and qualified paths. Switch with F6 in the explorer.
- Read additional batches beyond the first 128 directory entries. Keep all accesses read-only and launches on the boot volume.
- Test volume selection in the isolated preview and play a VFM from a second disk under OVMF.
- Buffer 320 ms of AC97 audio through disk reads. Resample frame timestamps to their nearest slot, preserving motion in millisecond containers and testing Theora with distinct frames across FFmpeg versions.

## 0.12.0 · Streaming

- Keep small clips in the executable and [stream larger ones from the boot volume](docs/media.md). Include generated resources in the FAT, ISO 9660 and Joliet trees, with FAT16 images up to 512 MiB.
- Add a portable indexed format, the `vuefi media` command, runtime file selection, duration displays and draggable timeline and volume controls.
- Test missing and corrupt files, mixed audio, additional media formats, and actual streaming with OVMF and VirtualBox. Preserve the final frame duration for compressed still scenes.

## 0.11.0 · Daybook

- Add [session notes](examples/editor/App.vue), selection by mouse or keyboard, multiline scrolling, a private clipboard, optional long text buffers and keyboard shortcuts.
- Use extended UEFI keyboard input when available. Model repeat and release, with an explicit timeout on firmware. Add drag and drop, single-contact input, cursor images and session speed settings. See [input limitations](docs/input.md).
- Add clock, ISO week and RGB pickers. Animate indeterminate progress. Test real key combinations, a tablet drag and time selection from an ISO in OVMF.

## 0.10.0 · Field kit

- Add [eight interactive widget panels](examples/widgets/App.vue) with F1–F8 navigation and an editable table.
- Compile reactive records, homogeneous lists, watchEffect, dynamic components and object bindings into C. Bind multiple selects and checkbox groups to lists.
- Add native text operations, synchronous value functions and bounded loops. [Guide and limits](docs/reactivity.md).
- Verify lifecycle, state restoration, error handling and keyed focus in the preview and test the gallery ISO in OVMF.

## 0.9.0 · Form and time

- Add [CSS keyframes, interaction transitions, animation events, Vue Transition and a timing demo](docs/motion.md).
- Composite rotated and scaled groups, apply software filters and map hits back to their original controls.
- Load trusted local TTF, OTF and WOFF fonts at build time. Add support for extended Latin, Cyrillic and Vietnamese glyphs in source text.
- Compare a generated cubic font and the animated demo with native ISO captures in OVMF.

## 0.8.0 · Axis

- Add [session settings](examples/setup/App.vue), responsive grids, wrapping flex lines, min and max constraints, positioned elements, scrollable panels and sticky table headers.
- Compile scoped CSS selectors, native interaction states, variables, media queries and Vue object/array bindings. Render gradients, shadows, opacity, image fitting and independent corners. [CSS reference](docs/styles.md).
- Share hit testing and paint order, restrict input to visible regions and compare the setup ISO with preview frames under OVMF.

## 0.7.0 · Orbit lab

- Add a [motion study](examples/orbits/App.vue) with native Canvas 2D, interactive SVG, MathML and keyboard shortcuts. Use the same software rasterizer in the preview and in UEFI.
- Add lifecycle hooks, frame updates, cancellable timers, change watchers, Greek letters and mathematical signs. See the [drawing and timing reference](docs/graphics.md).
- Check real animated frames, reset behavior and Canvas output under OVMF, with additional tests for clicks through paths, images and gradients.

## 0.6.0 · Shoreline trail

- Add a [trail log](examples/fieldbook/App.vue), inline formatting, lists, annotations, shared table columns, local anchors and image maps.
- Compile template fragments, scoped and named slots, scalar event payloads and component models.
- Resolve local documents, CSS, JSON metadata, image sources and embedded views on the host. See [semantics and limits](docs/documents.md).
- Verify table updates and reset in firmware against the same preview frames.

## 0.5.0 · Flight plan

- Add a [form starter](examples/forms/App.vue), 22 input types, select, option groups, datalist, multiline editing, meters, progress bars, details and dialogs. A file picker browses the application volume in read-only mode.
- Add typed two-way bindings, validation, focus commands, template refs and native keyboard, pointer, input and form events. Support `v-show` and `v-text`. See [forms and event semantics](docs/forms.md).
- Exercise the new interactions in WebAssembly and compare a keyboard-driven session against the native ISO under OVMF.

## 0.4.0 · First light

- Compile local `video`, `audio`, `source` and WebVTT `track` elements into the standalone EFI. Use native controls, reactive bindings, timed events and player refs. Try `vuefi new projection -t cinema`.
- Use FFmpeg and ffprobe on the build host for projects with media. No codec installation on the target. See [formats and limits](docs/media.md).
- Play mixed stereo PCM through Intel AC97 (8086:2415) via PCI I/O. Use Web Audio in the preview. Report unavailable audio to the application and continue displaying the video.
- Test real firmware video frames and measure the output waveform with QEMU and OVMF.

## 0.3.1 · Layout and focus

- Keep keyboard focus when conditional elements disappear or keyed lists change order. Start long pages at the top until the user navigates.
- Redistribute space in rows with capped flex items. Respect the border, padding, corner radius and natural proportions of PNGs. Clip the caret inside short fields.

## 0.3.0 · Neutral controls and faster mouse travel

- `vuefi new` now starts with `minimal`, a working application without CSS. Use `-t counter` for the previous starter. The eight gallery applications define their own themes in their Vue components.
- **Visual change for existing projects.** Unstyled pages use black 16 px text on white, modest spacing and compact rectangular controls. Controls with custom backgrounds keep their colors on hover. Use `outline-color` and `outline-width` to style focus. See the [migration notes](docs/syntax.md#styles).
- Accelerate larger relative movements according to screen dimensions while preserving fine motion, wheel speed and absolute tablet coordinates. Limit unusually large reports and avoid full-screen repaints when only the cursor changes.
- Rebuild the EFI or ISO and replace the image on your test media.

## 0.2.2 · Relative mouse movement

- Fix the cursor jumping between screen edges on UEFI systems that report high-resolution relative motion. Scale each axis using the device's resolution and keep fractional movement between reports.
- Prefer direct Simple Pointer devices when the console also relays their events. This keeps button presses and releases together.
- Rebuild the EFI or ISO and replace the old image on your test media.

## 0.2.1 · Pointer input

- Use an absolute USB tablet in QEMU. Document the EFI, USB Tablet and xHCI settings tested with VirtualBox.
- Read UEFI Simple and Absolute Pointer devices and compatible USB HID mouse reports, including signed packed axes and the wheel. Discover newly exposed interfaces during execution.
- Draw an antialiased arrow, hand and text cursor with press feedback. Update just the cursor area on motion within one target. Match the shape to the control in the browser preview.
- Rebuild existing EFI and ISO files to include the changes.

## 0.2.0 · Hybrid UEFI images

- `vuefi build` now writes `dist/vuefi.iso` alongside the native EFI files. The image includes the current build’s companion applications and needs no external packaging tools.
- Use `vuefi build --no-iso` for EFI files alone. Existing images are left untouched.
- `vuefi run` boots the ISO as a virtual USB drive. Use `--media cdrom` for optical boot or `--media folder` for the previous directory mode.
- `npm run gallery` also builds a hybrid image with the eight examples and both launcher tools.

## 0.1.0 · First source release

- Compile Vue-style single-file components to standalone x86-64 UEFI applications.
- Use typed refs, computed expressions, local components, props, events, conditions, loops, inputs and embedded PNGs.
- Preview changes locally with WebAssembly, keep compatible ref state and boot native images under QEMU.
- Read firmware data and directory entries, and launch sibling EFI applications through firmware services.
- Start from eight examples including a four-level puzzle and a launcher with two child images.
- Build one bootable gallery with all eight examples, numeric shortcuts and a shared volume.

See the [language reference](docs/syntax.md) and [firmware guide](docs/uefi.md) for scope and known limitations.
