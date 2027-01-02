# Formats de projet Scriptoria v1 et v2

La version source de Scriptoria Desktop utilise la **v1** pour la démonstration et ses copies et la **v2** pour les romans créés via « Nouveau roman » et leurs copies. L’alpha téléchargeable `v0.1.0-alpha.1` ne propose pas ces échanges.

Une archive ZIP `.scriptoria` contient un projet, ses dix derniers états au maximum, les notes du coffre et le manuscrit en Markdown. Pour la
réimporter, conserver le fichier original intact. La commande **Mes projets →
Importer une copie** crée un projet indépendant dans Scriptoria Desktop.

**Ce fichier est en clair.** Le filtre anti-spoiler limite l’affichage dans
l’éditeur. L’archive inclut les scènes futures, les révélations et les passages
éventuellement supprimés depuis une précédente révision. Conserver les
archives privées et prévoir une copie sur un autre support.

## Contenu

En v2, seuls les fichiers suivants sont admis. En v1, les trois fichiers supplémentaires du tableau suivant sont obligatoires.

| Chemin | Contenu |
| --- | --- |
| `manifest.json` | Identité du format, titre du projet, nombre d’états et liste des fichiers contrôlés |
| `revisions/01.json` à `revisions/10.json` | États JSON complets, numérotés sans trou du plus ancien au plus récent |
| `project.json` | Copie exacte, octet pour octet, du dernier état |
| `manuscript.md` | Titre, chapitres, scènes et texte du dernier état, dans leur ordre de lecture |

| Chemin supplémentaire en v1 | Contenu |
| --- | --- |
| `universe.md` | Plan des trois actes, fiche de Maëlle, révélation et lieu de la démonstration |
| `assets/maelle.svg` | Portrait de Maëlle |
| `assets/littoral.svg` | Illustration de la carte du littoral |

En v2, `manuscript.md` reprend le titre du projet au niveau `#`, les titres réels des chapitres au niveau `##` et ceux des scènes au niveau `###`, sans ajouter de numérotation.

En v1, les sept chapitres, le portrait, la fiche et le littoral sont fixes. La carte ne comporte pas de calques éditables. Les notes
sont lisibles dans le tableau `notes` de `project.json`. Le Markdown restitue
le texte du roman et conserve ses sauts de ligne. Il ne contient pas les notes.
Les identifiants internes de base de données, les dates locales des écritures
et les autres projets restent sur la machine source.

## Manifeste

Tous les textes sont encodés en UTF-8. Chaque structure JSON décrite ici
est un objet avec des clés nommées obligatoires et sans champ supplémentaire.

| Champ | Valeur |
| --- | --- |
| `format` | Chaîne `scriptoria` |
| `version` | Entier `1` ou `2`, identique dans le manifeste et toutes les révisions |
| `title` | 1 à 160 valeurs scalaires Unicode, sans caractères de contrôle ni espaces en bordure |
| `revisions` | Entier de 1 à 10, état courant compris |
| `files` | Tableau des objets `path` et `sha256`, dans l’ordre décrit ci-dessous |

La liste commence par les révisions numérotées, suivies de `project.json`,
`manuscript.md` et, en v1 uniquement, `universe.md`, `assets/maelle.svg` et `assets/littoral.svg`.
Chaque `path` est le nom exact relatif à la racine du ZIP. L’empreinte `sha256`
comprend 64 chiffres hexadécimaux minuscules calculés sur les octets du fichier.
Le manifeste lui-même est exclu de la liste. Une empreinte détecte une
altération accidentelle. Elle ne prouve pas l’identité de l’auteur du fichier.

## Un état du manuscrit

Chaque révision utilise le [modèle de l’éditeur](../src/model.ts).

| Champ | Règle |
| --- | --- |
| `version` | Entier `1` ou `2`, identique dans le manifeste et toutes les révisions |
| `chapters` | En v2 uniquement, tableau non vide de titres de chapitres (`string[]`) dans l’ordre du récit. En v1, ce champ est absent. |
| `active` | Identifiant de la scène ouverte |
| `guarded` | Booléen du mode anti-spoiler |
| `scenes` | Tableau d’objets avec `id`, `chapter`, `title` et `text` |
| `notes` | Tableau, éventuellement vide, d’objets avec `scene` et `body` |

Les identifiants de scène sont des chaînes non vides et uniques dans chaque
état. Les scènes sont ordonnées par `chapter`, entier de 1 à 7 en v1 et de 1 à `chapters.length` en v2, chaque chapitre
comptant au moins une scène. En v2, les titres de chapitres et de scènes suivent les mêmes règles de longueur, d’espacement et de caractères que le titre du projet. Les titres, les textes et le corps des notes
sont des chaînes. Chaque `scene` des notes et la valeur de `active` doivent
référencer une scène de cet état. La copie importée garde ces liens.

## Écriture et contrôles

Le [module d’archivage](../src-tauri/src/archive.rs) produit un ZIP32 en mode
`Stored` sans compression. Il termine et synchronise un fichier temporaire
dans le dossier choisi, puis le déplace vers un nom encore libre. Un fichier
existant reste intact. En cas de conflit, choisir un autre nom.

Le lecteur vérifie avant insertion dans SQLite les points suivants.

- Archive de 194 Mio au maximum, manifeste de 16 Kio, chaque document JSON de
  16 Mio et Markdown du manuscrit de 17 Mio au maximum.
- De 4 à 13 fichiers ordinaires contigus en v2, de 7 à 16 en v1. Aucun chemin supplémentaire, doublon,
  lien symbolique, commentaire, chiffrement ou champ ZIP supplémentaire.
- Noms identiques dans les en-têtes locaux et le répertoire central, limité
  à 4 Kio. Les fichiers sont vérifiés en mémoire sans extraction sur disque.
- Concordance des empreintes, validité de chaque révision, identité du dernier
  état avec `project.json`, concordance du Markdown et, en v1, des ressources fixes.

Une erreur interrompt l’import avant la création de la copie.
