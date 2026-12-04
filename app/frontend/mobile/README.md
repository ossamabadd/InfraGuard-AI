# InfraGuard Terrain

Application mobile d’inspection en français, réalisée avec Expo, React Native et TypeScript. Le carnet s’ouvre sur une tournée d’exemple de la centrale solaire Atlas. La caméra, la galerie, les annotations et le GPS utilisent les capacités de l’appareil. Les missions, les décisions de supervision et les accusés de réception proviennent du scénario local.

## Lancer le carnet

Depuis ce dossier, installer les dépendances avec `npm ci` (Node.js 24). Utiliser `npm start` pour Expo Go ou `npm run web` pour le navigateur. Pour une compilation native avec WatermelonDB, utiliser `npm run android` avec le SDK Android, ou `npm run ios` sur macOS avec Xcode.

Sous Windows, compiler Android depuis un chemin court, par exemple `C:\dev\ig`, si Ninja signale une limite de 260 caractères. Installer les dépendances dans cette copie avec `npm ci`.

## Parcours d’inspection

1. Reprendre **Massif de fondation** ou préparer le kit du **Coffret de jonction**. Chaque kit contient la fiche équipement, la version de checklist et les dernières inspections disponibles, dans la limite de trois.
2. Ouvrir un contrôle, sélectionner un résultat et saisir l’observation. Pour un **Défaut**, joindre au moins une photo et décrire le constat. Chaque photo peut recevoir plusieurs repères. Le GPS facultatif enregistre les coordonnées, l’horodatage et la précision fournie par l’appareil.
3. Ouvrir **Vérifier le dossier** et terminer l’inspection. La demande d’envoi, les pièces jointes et les réponses sont conservées au redémarrage. Le dossier apparaît dans **Envois** avec son état métier et son état de transfert.
4. Dans **Serveur de démonstration**, sélectionner **En ligne** puis **Simuler la réception**. Chaque photo reçoit un accusé simulé avant le dossier. Une interruption permet de reprendre à la première pièce en attente. Un conflit doit être examiné avant la reprise.
5. Dans **Dossiers**, rechercher un équipement, rouvrir un dossier à corriger ou consulter un dossier approuvé en lecture seule. Le profil permet de réinitialiser explicitement le jeu de données et les pièces ajoutées.

## Stockage et fonctionnement hors ligne

Les builds natifs conservent les dossiers et intentions d’envoi dans WatermelonDB sur SQLite et copient les photos dans le répertoire de documents privé de l’application. Expo Go utilise AsyncStorage pour les dossiers. Le navigateur utilise AsyncStorage pour les dossiers et IndexedDB pour les photos. Les données de l’ancien parcours, y compris les photos d’exemple et leurs repères, sont reprises à la première ouverture.

Pour tester un démarrage web hors ligne, exporter avec `npm run export:web`, servir `dist` sur HTTPS ou localhost et ouvrir une première fois la page en ligne. Le service worker met en cache le code, les polices et les ressources de l’application.

Le backend du dépôt n’expose pas encore les API d’affectation, de médias ou de synchronisation. Le profil d’exemple fonctionne localement. L’authentification Keycloak, la politique d’accès hors ligne après authentification et les accusés de réception réels nécessitent l’intégration des services métier.

## Vérification

- `npm run typecheck` vérifie TypeScript. `npm test` couvre la migration, les preuves requises, la reprise du transfert et l’intégrité des dossiers.
- `npx expo export --platform android --platform ios` construit les bundles JavaScript natifs.
- Pour le test de parcours, lancer `npm run export:web`, puis `python -m http.server 8177 --bind 127.0.0.1 --directory dist`. Dans un second terminal, lancer `npm run test:workflow -- http://127.0.0.1:8177` avec Chrome installé. Le test utilise un profil temporaire, importe une image, fournit une position GPS de test, coupe le réseau, recharge le carnet puis vérifie la reprise.
- Sur téléphone, essayer la capture par caméra, l’import depuis la galerie et le refus des permissions GPS. Fermer et relancer le carnet en mode avion pour retrouver les preuves enregistrées.

Les illustrations techniques sont dessinées dans `src/Art.tsx`.

<details>
<summary>Source de la photo de démonstration</summary>

[Photo du massif](assets/sample-footing.png), générée avec l’outil ImageGen intégré. Prompt utilisé :

> Documentary sample inspection photo for a French mobile field app. Close view of one weathered pale concrete solar tracker footing with a galvanized steel post and bolts in a Moroccan solar field. One visible narrow diagonal fissure on the front face of the footing. Dusty gravel, midday daylight, natural smartphone perspective, landscape composition, no text, markings, people, or logos.

</details>
