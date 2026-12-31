# Livrer Scriptoria Desktop

Le [workflow Desktop](../.github/workflows/desktop.yml) vérifie chaque proposition
vers `main`, chaque envoi sur `main` et les tags `v*`. Il construit les paquets
sur deux machines x64 indépendantes. Les tests de l’interface et de Rust
doivent réussir sur les deux systèmes.

## Essayer les paquets avant publication

Depuis [GitHub Actions](https://github.com/Eadroma/Scriptoria/actions/workflows/desktop.yml),
ouvrez une exécution réussie de la branche principale, puis téléchargez et
décompressez l’artefact de votre système. Les artefacts restent disponibles
14 jours. Pour une version publiée, rendez-vous dans
[Releases](https://github.com/Eadroma/Scriptoria/releases).

| Système | Paquet | Prérequis |
| --- | --- | --- |
| Windows x64 | Installateur NSIS `.exe` | WebView2, dont l’installation initiale peut nécessiter Internet |
| Debian ou Ubuntu x64 | `.deb` | Bibliothèques satisfaisant les dépendances du paquet compilé sous Ubuntu 24.04 |
| Autres Linux x64 | `.tar.gz` à extraire, puis `./scriptoria` | Bibliothèques natives compatibles, notamment GTK 3 et WebKitGTK 4.1 |

L’archive Linux contient le binaire dynamique. Sur Arch ou Omarchy, vérifiez
la présence de `gtk3` et `webkit2gtk-4.1` et les dépendances avec `ldd ./scriptoria`
après vérification de la provenance du binaire. Les paquets de test sont non signés.

Sous Linux, dans le dossier décompressé de l’artefact CI, exécutez
`sha256sum -c SHA256SUMS-Linux.txt`. Sous Windows, comparez le résultat de
`Get-FileHash .\Scriptoria-*.exe -Algorithm SHA256` avec `SHA256SUMS-Windows.txt`.
Pour une version publiée, utilisez le fichier commun `SHA256SUMS`. Sous Linux,
`sha256sum --ignore-missing -c SHA256SUMS` vérifie les fichiers téléchargés.

## Préparer une version

1. Choisir la prochaine version, par exemple `0.1.0-alpha.1`. Mettre à jour
   `package.json`, `package-lock.json`, `src-tauri/tauri.conf.json`,
   `src-tauri/Cargo.toml` et `src-tauri/Cargo.lock`.
2. Dans [CHANGELOG.md](../CHANGELOG.md), déplacer les changements sous un
   titre de niveau deux tel que `## [0.1.0-alpha.1]`. Mentionner les migrations,
   les risques de perte de données et les incompatibilités éventuelles.
3. Vérifier la concordance des versions avec `python3 .github/version.py`
   (Python 3.11 ou supérieur). Faire relire et attendre la réussite de
   Desktop sur le commit retenu.
4. Après validation du responsable, créer un tag annoté sur ce commit
   et pousser uniquement ce tag. Définir `COMMIT_VALIDE` avec son SHA.

```sh
git tag -a v0.1.0-alpha.1 -m "Scriptoria 0.1.0-alpha.1" "${COMMIT_VALIDE:?SHA requis}"
git push origin refs/tags/v0.1.0-alpha.1
```

Le tag doit correspondre aux versions des manifestes. Le workflow extrait les
notes de cette version, refait les contrôles et les paquets, vérifie les
empreintes, puis crée un **brouillon** GitHub Release. Les versions avec un
suffixe comme `-alpha.1` sont marquées comme préversions. Seul le job de
brouillon dispose de droits d’écriture, sans exécuter le code du dépôt.

Juste avant de créer le brouillon, le workflow vérifie que le tag distant
désigne toujours le commit testé. Pour empêcher tout déplacement ou retrait
du tag pendant et après cette vérification, nous recommandons une règle de
protection GitHub sur `v*` qui restreint la création des tags aux responsables
des versions et bloque leur modification et leur suppression.

## Contrôler le brouillon

- Vérifier les trois paquets, les empreintes, le tag et les notes.
- Essayer une installation propre sous Windows et Linux. Ouvrir le roman de
  démonstration, modifier une scène, fermer puis rouvrir hors ligne et
  vérifier que le texte est conservé.
- Tester la mise à niveau sur une copie de données fictives.
- En cas d’échec, laisser le brouillon privé et préparer une version corrigée
  sous un nouveau tag. La publication finale reste manuelle.
