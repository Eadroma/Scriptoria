# Architecture de Scriptoria

Le prototype [Scriptoria](../README.md) utilise un seul espace de travail local. Le parcours de référence suit une scène des **Marées de verre**, la fiche consultée pendant l’écriture et les informations que l’auteur souhaite garder en réserve.

## De la fenêtre au disque

1. Vite sert l’interface React en développement et produit les fichiers de distribution. Le [compilateur TypeScript](../tsconfig.json) fonctionne en mode strict. L’interface est responsable de la structure métier du document JSON et de son évolution.
2. [Tauri 2](../src-tauri/tauri.conf.json) héberge l’interface dans une vue web native. Les [commandes Rust](../src-tauri/src/main.rs) exposent `load_workspace` et `save_workspace`. Les opérations disque s’exécutent sur un fil de travail. Un verrou sérialise les accès à la session dans le processus.
3. Le [module de stockage](../src-tauri/src/workspace.rs) utilise SQLite via `rusqlite` avec SQLite embarqué. Il ouvre `workspace.sqlite3` dans le répertoire local de données fourni par Tauri pour `dev.eadroma.scriptoria`.

Le [modèle](../src/model.ts) décrit les scènes, la scène active, les notes et le réglage anti-spoiler. Au chargement, il vérifie la version du document et les références aux scènes. Le filtre limite les références à la scène courante et aux précédentes.

La [couche de persistance](../src/persistence.ts) utilise les commandes Tauri sur ordinateur. Dans un navigateur, elle utilise le stockage local du site (`localStorage`), indépendant de SQLite. Pendant une écriture, elle ne garde en attente que le dernier état reçu. Une révision ne correspond donc pas forcément à chaque frappe.

## Cycle d’une révision

Le chargement lit la dernière ligne de la table `revisions`. Une table vide renvoie une absence de document. La session mémorise l’identifiant chargé, ou zéro pour un espace neuf. Une sauvegarde exige un chargement réussi.

Le stockage accepte un objet JSON valide de **16 Mio maximum**. Ce contrôle ne vérifie pas la cohérence des scènes et des fiches. Chaque sauvegarde ouvre une transaction immédiate et compare la révision courante à celle de la session.

- Si une autre instance a écrit entre-temps, la sauvegarde échoue. Il faut préserver les modifications à part avant de rouvrir le projet.
- Si le texte JSON est identique à celui déjà enregistré, aucune ligne ne s’ajoute.
- Sinon, SQLite conserve le document complet avec un identifiant et un horodatage. L’insertion et la suppression des révisions au-delà des dix dernières font partie de la même transaction.

Ces révisions partagent le même fichier. Les commandes exposées ne proposent pas de restauration par date. Le texte peut subsister dans une ancienne révision même après modification. Le coffre et le filtre anti-spoiler ne garantissent ni chiffrement ni contrôle d’accès.

## Scénarios de validation

Ces résultats sont attendus et restent à confirmer sur chaque plateforme. Utiliser uniquement des données de démonstration et la fenêtre Tauri.

| Essai | Manipulation | Résultat attendu |
| --- | --- | --- |
| Édition et fiche | Ajouter « La jetée est vide. » dans une scène, consulter une fiche puis revenir au texte. | La phrase reste dans la bonne scène et la fiche correspond à l’élément choisi. |
| Anti-spoiler | Depuis « La carte oubliée », comparer les références avec et sans filtre. | « Un feu au large » est exclu des scènes de référence avec le filtre actif et inclus sans filtre. |
| Coffre | Ajouter une note de test dans le coffre puis revenir à la scène. | La note reste associée à la scène sans modifier le texte du récit. |
| Persistance | Après une sauvegarde réussie, quitter puis relancer Scriptoria et retrouver la scène modifiée. | La phrase, les accents et les sauts de ligne sont conservés. |
| Conflit | Charger la même base dans deux instances, enregistrer dans la première puis tenter une modification différente dans la seconde. | La seconde écriture est refusée et la première reste lisible après rechargement. |

Les tests Rust utilisent des répertoires temporaires. Ils couvrent la réouverture, les documents invalides ou trop volumineux, les écritures concurrentes et l’annulation de la transaction si la suppression des anciennes révisions échoue.

## Évolutions envisagées

Le futur export intégral `.scriptoria` devra être testé par réimport dans un espace vide. Comparer le texte, l’ordre des scènes, les fiches, leurs liens, les règles de révélation et le contenu du coffre après réouverture. Le format reste à définir. Les graphes, les cartes, le mode multi-projets et le Cloud optionnel sortent du périmètre de cette ébauche.
