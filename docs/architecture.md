# Architecture de Scriptoria

L’alpha publiée de [Scriptoria](../README.md) (`v0.1.0-alpha.1`) utilise un seul espace de travail local. Le parcours de référence suit une scène des **Marées de verre**, la fiche consultée pendant l’écriture et les informations que l’auteur souhaite garder en réserve.

## Projets et archives sur la branche en préparation

Sur la branche `feat/project-archives`, [Scriptoria](../src/main.tsx) charge le projet d’origine à chaque démarrage. Le bouton du titre en haut de la fenêtre ouvre « Mes projets » pour choisir une copie. Les lectures, les écritures et l’export doivent porter sur ce projet. Le [sélecteur de projets](../src/ProjectLibrary.tsx) bloque le changement de projet, l’import et l’export pendant une sauvegarde, après un échec d’enregistrement ou en présence d’un brouillon dans le coffre. Les lectures et écritures SQLite utilisent l’identifiant du projet.

L’[archive `.scriptoria`](format.md) est un instantané ZIP non chiffré du projet sélectionné. Elle transporte le contenu actuel et son historique local limité à dix états au total, état courant inclus. Une note du coffre ou un passage supprimé peut donc rester lisible dans le fichier. Le filtre anti-spoiler agit sur l’affichage et ne retire rien de l’archive.

Choisissez un dossier privé non synchronisé et un nom de fichier inédit. L’export refuse d’écraser un fichier existant.

Le [module Rust d’archivage](../src-tauri/src/archive.rs) écrit le dernier état dans `project.json` et les états conservés dans `revisions/`. Le dernier état apparaît donc deux fois sans compter comme une révision supplémentaire. Le ZIP contient aussi un manifeste, le manuscrit en Markdown et les ressources fixes de l’univers de démonstration. La carte fournie est une illustration statique.

Après validation de l’archive, l’import crée un projet local indépendant et insère ses révisions dans la même transaction SQLite. Le projet actif reste ouvert. Pour passer à la copie, cliquez sur « Ouvrir la copie » après l’import ou sélectionnez-la plus tard dans « Mes projets ». Conserver l’original et une sauvegarde distincte tant que la copie n’a pas été vérifiée. La démo du navigateur n’offre pas d’export.

## De la fenêtre au disque dans l’alpha publiée

1. Vite sert l’interface React en développement et produit les fichiers de distribution. Le [compilateur TypeScript](../tsconfig.json) fonctionne en mode strict. L’interface est responsable de la structure métier du document JSON et de son évolution.
2. [Tauri 2](../src-tauri/tauri.conf.json) héberge l’interface dans une vue web native. Les [commandes Rust](../src-tauri/src/main.rs) exposent `load_workspace` et `save_workspace`. Les opérations disque s’exécutent sur un fil de travail. Un verrou sérialise les accès à la session dans le processus.
3. Le [module de stockage](../src-tauri/src/workspace.rs) utilise SQLite via `rusqlite` avec SQLite embarqué. Il ouvre `workspace.sqlite3` dans le répertoire local de données fourni par Tauri pour `dev.eadroma.scriptoria`.

Le [modèle](../src/model.ts) décrit les scènes, la scène active, les notes et le réglage anti-spoiler. Au chargement, il vérifie la version du document et les références aux scènes. Le filtre limite les références à la scène courante et aux précédentes.

La [couche de persistance](../src/persistence.ts) utilise les commandes Tauri sur ordinateur. Dans un navigateur, elle utilise le stockage local du site (`localStorage`), indépendant de SQLite. Pendant une écriture, elle ne garde en attente que le dernier état reçu. Une révision ne correspond donc pas forcément à chaque frappe.

## Cycle d’une révision dans l’alpha publiée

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

## Validation de la branche en préparation

Utiliser des données fictives. Pour chaque modification, attendre la confirmation de l’enregistrement avant de poursuivre, sauf lors du test de changement rapide.

| Essai | Manipulation | Résultat attendu |
| --- | --- | --- |
| Export sans écrasement | Exporter dans un dossier privé non synchronisé, modifier une scène puis tenter un nouvel export au même emplacement sous le même nom. | Le fichier initial reste intact. Un nouveau nom permet d’exporter le texte modifié. |
| Aller-retour | Dans le projet d’origine A, ajouter « Écume » sur une nouvelle ligne et une note « Marée basse ». Exporter, puis importer le fichier. | A reste ouvert. Cliquer sur « Ouvrir la copie » pour vérifier que la copie reprend le texte, les sauts de ligne, l’ordre des scènes, la note associée à sa scène et le réglage anti-spoiler. |
| Indépendance | Remplacer « Écume » par « Brume » dans la copie. Relancer puis cliquer sur le titre en haut pour retrouver la copie dans « Mes projets ». | A s’ouvre au démarrage avec « Écume ». La copie affiche « Brume » une fois sélectionnée. |
| Changement rapide | Ajouter « Balise » dans A et demander immédiatement l’ouverture de la copie. | Pendant l’enregistrement, la sélection de la copie est désactivée. Après confirmation de sauvegarde, « Balise » reste dans A. |
| Historique | Enregistrer douze modifications distinctes numérotées, exporter le projet puis inspecter le ZIP selon la [description du format](format.md). | L’archive contient les dix derniers états, dont le douzième comme état courant. Les deux premiers ont disparu. |
| Fichier invalide | Tronquer un duplicata de l’archive et tenter de l’importer. | L’application signale l’échec. Les projets existants restent lisibles et aucune copie partielle ne figure dans le sélecteur. |
| Navigateur | Lancer `npm run dev` séparément, ouvrir la démo et modifier une scène. | Aucun export d’archive n’est proposé. Les projets de bureau restent inchangés. |
