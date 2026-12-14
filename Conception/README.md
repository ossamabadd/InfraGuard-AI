# InfraGuard · Inspections et maintenance

Les trois diagrammes d’origine décrivent le métier. Le produit conserve le nom **InfraGuard**. Le périmètre actuel couvre les inspections, les anomalies relevées par une personne et les réparations. L’analyse d’images et l’assistant de consultation des procédures sont reportés.

## [Cas d’utilisation](diagramme%20de%20cas%20d%27utilisation.jpeg)

Chaque utilisateur s’authentifie auprès de Keycloak pour accéder aux données de son organisation. Le rôle du compte et ses habilitations sur le site déterminent les opérations possibles.

| Acteur | Opérations |
| --- | --- |
| Technicien | Consulter ses tournées, inspecter les équipements, relever des défauts, joindre les preuves et exécuter les réparations qui lui sont confiées. |
| Responsable technique | Réaliser les mêmes opérations pour ses propres affectations. Gérer les sites, les équipements et les versions de checklist, planifier les tournées, examiner les inspections, valider les anomalies et superviser les réparations. |
| Administrateur | Gérer les comptes et les rôles dans Keycloak et attribuer ou retirer les droits sur les sites administrés. Les dossiers métier sont réservés aux rôles terrain. |

Le carnet local sans mot de passe permet la collecte sur le téléphone. Le profil local ne confère aucun accès aux données du serveur. Un compte professionnel et un site autorisé sont nécessaires pour transmettre ses dossiers.

## [Classes et responsabilités](diagramme%20de%20classes.jpeg)

Keycloak conserve l’identité commune aux trois acteurs. L’application utilise l’identifiant du compte pour tracer les décisions. Un nom d’affichage facultatif facilite les affectations sur un site.

Un **site** regroupe des zones et des équipements. Une **tournée** fixe un site, une échéance, un technicien, une version de checklist et une suite ordonnée d’équipements. Chaque étape correspond à une mission. Cette organisation permet de suivre, corriger et approuver une inspection indépendamment des autres étapes. Les missions historiques restent accessibles comme tournées d’une étape.

Une **inspection** associe à chaque contrôle une réponse, des observations, d’éventuelles coordonnées GPS et des références de photographies annotées. Sa révision permet de repérer les modifications concurrentes. À l’approbation, le serveur conserve un instantané et crée une anomalie à examiner pour chaque réponse « Défaut ».

Le responsable peut ajouter un signalement manuel, valider une **anomalie** en précisant sa gravité ou motiver son refus. Après validation, il peut affecter une ou plusieurs **réparations** avec une date, une priorité et des consignes. Le technicien fournit un compte rendu et une photo. La clôture appartient au responsable technique après vérification.

## [Séquence d’une inspection](diagramme%20de%20s%C3%A9quence.jpeg)

1. **Préparer la tournée.** Une fois connecté, le technicien retrouve les équipements dans l’ordre choisi par le responsable. Le téléphone télécharge les checklists des étapes actives. L’indication « Disponible hors ligne » confirme que les copies sont prêtes.
2. **Inspecter.** Le téléphone enregistre les observations, positions et photographies dans WatermelonDB sur SQLite. La fin d’une inspection place les opérations dans une file durable. Le technicien peut continuer sa tournée sans réseau.
3. **Retrouver le réseau.** Sur Wi-Fi ou données mobiles, le téléphone récupère les changements du serveur et vérifie les droits avant de transmettre les opérations en attente. Une révocation masque les missions concernées tout en conservant les saisies locales.
4. **Transmettre et confirmer.** L’API Spring Boot vérifie le compte, le site, l’affectation et la révision. Les réponses sont enregistrées et les photos transférées par parties avant la soumission finale. Une interruption reprend au dernier reçu. En cas de conflit, le technicien compare les versions avant toute reprise.
5. **Superviser.** Une inspection reçue passe en validation. Le responsable peut demander une correction ou approuver l’inspection et examiner ses anomalies. La preuve est consultable depuis le portail et le rapport PDF repose sur la version approuvée.

Le service Spring Boot actuel assure le contrôle des données et le transfert des preuves. Le stockage privé MinIO est configurable. Le circuit de prédiction figurant dans le diagramme reste hors périmètre. Les [contrats d’API](../Documentation/IMPLEMENTATION.md) et le [guide de configuration](../Documentation/LOCAL_SETUP.md) précisent le fonctionnement livré.
