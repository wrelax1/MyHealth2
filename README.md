# MyHealth V2 · 2.0.0-alpha.1
Base 1.3.0 + correctif 1.3.0b. Journal et barème inchangés. Nouvelle fiche Cardio facultative, âge calculé. Pas de calcul de risque médical dans cette version.

## Démarrage Windows
Extraire le dossier entier dans Documents, à côté de la V1 et hors de tout dépôt Git existant. Avec Python 3 installé, double-cliquer sur Demarrer.cmd. Utiliser toujours http://127.0.0.1:8272/ avec le même navigateur et profil. Fermer la console pour arrêter le serveur. Les données sont stockées dans le navigateur, pas dans ce dossier. Pour un autre système : python3 serveur.py.

## Données
Base MyHealthV2 et cache mhv2- dédiés. Le premier lancement est vide. Ne pas effacer les données du site. Faire des sauvegardes JSON régulières, hors du projet. Le CSV ne contient pas le profil. Depuis Paramètres, importer si souhaité une copie de la sauvegarde JSON V1. Cela remplace le journal et les réglages de V2 mais conserve le profil Cardio. Une restauration V2 remplace aussi le profil. Le fichier V2 ne doit pas être importé dans V1. Pas de synchronisation entre appareils. Les sauvegardes sont en clair.

## GitHub
Pour créer un nouveau dépôt privé, installer Git et GitHub CLI, puis lancer Creer-GitHub.cmd depuis le dossier extrait, avant toute initialisation Git. Confirmer le compte affiché. Le script crée main et envoie une liste explicite de fichiers. Pas de publication Pages. En cas d’échec après initialisation, vérifier git status et git remote -v avant toute reprise. Ne jamais ajouter de fichiers personnels. Pour ajouter de nouvelles sources, compléter la liste autorisée dans .gitignore.
Autre option : GitHub Desktop, créer un nouveau dépôt vide MyHealth-v2 dans un autre emplacement, y copier le contenu du dossier extrait, vérifier les fichiers, faire un commit et choisir Publish repository en conservant la visibilité privée.

## Développement
node test.cjs vérifie la validation des données, la restauration et la séparation du cache. Pour chaque nouvelle version, changer le nom du cache dans sw.js et actualiser la liste des fichiers dans sw.js et serveur.py. Le cache privilégie les fichiers installés. Fermer tous les onglets après mise à jour puis rouvrir.
