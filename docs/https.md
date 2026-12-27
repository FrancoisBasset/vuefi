# HTTPS dans une application UEFI

Le modèle `weather` contient un exemple complet d’appel à une API publique par HTTPS. Lancez `npx vuefi new meteo -t weather`, entrez dans `meteo` puis lancez `npx vuefi run --network nat`. Si le firmware ne fournit pas de pilote réseau, commencez par le [diagnostic réseau](network.md). Aucune requête météo n’est envoyée avant votre choix.

- **Paris**, **Nice** et **Montréal** envoient les coordonnées fixes de la ville à [Open-Meteo](https://open-meteo.com/en/docs) et affichent la date UTC, la température, le vent et l’humidité. Les données sont attribuées à Open-Meteo, sous [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Le service gratuit est destiné à un usage non commercial. Vérifiez [ses conditions](https://open-meteo.com/en/terms) avant diffusion.
- **Local sample** interroge le serveur de démonstration lancé avec `npx vuefi network --demo` sur l’ordinateur hôte. Cet échantillon fixe sert à tester les champs JSON sans contacter le service météo. Il arrive par HTTP depuis la boucle locale, sur le port 8181.

## Chaîne de confiance

En firmware, [Mbed TLS 4.1.2](https://github.com/Mbed-TLS/mbedtls/releases/tag/mbedtls-4.1.2) et TF-PSA-Crypto sont compilés avec le projet. Le client utilise TLS 1.2 ou 1.3, impose la vérification des certificats et vérifie le nom attendu avant d’envoyer la requête HTTP. Il refuse une redirection de HTTPS vers HTTP. Les requêtes et les opérations sur les sockets rendent la main à la boucle d’événements. La vérification cryptographique elle-même peut prendre du temps sur un processeur lent.

Par défaut, le build embarque une copie des certificats publics fournis par [`tls.rootCertificates` de Node.js](https://nodejs.org/api/tls.html#tlsrootcertificates). La liste de confiance est celle de la version de Node qui compile le projet. Mettez votre version de Node et VueFI à jour, puis recompilez pour renouveler la liste et les bibliothèques. Le firmware ne lit aucun trousseau de l’OS. Les racines que la configuration cryptographique ne sait pas lire sont écartées. Ni la révocation en ligne OCSP/CRL ni les certificats client ne sont gérés.

Pour un réseau privé, exportez **uniquement les certificats publics de vos autorités** au format PEM dans `certs/site.pem` à l’intérieur du projet. Ajoutez ce fichier de configuration à côté de `App.vue`.

```json
{
  "network": {
    "ca": "./certs/site.pem"
  }
}
```

Cette option **remplace** le jeu d’autorités par défaut pour ce binaire. Les fichiers contenant une clé privée, les liens symboliques, les chemins hors projet et les certificats de serveur seuls sont refusés. La limite est de 256 Kio au total et de 128 autorités. Si le firmware ne peut pas lire une des autorités explicites, la connexion échoue. Le navigateur de prévisualisation conserve sa propre politique de confiance et ses règles CORS. Il ne consulte pas cette option.

## Dépannage

| Message ou symptôme | Vérification |
| --- | --- |
| `Cannot read the firmware clock` | Vérifiez la date et l’heure du firmware. La conversion utilise [GetTime et TimeZone](https://uefi.org/specs/UEFI/2.11/08_Services_Runtime_Services.html). Une horloge sans fuseau déclaré est traitée comme UTC. |
| `HTTPS needs a firmware RNG` | Il manque une source aléatoire compatible. Le client accepte EFI_RNG_PROTOCOL ou RDRAND et échoue si aucun ne fonctionne. Avec QEMU, utilisez `--network nat`, qui inclut un périphérique Virtio RNG. |
| `Untrusted HTTPS certificate issuer` | Vérifiez la chaîne présentée par le serveur, y compris les intermédiaires, et les autorités de confiance compilées. |
| `HTTPS certificate hostname mismatch` | Appelez le nom couvert par le certificat. Une adresse IP exige une entrée IP correspondante dans le certificat. |
| `HTTPS certificate date invalid` | Vérifiez la période de validité et l’horloge du firmware. |
| Fonctionne dans un navigateur seulement | Comparez le DNS, le pilote réseau, la confiance et les formats. Le client natif demande HTTP/1.1 sans compression de contenu. |
| Un transfert est coupé | Le client refuse un corps incomplet. Une fin de connexion TLS sans notification de clôture ne suffit pas à valider un corps de longueur inconnue. |

Le budget total des allocations TLS est de 24 Mio. Les limites des réponses s’appliquent séparément. Consultez [fetch, progression et JSON](fetch.md). Gardez les mots de passe, clés et jetons hors du code source. Le contenu d’un exécutable UEFI est lisible.

## Reproduire les essais

Dans le dépôt installé avec `npm ci`, lancez `npm run test:fetch` avec OpenSSL, QEMU et OVMF. Les certificats et clés de test sont éphémères. Les tests comparent les données reçues par le serveur à l’affichage du binaire. Ils vérifient les deux versions de TLS, les signatures RSA et ECDSA, une autorité étrangère, un nom erroné, un certificat périmé et une redirection vers HTTP. Le décalage d’horloge ne concerne que la VM.

`npm run test:fetch -- --public` ajoute des requêtes vers `example.com` et Open-Meteo. Ces essais volontaires dépendent de la connexion Internet et des services externes. La CI reste sur la boucle locale.
