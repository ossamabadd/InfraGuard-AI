# InfraGuard — Recette de la synchronisation

Essai local du 14 décembre 2026 sur un émulateur Android, avec des comptes et des dossiers fictifs. Les appels HTTPS ont transité par des ports privés redirigés vers Keycloak et l’API Spring Boot. Le portail React et la base PostgreSQL ont servi à vérifier les résultats.

## Bilan

Les quatre inspections sont arrivées **en validation** à la révision 6. La vérification finale en base confirme pour chacune trois réponses, une seule soumission, une photo annotée et aucune partie temporaire restante.

| Équipement | Situation testée | Réseau de reprise | Résultat |
| --- | --- | --- | --- |
| VBR-03 · Joint de chaussée | Redémarrage après résolution d’un conflit | Données mobiles | Réponse choisie et photo conservées |
| VBR-04 · Coffret de commande | Redémarrage hors ligne de la version Release | Wi-Fi | Réception confirmée sur l’accueil et le portail |
| VBR-01 · Appui nord B01 | Processus arrêté en arrière-plan, sans réouverture | Données mobiles | Tâche exécutée par Android |
| VBR-02 · Pile centrale P04 | Panne au milieu de la photo puis redémarrage | Wi-Fi puis données mobiles | Seule la partie manquante a été envoyée à la reprise |

Le même cliché de test a été choisi dans la galerie Android pour ces quatre essais. Les empreintes portent sur le JPEG préparé par l’application avant mise en file. Elles ont été recalculées sur les quatre copies du serveur.

## Redémarrage avec une photo en attente

L’étape **Joint de chaussée** contenait trois contrôles. Deux clients avaient modifié le premier contrôle. Le serveur a refusé l’envoi concurrent avec le code 409. La comparaison a permis de conserver la réponse serveur et la photo annotée sur le téléphone.

| Étape | Résultat observé |
| --- | --- |
| Préparer la reprise, Wi-Fi et données mobiles coupés | WatermelonDB contient la photo, deux réponses à transmettre et la commande de soumission. Le serveur possède une réponse, aucune photo et aucune soumission. |
| Arrêter le processus et redémarrer hors ligne | Android a démarré un nouveau processus sans Metro. La file sérialisée, les identifiants, les coordonnées du repère et les octets de la photo sont identiques. |
| Rétablir les données mobiles seules | L’application vérifie la session et l’affectation, transmet la photo en deux parties, complète les deux contrôles et soumet l’inspection sans intervention. |
| Vérifier la réception | Le téléphone a enregistré le reçu de révision 6 et vidé la file. Le portail affiche **En validation**, trois contrôles, une photo et son repère. |
| Couper à nouveau puis rétablir le Wi-Fi seul | La file reste vide et le serveur ne compte qu’une soumission. |

La photo de cet essai pèse **271 973 octets**. Les fichiers lus dans SQLite, PostgreSQL et le navigateur ont la même empreinte SHA-256, `93ecb1122ae14718d943e97158de79e4fc8f6bf403669a5decc22a391b25c9dc`.

## Redémarrage de la version Android Release et retour du Wi-Fi

Sur la version optimisée, la première compilation échouait au démarrage. R8 supprimait le constructeur utilisé par WorkManager pour ouvrir sa base. La configuration Expo conserve maintenant le constructeur de `androidx.work.impl.WorkDatabase_Impl`. La version recompilée a démarré sans Metro, Wi-Fi et données mobiles désactivés.

L’essai connecté utilise une compilation Release qui reconnaît le certificat HTTPS privé de la recette. Ce certificat reste hors du projet.

1. Le technicien a terminé l’étape **Coffret de commande** hors ligne avec trois réponses, le commentaire « Essai hors ligne. » et une photo annotée. Le portail affichait encore **Affectée**.
2. Après fermeture et démarrage à froid, l’accueil affichait **Envois terrain en attente**. La session professionnelle est restée verrouillée.
3. Le rétablissement du Wi-Fi seul a déclenché le transfert des réponses et des deux parties de la photo. L’accueil a confirmé la réception. Le portail déjà ouvert a affiché **En validation** sans actualisation manuelle.
4. PostgreSQL a confirmé la révision 6, trois réponses, une soumission, une photo et un repère. Les 271 973 octets relus dans le navigateur ont la même empreinte que la photo enregistrée sur le serveur.

## Envoi sur données mobiles sans rouvrir l’application

Sur la même version Release, le technicien a activé **Envois après fermeture** avant de se connecter. Il a terminé la **Contre-visite des appuis** avec les deux réseaux coupés. Après retour à l’accueil d’Android et arrêt du processus en arrière-plan (`am kill`), PostgreSQL indiquait encore une mission affectée de révision 0, sans réponse, soumission ou photo.

Une fois le délai de planification Android écoulé, la seule condition restante était la connectivité. Le processus était toujours absent. Le rétablissement des données mobiles seules a permis à Android de créer un nouveau processus et d’exécuter la tâche Expo. L’écran d’accueil d’Android est resté au premier plan. Aucun lancement manuel de la tâche ou de l’interface n’a été effectué.

