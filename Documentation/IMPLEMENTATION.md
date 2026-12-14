# InfraGuard — État de réalisation

Voir le [périmètre métier illustré](../Conception/README.md), le [guide de mise en route](LOCAL_SETUP.md) et le [cahier des charges](Cahier%20des%20charges.pdf).

## Parcours disponibles

| Fonction | Comportement |
| --- | --- |
| Terrain | Le technicien retrouve ses tournées dans l’ordre de passage, prépare les inspections hors ligne, joint ses preuves et exécute ses réparations. Le responsable dispose des mêmes fonctions sur ses propres affectations. |
| Supervision | Le responsable planifie les tournées, examine chaque étape, demande des corrections, approuve le dossier et télécharge le rapport PDF. Le tableau de bord regroupe les statuts, tournées et alertes. Le portail actualise les listes visibles en conservant la recherche. |
| Maintenance | Un défaut déclaré crée une anomalie à examiner après approbation. Le responsable peut ajouter un signalement manuel, décider de sa gravité et planifier une réparation après validation. La clôture suit la vérification du compte rendu et de la preuve. |
| Gestion | Les responsables gèrent les sites, zones, équipements et versions de checklist. Les administrateurs gèrent les comptes dans Keycloak et les accès aux sites dans le portail. |
| Carnet local | Les inspections créées sur le téléphone peuvent être envoyées automatiquement après liaison à un site ou exportées au format JSON. Elles apparaissent dans **Dossiers Expo**. |

Le socle utilise React Native, Expo, TypeScript et WatermelonDB sur SQLite, React avec Tailwind CSS pour le portail, Spring Boot, Keycloak, PostgreSQL et Flyway. Les photos sont privées, avec archivage MinIO configurable. Les alertes passent par WebSocket avec reprise REST. La carte intégrée fonctionne sans fournisseur de tuiles externe.

Les traitements métier restent dans le backend Spring Boot existant. La séparation en services, RabbitMQ et le déploiement de PostGIS appartiennent à l’architecture cible. L’analyse d’images et l’assistant de procédures sont reportés.

## Conservation et reprise

- Le carnet natif utilise le pilote SQLite de WatermelonDB. Dans Expo Go, WatermelonDB utilise le pilote JavaScript avec persistance dans Expo SQLite. Les tournées affectées et les tâches planifiées exigent le build natif configuré.
- Le téléphone relit les droits et l’index avant de transmettre les inspections et consulte les réparations attribuées. Les saisies, preuves et accusés sont conservés lorsqu’une affectation devient inaccessible. Seules les copies serveur intactes peuvent être retirées. L’autorisation de consulter les dossiers hors ligne dure 72 heures après la dernière vérification interactive réussie.
- Une inspection terminée fige les opérations. Les tentatives réutilisent les mêmes identifiants et ne retirent une opération de la file qu’après réception. Une interruption pendant une photo reprend aux parties manquantes. Un conflit de révision exige une comparaison des réponses avant de préparer la suite.
- Un retour en correction récupère le motif, les réponses et le décompte des preuves déjà reçues. Le mobile conserve les références des photos locales acceptées et n’envoie que les modifications et les nouvelles preuves.
- Le carnet local fige les octets du dossier et sa destination. Une perte de l’accusé ne crée pas de second import pour le même compte, le même site et le même fichier. Un refus de contenu peut être examiné sans bloquer les autres dossiers.
- Le retour du Wi-Fi ou des données mobiles, la réouverture et la fin de saisie relancent les envois. Les tentatives réseau sont espacées de 5 secondes à 2 minutes au premier plan. Les tâches planifiées par le système emploient les mêmes files et les autorisations enregistrées. Le verrouillage local et le renouvellement d’une session de transfert sont indépendants.

## Contrats principaux

Les routes sont relatives à `/api/v1`. L’API vérifie le jeton OIDC et les accès sur le site. Un objet inaccessible peut renvoyer 404. La connexion WebSocket emploie un ticket à usage unique obtenu après authentification.

