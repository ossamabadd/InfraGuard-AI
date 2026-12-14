# InfraGuard — Mise en route locale

Ce guide utilise une instance de développement privée. Le projet ne crée aucun compte ni dossier métier de démonstration. Les identifiants réels restent hors de Git.

## Démarrer les services sur le PC

Prévoyez JDK 21 ou plus récent, PostgreSQL, Docker Desktop pour Keycloak et Node.js 24 pour les deux applications. Les commandes suivantes utilisent PowerShell depuis la racine du dépôt.

1. Définissez `KC_BOOTSTRAP_ADMIN_PASSWORD` dans le processus qui lance Docker, avec un secret réservé à cet environnement. Lancez `docker compose -f compose.identity.yml up -d`. La console écoute sur <http://localhost:8180> et le [realm fourni](../app/backend/identity/infraguard-realm.json) s’importe au premier démarrage.
2. Dans un deuxième terminal, lancez l’API avec les commandes ci-dessous. Le script PostgreSQL utilise un cluster InfraGuard séparé sur `127.0.0.1:5433`. Flyway applique les migrations au démarrage. Si vous utilisez un serveur existant, consultez les [options de connexion](../README.md) et sauvegardez la base avant migration.

```powershell
Set-Location app/backend
.\scripts\Start-LocalPostgres.ps1
$env:SPRING_SECURITY_OAUTH2_RESOURCESERVER_JWT_ISSUER_URI = 'http://localhost:8180/realms/infraguard'
.\mvnw.cmd spring-boot:run
```

3. Vérifiez la santé du service sur <http://localhost:8080/actuator/health>. Le contrat d’authentification exige un émetteur OIDC configuré et l’audience `infraguard-api`.
4. Dans un autre terminal, lancez le portail. Ouvrez <http://localhost:5173/> pour respecter les redirections du client `infraguard-web`. Le serveur Vite relaie les appels API au port 8080.

```powershell
Set-Location app/frontend/web
if (!(Test-Path .env.local)) { Copy-Item .env.example .env.local }
npm ci
npm run dev
```

## Activer les comptes et les sites

Dans le realm **infraguard**, créez les utilisateurs et attribuez les rôles de realm. Utilisez le champ **ID** du compte comme identifiant utilisateur dans les habilitations, jamais son adresse e-mail. Une habilitation comporte l’UUID du site, celui du compte et un rôle local.

| Compte | Rôle Keycloak | Accès sur le site | Utilisation |
| --- | --- | --- | --- |
| Technicien | `technician` | `TECHNICIAN` | Inspections et réparations affectées, consultation de ses propres imports |
| Responsable technique | `supervisor` | `SUPERVISOR` | Travail terrain, gestion des équipements, tournées, validation, planification et supervision |
| Administrateur | `admin` | `ADMIN` | Comptes et habilitations uniquement |
| Ancien profil d’inspection | `inspector` | `INSPECTOR` | Compatibilité pour les inspections affectées et les imports du compte |

L’administration est exclusive, même si le jeton contient aussi des rôles terrain. Le lien de gestion des comptes ouvre la console Keycloak, qui exige une autorisation d’administration distincte.

1. Connectez le responsable et ouvrez **Référentiel**. Créez un site, une zone et les équipements. Le créateur obtient l’habilitation `SUPERVISOR` sur ce site. Publiez une checklist avec les contrôles et les preuves nécessaires.
2. Pour le premier accès administratif à chaque site, un opérateur habilité intervient dans la base InfraGuard. Repérez l’UUID dans `catalog_site`, puis remplacez les deux paramètres ci-dessous. Cette opération d’initialisation ne confère aucun rôle Keycloak.

```sql
INSERT INTO catalog_site_access (site_id, principal_id, site_role)
VALUES ('<uuid-du-site>', '<uuid-du-compte-administrateur>', 'ADMIN')
ON CONFLICT (site_id, principal_id, site_role) DO NOTHING;
```

3. Avec ce compte administrateur, ouvrez **Habilitations par site**, sélectionnez le site, renseignez l’UUID du technicien et son nom d’affichage éventuel, puis attribuez le droit **Technicien**. Faites de même pour les autres personnes autorisées. L’API d’habilitation ne permet pas d’accorder le rôle `ADMIN`.
4. Avec le responsable, ouvrez **Tournées → Planifier une tournée**. Choisissez un site, un technicien, une version de checklist, une échéance et les équipements dans l’ordre de passage. Vérifiez l’heure locale de l’appareil utilisé pour la planification.

## Connecter le mobile

Une URL limitée au réseau Wi-Fi du bureau ne fonctionne plus quand le téléphone passe en 4G ou 5G. Utilisez deux origines HTTPS accessibles sur les deux réseaux, par exemple via un accès privé de l’organisation, avec des certificats reconnus. Le QR code Expo sert à charger l’application. Il ne connecte pas le téléphone au serveur métier.

