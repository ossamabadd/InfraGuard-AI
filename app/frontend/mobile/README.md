# InfraGuard Terrain

Application d’inspection et de maintenance réalisée avec Expo, React Native et TypeScript. Le téléphone enregistre les données avant de les transmettre. Le travail peut continuer sans connexion.

## Configurer la synchronisation

Copiez le [fichier d’exemple](.env.example) vers `.env.local` dans ce dossier. Remplacez les adresses par celles de votre déploiement. Seules des URL publiques de configuration doivent figurer dans les variables Expo.

| Variable | Valeur attendue |
| --- | --- |
| `EXPO_PUBLIC_INFRAGUARD_API` | Origine HTTPS de l’API, sans le suffixe `/api/v1` |
| `EXPO_PUBLIC_INFRAGUARD_ISSUER` | Émetteur HTTPS complet du realm Keycloak, terminé par `/realms/infraguard` |

Les deux services doivent être accessibles depuis le téléphone sur les deux réseaux. Une adresse réservée au Wi-Fi local est insuffisante sur réseau mobile. Installez un nouveau build natif pour inclure les modules de tâches en arrière-plan. Redémarrez Metro après toute modification de l’environnement.

## Lancer le carnet

Depuis ce dossier, installez les dépendances avec `npm ci` (Node.js 24). Lancez `npm run start -- --go --lan` pour Expo Go, puis scannez le QR code avec votre iPhone sur le même réseau Wi-Fi. Utilisez `npm run web` pour le navigateur.

Pour le développement avec Metro, utilisez `npm run android` avec le SDK Android ou `npm run ios` sur macOS avec Xcode. Sous Windows, utilisez une copie à un chemin court, par exemple `C:\dev\ig`, si Ninja signale une limite de longueur de chemin.

### Redémarrer sans réseau

Pour travailler sur le terrain, installez une version qui embarque le code de l’application. Depuis le dossier mobile, utilisez **`npm run android:offline`** ou **`npm run ios:offline`** sur macOS. Ces commandes compilent la configuration Release en local. La compilation initiale peut nécessiter le réseau. Recompilez après un changement des URL. Prévoyez la signature appropriée avant toute distribution.

Le client de développement peut demander Metro au démarrage, même si le dossier est conservé dans SQLite. Pour vérifier la reprise, fermez l’application réseau coupé, relancez-la toujours sans connexion, puis réactivez un seul réseau. Une version autonome peut redémarrer sans le PC. Une autorisation de transfert encore valide reste nécessaire pour envoyer les données sans nouvelle connexion au compte.

Sur Android, la configuration Expo conserve le constructeur de la base WorkManager pendant l’optimisation R8. Si le dossier natif a été généré avant cette modification, sauvegardez vos éventuelles adaptations natives et régénérez le projet Android avec `npx expo prebuild --platform android` avant la compilation. La règle `androidx.work.impl.WorkDatabase_Impl` doit apparaître dans `android/app/proguard-rules.pro`.

Après un redémarrage, l’accueil indique si des envois terrain sont en attente, en cours ou à vérifier. Le nom du compte et les détails des tournées restent masqués jusqu’à l’authentification. Le badge en haut du carnet indique l’état des dossiers du carnet local.

## Tournées et réparations

1. Dans le build natif configuré, ouvrez **Mes tournées**. Utilisez **Se connecter** ou **Utiliser un code de connexion** pour vous identifier auprès de Keycloak.
2. Avant le départ, vérifiez l’indication **Disponible hors ligne** pour les étapes prévues. Ouvrez un équipement, renseignez les contrôles et joignez les preuves requises. Les photos peuvent être prises ou choisies dans la galerie. Touchez la photo pour placer un repère.
3. **Terminer l’inspection** fige les opérations en attente. L’application transmet les réponses et les preuves, puis attend la confirmation de la soumission. Un retour en correction conserve les réponses et les preuves du serveur. Un conflit de révision demande de comparer les versions.
4. Dans **Réparations**, ouvrez les consignes, démarrez les travaux, saisissez le compte rendu et joignez une photo. **Terminer la réparation** prépare l’envoi pour vérification. Le responsable technique clôture les travaux depuis le portail.
5. Sur un appareil personnel, activez **Envois après fermeture** au moment de la connexion pour autoriser la reprise des transferts une fois le processus arrêté. Le renouvellement du compte est protégé par SecureStore. **Compte et stockage** permet de le désactiver. La déconnexion conserve les dossiers et retire l’autorisation.
6. Pour consulter vos tournées après un redémarrage hors ligne, activez aussi la reprise dans **Compte et stockage** avant de partir. Cette option distincte exige le verrouillage sécurisé du téléphone et expire 72 heures après la dernière vérification interactive réussie des droits.