Le portail est passé d’**Affectée** à **En validation**. Il affiche trois réponses, le commentaire « Envoi automatique. » et la photo avec son repère. PostgreSQL confirme une seule soumission à la révision 6. L’empreinte recalculée à partir des octets en base et celle du fichier affiché dans Chrome correspondent. Le délai de cet essai dépend du créneau déjà ouvert et ne constitue pas un délai garanti.

## Interruption pendant l’envoi de la photo

Pour l’étape **Pile centrale P04**, un relais local de test a simulé une indisponibilité du service sur la seconde partie de la photo. Voici les points de contrôle relevés sur la version Release.

| Moment | État observé |
| --- | --- |
| Première tentative en Wi-Fi | Le serveur accepte la partie 0 de 196 608 octets. La partie 1 reçoit une réponse HTTP 503. La mission reste en cours à la révision 2 avec une réponse et aucune soumission. |
| Fermeture et redémarrage sans réseau | Le script de test constate un nouveau processus et l’indication d’envoi en attente. |
| Retour des données mobiles seules | Le client conserve l’identifiant de transfert. Il envoie uniquement la partie 1, puis termine la photo, transmet les deux réponses restantes et soumet l’inspection. |
| Réception sur le portail | Trois réponses, une soumission et une photo de 271 973 octets avec un repère. L’empreinte SHA-256 correspond à celle en base et les parties temporaires ont été supprimées. |

Le [test du transfert interrompu](../app/frontend/mobile/tests/remote-outbox.test.mjs) rejoue également l’interruption sans émulateur. Il simule le stockage persistant et vérifie qu’une nouvelle reconnexion après réception ne produit aucune requête supplémentaire.

## Autres vérifications

- Le carnet lié a transmis un dossier complet avec une photo et quatre contrôles après l’arrêt du processus, sans ouverture de l’application ni déclenchement manuel de la tâche Android. Le portail a conservé son filtre de recherche et affiché le dossier une seule fois.
- Une demande de correction a été récupérée sur le téléphone. La réponse modifiée hors ligne est repartie au retour du Wi-Fi. La mission comporte la soumission initiale et la correction.
- Le responsable a validé des anomalies et clôturé deux réparations avec une preuve pour chacune. L’une a été réalisée hors ligne depuis l’application.
- Les parcours du technicien, du responsable et de l’administrateur ont été vérifiés dans le navigateur. La planification conserve l’ordre des équipements choisi à l’écran. Les actions restent visibles pendant le défilement.

## Reproduire la vérification

1. Suivre le [guide de configuration](LOCAL_SETUP.md) et installer une version autonome. Une compilation de développement qui attend le code de Metro peut échouer au redémarrage hors connexion.
2. Sur un appareil personnel, activer **Envois après fermeture** avant de se connecter. Télécharger une tournée et attendre **Disponible hors ligne**.
3. Couper les deux réseaux. Compléter une étape avec un commentaire et une photo annotée. Terminer l’inspection et vérifier qu’un envoi reste en attente.
4. Fermer l’application sans effacer son stockage. La rouvrir hors connexion, puis rétablir un seul réseau. Ne pas utiliser **Actualiser**.
5. Vérifier dans **Missions** que la soumission passe en validation et que le texte, la photo et le repère sont présents. Alterner les réseaux pour confirmer l’absence de doublon. Refaire l’essai avec un autre équipement et l’autre réseau.

### Rejouer le redémarrage sur un émulateur Android

Sur un émulateur dédié à la recette, effectuer les étapes 1 à 3 avec un compte et une mission de test. Laisser l’écran des tournées ouvert avec **1 envoi en attente**. Dans PowerShell 7, depuis le dossier `app/frontend/mobile`, utiliser le numéro de série affiché par `adb devices`.

```powershell
.\scripts\Test-AndroidOfflineRestart.ps1 -Serial emulator-5554 -Network Cellular
```

Le [script](../app/frontend/mobile/scripts/Test-AndroidOfflineRestart.ps1) refuse les téléphones physiques et exige les deux réseaux coupés. Il arrête l’application, vérifie le démarrage d’un nouveau processus hors connexion, active le réseau choisi et attend la confirmation du portail. Il coupe ensuite le réseau de test. Utiliser `-Network Wifi` pour l’autre essai. Vérifier séparément la soumission et la photo dans le portail comme à l’étape 5.

## Limites

Les radios ont été simulées. Un essai sur un appareil physique avec les URL HTTPS de l’organisation reste nécessaire pour vérifier l’accès depuis un opérateur mobile. Le bundle iOS a été généré, sans exécution sur iPhone. Les tâches planifiées dépendent de l’ordonnanceur du système. Un arrêt forcé peut nécessiter une réouverture. Les tests avec réouverture et ceux sans interface couvrent deux situations distinctes.
