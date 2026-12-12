# Maintenance des tests ClimbCrew

## Exécuter la campagne à la demande

Dans le dépôt ClimbCrewPPD, ouvrir Actions > Non-régression fonctionnelle à la demande > Run workflow, sélectionner main après fusion. Ne pas utiliser le dépôt de production. Les deux jobs utilisent des runners GitHub ubuntu-latest et le second crée une base PostgreSQL jetable. Aucun secret ni export du club n'est nécessaire. Les rapports HTML sont disponibles dans les artefacts pendant 14 jours.

## Contrôles et diagnostic

- Tests Node : npm ci puis npm test dans backend et frontend.
- Couverture : node --experimental-test-coverage --test dans chacun des deux dossiers. Lire les taux lignes, branches et fonctions dans les logs. Cibles indicatives : 85 % lignes et 80 % branches de logique métier ; ne pas assimiler la couverture de code à la couverture des parcours.
- Playwright responsive : dans frontend, npm ci, npm run build, npx playwright install --with-deps chromium puis npx playwright test --config=playwright.config.mjs.
- Playwright authentifié : utiliser le workflow dédié, qui initialise PostgreSQL, lance le serveur, construit le frontend avec une API locale et matérialise les fichiers browser-fixtures. Aucun accès à une instance publique.
- Les validations automatiques existantes restent bloquantes, y compris les tests de sécurité et le build Docker.

En cas d'échec, ouvrir le job et son premier test en erreur, télécharger le rapport si disponible, reproduire sur une branche PPD, ajouter un test ciblé et relancer. Ne jamais ignorer une assertion pour obtenir un résultat vert. Lire AGENTS.md avant toute correction. Ne fusionner qu'après validation.

## Matrice des parcours

| Domaine | Contrôles |
|---|---|
| Comptes | Demande, refus avant approbation, association, activation, connexion et déconnexion |
| Autorisations | Absence de menu administrateur pour un membre, export interdit au membre et à l'anonyme |
| Planning | Séance fermée, inscription et droits encadrant via intégration API |
| Réalisations | Intégrité, historique, avertissements, seuil et assureur via tests Node |
| Profil et challenge | Confidentialité, modification partielle et équipes via intégration API |
| Interface | Responsive Android et authentification Chromium |

À renforcer : saisie et édition de réalisations de bout en bout, planning via interface, CPR et classement, gestion des vidéos et import/export complet, navigation desktop. La suite actuelle ne garantit pas une couverture exhaustive.