| Paramètre | Configuration |
| --- | --- |
| `KC_PUBLIC_URL` | Origine HTTPS de Keycloak, fournie au lancement de Compose |
| `SPRING_SECURITY_OAUTH2_RESOURCESERVER_JWT_ISSUER_URI` | Même origine suivie de `/realms/infraguard`, joignable depuis Spring |
| `VITE_KEYCLOAK_URL` | Origine de Keycloak que le navigateur peut joindre |
| `EXPO_PUBLIC_INFRAGUARD_ISSUER` | URL complète et identique à celle de l’émetteur Spring |
| `EXPO_PUBLIC_INFRAGUARD_API` | Origine HTTPS de Spring, sans `/api/v1` |

Adaptez les redirections et les origines du client web si le portail change d’adresse. Le proxy HTTPS doit conserver l’origine attendue pour les requêtes et permettre la connexion WebSocket. Les clients publics utilisent PKCE S256. Le client `infraguard-mobile` accepte `infraguard://oauth` et le flux **OAuth 2.0 Device Authorization Grant**. Si le realm existe déjà, vérifiez ces paramètres dans Keycloak. Accordez la portée `offline_access` aux comptes autorisés à renouveler les transferts en arrière-plan. Une session révoquée ou expirée impose une nouvelle connexion.

Dans `app/frontend/mobile`, copiez [.env.example](../app/frontend/mobile/.env.example) vers `.env.local` si ce fichier n’existe pas. Renseignez les deux URL et relancez Metro. Les variables Expo sont visibles dans le bundle. N’y placez aucun secret. Utilisez `npm ci` et reconstruisez le client natif avec `npm run android` ou `npm run ios` sur macOS pour intégrer les modules de tâches. Le [guide mobile](../app/frontend/mobile/README.md) décrit également Expo Go et le carnet web.

Pour tester un **redémarrage sans réseau**, installez une compilation autonome avec `npm run android:offline` ou `npm run ios:offline` sur macOS. Elle embarque le code JavaScript. Un client de développement peut le réclamer à Metro lors du redémarrage. Recompilez la version autonome si les URL changent.

