# Scriptoria

[![État du workflow Desktop sur main](https://github.com/Eadroma/Scriptoria/actions/workflows/desktop.yml/badge.svg?branch=main)](https://github.com/Eadroma/Scriptoria/actions/workflows/desktop.yml?query=branch%3Amain) · [Versions et téléchargements](https://github.com/Eadroma/Scriptoria/releases)

Scriptoria est un prototype d’atelier d’écriture sur ordinateur. Son univers fictif, **Les Marées de verre**, sert à tester une question de continuité narrative. Au moment où l’on écrit une scène, que peut-on déjà révéler sur un personnage ?

L’[alpha publiée v0.1.0-alpha.1](https://github.com/Eadroma/Scriptoria/releases/tag/v0.1.0-alpha.1) propose l’édition de scènes, la consultation d’une fiche, le filtrage anti-spoiler, le coffre et la sauvegarde locale d’un seul espace de travail.

![Atelier Scriptoria ouvert sur une scène du roman Les Marées de verre](site/apercu.png)

## Écrire un nouveau roman sur ordinateur

La création de romans et les échanges d’archives sont disponibles dans Scriptoria Desktop exécuté depuis les sources. L’alpha téléchargeable `v0.1.0-alpha.1` et la démo du navigateur ne proposent pas ces fonctions.

Cliquez sur le titre pour ouvrir « Mes projets », puis choisissez « Nouveau roman ». Saisissez un titre unique et cliquez sur « Créer le roman ». Les espaces en début et fin de titre sont retirés. Le titre doit compter de 1 à 160 caractères. Les caractères de contrôle et les titres déjà utilisés sont refusés.

Vous commencez dans « Chapitre 1 » avec une première scène vide, « Scène 1 », sans texte ni ressources de démonstration. Vous pouvez ajouter et renommer des chapitres et des scènes. Chaque nouveau chapitre commence avec une scène vide.

À chaque démarrage, Scriptoria ouvre le projet d’origine, **Les Marées de verre**, même si vous travailliez sur un autre roman à la fermeture. Pour le retrouver, cliquez sur le titre puis sélectionnez votre roman dans « Mes projets ».

## Exporter et importer une archive depuis la version source

Les romans vierges utilisent le format v2. La démonstration et ses copies conservent le format v1.

1. Cliquez sur le bouton qui affiche le titre du projet en haut de la fenêtre pour ouvrir « Mes projets ». Si une idée est encore en brouillon dans le coffre, rangez-la et attendez la fin de l’enregistrement.
2. Cliquez sur « Exporter le projet ». Choisissez un dossier privé non synchronisé et donnez un nouveau nom au fichier `.scriptoria`. Scriptoria refuse d’écraser un fichier existant. Cette archive ZIP contient jusqu’à dix états du projet ouvert, état actuel compris.
3. Cliquez sur « Importer une copie » et sélectionnez l’archive. **Votre original reste ouvert.** L’import ajoute une copie indépendante à la liste sans changer le projet actif.
4. Cliquez sur « Ouvrir la copie » pour y travailler immédiatement. Pour la retrouver plus tard, cliquez sur le titre en haut de la fenêtre et sélectionnez la copie dans « Mes projets ». Vos modifications dans la copie laissent l’original et l’archive intacts.

**L’archive est en clair.** Les notes du coffre et les passages retirés du texte mais conservés dans les états précédents peuvent être lus. Vérifiez le contenu avant tout partage. Gardez une sauvegarde séparée et contrôlez la copie importée avant de supprimer quoi que ce soit. Consultez la [description du format](docs/format.md).

## Essayer l’application

Utilisez **Node.js 24** avec npm, Rust stable et Cargo. Sous Windows, prévoyez les outils de compilation C++ de Visual Studio avec le SDK Windows et le runtime WebView2. Sous Linux, installez les outils de compilation, pkg-config et les bibliothèques de développement de WebKitGTK 4.1 (paquet `libwebkit2gtk-4.1-dev` sous Debian).

À la racine du dépôt, lancez les commandes suivantes.

```sh
npm ci
npm run tauri -- dev
```

Tauri démarre Vite sur `localhost:1420` puis ouvre la fenêtre de bureau. Laissez ce port libre. Pour la démo dans un navigateur, lancez séparément `npm run dev`. Elle conserve ses données dans le navigateur, indépendamment des projets SQLite, et ne propose pas d’export `.scriptoria`.

**Travaillez sur des données fictives.** Gardez vos originaux et leurs sauvegardes hors de l’application. Le coffre et le filtre anti-spoiler servent à organiser la lecture. Ne leur confiez aucun secret. En cas d’erreur de sauvegarde, copiez votre texte ailleurs avant de fermer la fenêtre.

## Développer et vérifier

Après `npm ci`, lancez ces commandes depuis la racine du dépôt. Chacune doit se terminer avec un code de sortie nul.

| Commande | Résultat attendu |
| --- | --- |
| `npm run check` | TypeScript ne signale aucune erreur et Prettier ne demande aucun changement. |
| `npm test` | Vitest valide la restauration des scènes, le rejet des données invalides, le filtrage des références et la conservation du dernier état lors d’écritures successives. |
| `cargo test --locked --release --manifest-path src-tauri/Cargo.toml` | Les tests SQLite vérifient que le projet est identique après réouverture et que les écritures invalides, obsolètes ou interrompues pendant la purge préservent la dernière sauvegarde. |
| `npm run build` | Vite produit `dist/index.html` et les ressources de l’interface. |

Pour appliquer les corrections de formatage, utilisez `npm run format`. Cette commande modifie les fichiers ciblés par Prettier.

Pour vérifier la sauvegarde dans la fenêtre Tauri, ajoutez une phrase à une scène et attendez la confirmation de l’enregistrement. Fermez l’application, relancez-la avec `npm run tauri -- dev` et, si vous avez modifié un autre projet que la démo, sélectionnez-le dans « Mes projets » avant de rouvrir la scène. La phrase doit apparaître au même endroit, accents et ponctuation compris.

Les cibles de distribution sont un installateur NSIS pour Windows, un paquet `.deb` et un binaire pour Linux. Le binaire Linux nécessite WebKitGTK 4.1 sur la machine cible. Consultez le [guide de publication](docs/release.md) pour la préparation des versions.

## Suite envisagée

L’édition de graphes de relations et de cartes ainsi qu’un Cloud optionnel restent à l’étude.

[Architecture et scénarios de validation](docs/architecture.md) · [Historique des versions](CHANGELOG.md)