| Route | Rôle dans le parcours |
| --- | --- |
| `GET /session` | Identifiant du compte, nom et rôles effectifs. Le rôle administrateur est exclusif. |
| `GET, POST /catalog/sites`, `GET /catalog/sites/{id}` | Sites supervisés et données techniques. Création des zones et équipements avec `POST` sur les suffixes `/zones` et `/equipment`. |
| `GET, POST /catalog/checklists` | Catalogue partagé. Les versions sont publiées sur `/{id}/versions` et lues sur `/{id}/versions/{version}`. Chaque tournée conserve la version planifiée. |
| `GET /admin/catalog/sites`, `GET /admin/catalog/sites/{id}` | Sites administrés et habilitations. Attribution par `PUT` ou retrait par `DELETE` sur le suffixe `/access/{principal}/{role}`. Nom d’affichage facultatif dans le corps du `PUT`. |
| `GET /planning`, `POST /missions/rounds` | Catalogue de planification, puis création atomique d’une tournée. Le corps contient `operationId`, `description`, `siteId`, `equipmentIds` ordonnés, `inspectorId`, `checklistId`, `checklistVersion` et `dueAt`. |
| `GET, POST /missions`, `GET /missions/{id}` | Liste autorisée, création unitaire et consultation de la checklist et de l’historique préparatoire. |
| `POST /field-sync` | Changements depuis le curseur et contrôle des identifiants connus. Un changement de périmètre déclenche une relecture complète. |
| `POST /missions/{id}/transitions` | Démarrage ou annulation. Les commandes identifiées réutilisent leur `operationId` lors d’un rejeu. |
| `GET /missions/{id}/inspection` | Réponses, métadonnées des photographies, motif de correction et révision. |
| `PUT /missions/{id}/inspection/observations/{code}` | Réponse, commentaire et GPS. Les photos peuvent aussi être jointes via le suffixe `/photos/{photoId}`. |
| `PUT /missions/{id}/inspection/photo-transfers/{photoId}` | Ouverture ou reprise. `PUT` sur `/parts/{numéro}` enregistre chaque partie et `POST` sur `/complete` vérifie le SHA-256. |
| `POST /missions/{id}/inspection/transitions` | Soumission, approbation ou demande de correction motivée. |
| `GET /missions/{id}/inspection/photos/{photoId}`, `GET /missions/{id}/inspection/approved`, `GET /missions/{id}/report` | Preuve privée, instantané approuvé et PDF. |
| `GET, POST /missions/{id}/anomalies` | Liste et signalement manuel. Une décision sur `/{anomalyId}/review` doit précéder la planification sur `/{anomalyId}/work`. Les deux commandes emploient `POST`. |
| `GET /work`, `GET /work?mine=true` | Réparations visibles, ou uniquement celles affectées au compte. |
| `POST /work/{id}/transitions`, `GET, PUT /work/{id}/proof/{photoId}` | Démarrage, soumission, clôture et preuves privées. Le compte rendu et la preuve sont obligatoires avant vérification. |
| `GET /expo-dossiers/sites`, `POST /expo-dossiers?site={id}` | Destination du carnet et import multipart du champ `dossier` de 8 Mo au maximum. Les lectures utilisent `GET /expo-dossiers`, `/{id}` et `/{id}/photos/{photoId}`. |
| `GET /supervision/alerts`, `POST /supervision/alerts/ticket`, `/supervision/alerts/live` | Alertes de site, ticket et flux WebSocket. |

## Migration et recette

- **V009** rattache les missions historiques à des tournées d’une étape. Les identifiants, révisions et preuves sont conservés.
- **V010** ajoute la décision sur chaque anomalie et la date planifiée des réparations. Les anomalies déjà suivies d’une intervention reprennent l’auteur et la date de la première affectation.
- **V011** permet d’associer un nom d’affichage à l’habilitation d’un utilisateur sur un site.

La [recette de synchronisation Android](RECETTE_HORS_LIGNE.md) décrit le redémarrage hors ligne, le contrôle des photos et le passage d’un réseau à l’autre. Le [guide de configuration](LOCAL_SETUP.md) permet de préparer les comptes et de reproduire les essais.