Gardez le mode de développement sur une infrastructure privée. Avant tout déploiement, configurez un service d’identité de production. Consultez la [documentation des conteneurs Keycloak](https://www.keycloak.org/server/containers) et le [guide d’administration](https://www.keycloak.org/docs/latest/server_admin/index.html).

## Vérifier le fonctionnement hors ligne

### Tournées affectées sur le build natif

1. Ouvrez **Mes tournées**, puis connectez le technicien en ligne. Sur son téléphone personnel, il peut cocher **Envois après fermeture** avant de se connecter. Cela autorise le stockage du jeton de renouvellement dans SecureStore. La session interactive reste verrouillée après un redémarrage.
2. Attendez **Disponible hors ligne**, puis désactivez le Wi-Fi et les données mobiles. Renseignez les contrôles. Joignez les photos nécessaires, les repères et la position éventuelle. Choisissez **Terminer l’inspection**. Vérifiez que le nombre d’envois en attente augmente.
3. Rétablissez seulement les données mobiles, sans appuyer sur **Actualiser**. Vérifiez la réception dans **Missions** du portail. Répétez sur un autre équipement avec seulement le Wi-Fi. Les opérations déjà confirmées conservent leur identifiant et les parties de photo déjà reçues sont réutilisées. La [recette de redémarrage](RECETTE_HORS_LIGNE.md) décrit aussi la vérification après fermeture complète hors ligne.
4. Si le responsable demande une correction, le mobile récupère le motif et les réponses à la prochaine synchronisation. Seuls les changements et les nouvelles preuves repartent. En cas de conflit, **Comparer avec la version serveur** permet de choisir chaque réponse. Si le refus concerne le contenu et que la révision est inchangée, utilisez **Revoir les éléments non envoyés**.
5. Après approbation, vérifiez les anomalies liées aux défauts déclarés. Une anomalie validée permet de planifier une réparation. Le technicien peut la démarrer et la terminer hors ligne, avec un compte rendu et une preuve photographique. Le responsable vérifie ces éléments et clôture les travaux dans le portail.

L’application ouverte réagit au changement de connexion et au retour au premier plan. En arrière-plan, [Android et iOS décident du moment d’exécution des tâches Expo](https://docs.expo.dev/versions/latest/sdk/background-task/). La fréquence minimale demandée est de 15 minutes, sans garantie de délai. Une fermeture forcée peut imposer de relancer l’application. Vérifiez les messages de reconnexion et les autorisations du site si une opération reste en attente.

### Consultation après redémarrage

**Compte et stockage → Activer la reprise sur cet appareil personnel** autorise une réouverture via le verrouillage sécurisé du téléphone. Cette option est distincte des envois après fermeture. Elle ne contient aucun jeton d’API. Sans autorisation de transfert, reconnectez le compte pour envoyer après un redémarrage.

Une vérification interactive réussie des droits ouvre une fenêtre de 72 heures. Une lecture, un échec réseau ou une tâche lancée sans interface ne prolongent pas cette autorisation. La révocation d’un accès est détectée à la prochaine vérification en ligne. Les données concernées sont alors masquées. La déconnexion retire les autorisations de reprise et d’envoi sans effacer les saisies ni les preuves.

**Retirer les copies serveur préchargées** supprime uniquement les copies récupérables qui n’ont jamais été modifiées. Les brouillons, les preuves, les opérations en attente et les accusés restent sur le téléphone.

### Carnet local et Expo Go

Le profil du carnet est local et partagé sur cet appareil. Il n’ouvre aucun droit sur le serveur. Dans **Envois → Lier le portail**, validez le code avec Keycloak et sélectionnez un site habilité. Les dossiers terminés sans destination et les futures inspections sont affectés à ce site. Un dossier déjà affecté conserve son destinataire. La déconnexion du carnet retire la liaison.

En mode avion, terminez une inspection puis rétablissez le réseau. Dans Expo Go, laissez le carnet ouvert ou revenez au premier plan. Après réception, **Envois** affiche **Synchronisé**. Le portail présente ces copies en lecture seule dans **Dossiers Expo**. Un responsable y voit les dossiers des sites supervisés. Le technicien accède à ses propres imports tant qu’il conserve l’habilitation.

Le transfert manuel reste possible avec **Exporter pour le portail**, puis **Dossiers Expo** sur le web. Sélectionnez le site et le fichier JSON de 8 Mo au maximum. Une nouvelle tentative avec le même compte, le même site et les mêmes octets retrouve le reçu initial. Le fichier contient les preuves et éventuellement des positions GPS. Transmettez-le sur un canal adapté.

## Preuves privées et MinIO

L’archivage est désactivé par défaut. Préparez un bucket privé et un compte de service limité à la lecture et à l’écriture des objets nécessaires. Configurez le processus Spring avec les valeurs suivantes.

| Paramètre | Valeur |
| --- | --- |
| `INFRAGUARD_STORAGE_MINIO_ENABLED` | `true` |
| `INFRAGUARD_STORAGE_MINIO_ENDPOINT` | Origine HTTPS, HTTP seulement sur la boucle locale |
| `INFRAGUARD_STORAGE_MINIO_BUCKET` | Par défaut `infraguard-evidence` |
| `INFRAGUARD_STORAGE_MINIO_REGION` | Par défaut `us-east-1` |
| `INFRAGUARD_STORAGE_MINIO_ACCESS_KEY` et `INFRAGUARD_STORAGE_MINIO_SECRET_KEY` | Secrets injectés au processus serveur |

Spring conserve les octets dans PostgreSQL jusqu’à l’écriture et à la relecture de l’objet avec contrôle SHA-256. Un échec conserve les octets pour une nouvelle tentative. L’accès aux photos passe toujours par l’API autorisée. Sauvegardez PostgreSQL et le bucket ensemble. Maintenez le stockage accessible tant que des références MinIO existent.

Pour tester cette option, créez un serveur isolé sur la boucle locale avec des identifiants temporaires. Renseignez `INFRAGUARD_TEST_MINIO_URL` avec `http://127.0.0.1:<port>`, puis `INFRAGUARD_TEST_MINIO_ACCESS` et `INFRAGUARD_TEST_MINIO_SECRET`. Dans `app/backend`, lancez `.\scripts\Test-Backend.ps1 -MinioOnly`. Ce test crée son propre bucket et vérifie la conservation des octets en cas d’erreur, la lecture authentifiée et le refus d’accès anonyme. Réservez-lui une instance jetable.

## Carte, alertes et vérifications

Le portail utilise un fond Natural Earth intégré. Une fiche sans GPS reste dans la liste des équipements. Les positions métier ne sont envoyées à aucun fournisseur de cartes externe. Le proxy doit autoriser la mise à niveau WebSocket sur `/api/v1/supervision/alerts/live`. Les alertes utilisent aussi REST lorsque le canal est indisponible.

- Dans `app/backend`, lancez `.\scripts\Test-Backend.ps1` pour créer une base PostgreSQL jetable, appliquer les migrations et vérifier les API.
- Dans `app/frontend/web`, lancez `npm run build`.
- Dans `app/frontend/mobile`, lancez `npm run typecheck` et `npm test`. Le [guide mobile](../app/frontend/mobile/README.md) décrit les exports et le test de parcours.
- Pour arrêter l’environnement décrit ici, fermez Spring et Vite, lancez `.\scripts\Stop-LocalPostgres.ps1` dans `app/backend` puis `docker compose -f compose.identity.yml stop` depuis la racine.