## Accéder au carnet local

- **Connexion** ouvre le carnet avec une adresse e-mail valide. **Inscription** permet aussi de saisir un nom.
- Cette session est locale, sans mot de passe ni vérification d’adresse. La déconnexion ferme la session. Le carnet reste partagé sur l’appareil.
- Sur un appareil neuf, Missions, Dossiers et Envois sont vides. Les missions préremplies d’une version précédente sont supprimées. Les saisies et preuves personnelles détectées sur ces missions sont reprises comme brouillons locaux, sans les preuves, l’historique ni les accusés d’exemple.

## Créer une inspection

1. Dans **Missions**, ouvrez **Nouvelle inspection**, saisissez l’équipement et choisissez son type pour obtenir la checklist.
2. Lancez l’inspection et renseignez les contrôles. Pour un **Défaut**, ajoutez une observation et au moins une photo. Vous pouvez annoter plusieurs photos et joindre une position GPS facultative.
3. Ouvrez **Vérifier le dossier**, puis appuyez sur **Terminer sur cet appareil**. Retrouvez le dossier en lecture seule dans **Dossiers** ou dans **Envois**.
4. Sur un téléphone configuré pour le portail, ouvrez **Envois → Lier le portail**. Validez le code avec votre compte et choisissez le site destinataire. Les dossiers terminés de ce carnet sans destination et les prochaines inspections sont envoyés automatiquement. Le portail les affiche dans **Dossiers Expo**, avec leurs réponses, notes, positions GPS, photos et repères.

Le téléphone conserve le fichier en mode avion. L’envoi reprend au retour du Wi-Fi ou des données mobiles et à la réouverture. Une erreur réseau déclenche de nouvelles tentatives avec un délai croissant, entre 5 secondes et 2 minutes. En build natif, le système peut aussi lancer les tâches en arrière-plan. [Expo décrit les limites de planification](https://docs.expo.dev/versions/latest/sdk/background-task/). Expo Go assure la reprise au premier plan. **Synchronisé** indique que le serveur a confirmé la réception. L’export manuel reste disponible.

Le portail accepte les fichiers jusqu’à 8 Mo. Une habilitation au site choisi est nécessaire. Les dossiers importés apparaissent en lecture seule dans **Dossiers Expo**. L’envoi direct d’une mission affectée est disponible dans le [mode Terrain connecté](../../../Documentation/LOCAL_SETUP.md).

## Stockage et vérification

Les builds natifs utilisent le pilote SQLite de WatermelonDB. Dans Expo Go, le pilote JavaScript de WatermelonDB enregistre ses données dans Expo SQLite. Les nouvelles photos et le fichier à transmettre sont conservés dans la base du téléphone. Le carnet reprend les inspections des versions précédentes. Le navigateur utilise AsyncStorage et IndexedDB.

- `npm run typecheck` vérifie TypeScript et `npm test` couvre les migrations, les files durables, les changements de réseau, les contrôles d’accès, les conflits et les reprises sur reçu.
- `npx expo export --platform android --platform ios` construit les bundles JavaScript natifs.
- Lancez `npm run export:web`, servez `dist` sur localhost avec `python -m http.server 8177 --bind 127.0.0.1 --directory dist`, puis lancez `npm run test:workflow -- http://127.0.0.1:8177` avec Chrome installé.
- Le carnet web fonctionne hors ligne après une première ouverture de la version exportée sur HTTPS ou localhost.

Les écrans d’accès reprennent le [logo InfraGuard](assets/icon.png). Les [illustrations techniques](src/Art.tsx) sont intégrées à l’application. La photo du test de galerie reste dans [tests/fixtures](tests/fixtures).

## Documentation

Consultez le [guide de mise en route](../../../Documentation/LOCAL_SETUP.md) pour le serveur, Keycloak et les essais de reconnexion. Les [diagrammes d’origine](../../../Conception/README.md) décrivent les rôles et les opérations métier.
