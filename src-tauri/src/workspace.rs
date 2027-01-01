//! Keep the original three-column revisions table exclusively for the historical
//! manuscript. Even an older binary pruning that table cannot touch imports.
use crate::archive;
use rusqlite::{Connection, OptionalExtension, TransactionBehavior};
use serde::Serialize;
use std::path::{Path, PathBuf};

const REVISIONS: i64 = 10;
const UNAVAILABLE: &str = "Stockage local inaccessible. Vérifiez le disque et les permissions.";
const CONFLICT: &str = "Une autre fenêtre a enregistré des changements. Copiez votre texte avant de rouvrir le projet.";

const DEFAULT: &str = "default";
const DEFAULT_TITLE: &str = "Les Marées de verre";
const UNKNOWN: &str = "Ce projet est introuvable.";

#[derive(Debug, Serialize, PartialEq, Eq)]
pub struct Project {
    id: String,
    title: String,
}

pub struct Workspace {
    path: PathBuf,
    // None until load succeeds. Zero represents a newly created workspace.
    loaded: Option<(String, i64)>,
}

#[cfg(unix)]
fn restrict_access(path: &std::path::Path, directory: bool) -> Result<(), String> {
    use std::os::unix::fs::PermissionsExt;
    let metadata = path.symlink_metadata().map_err(|_| UNAVAILABLE)?;
    if (directory && !metadata.is_dir()) || (!directory && !metadata.is_file()) {
        return Err(UNAVAILABLE.into());
    }
    let mode = if directory { 0o700 } else { 0o600 };
    if metadata.permissions().mode() & 0o777 != mode {
        std::fs::set_permissions(path, std::fs::Permissions::from_mode(mode))
            .map_err(|_| UNAVAILABLE)?;
    }
    Ok(())
}

impl Workspace {
    pub fn new(path: PathBuf) -> Self {
        Self { path, loaded: None }
    }

    fn open(&self) -> Result<Connection, String> {
        let parent = self.path.parent().ok_or(UNAVAILABLE)?;
        std::fs::create_dir_all(parent).map_err(|_| UNAVAILABLE)?;
        #[cfg(unix)]
        restrict_access(parent, true)?;
        // SQLite derives journal permissions from those of the main file.
        // Lock down even an existing database before the first transaction.
        let db = Connection::open(&self.path).map_err(|_| UNAVAILABLE)?;
        #[cfg(unix)]
        restrict_access(&self.path, false)?;
        db.execute_batch(
            "PRAGMA foreign_keys = ON;
             PRAGMA synchronous = FULL;
             CREATE TABLE IF NOT EXISTS revisions (
                 id INTEGER PRIMARY KEY AUTOINCREMENT,
                 saved_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                 document TEXT NOT NULL
             );
             CREATE TABLE IF NOT EXISTS projects (
                 id TEXT PRIMARY KEY NOT NULL DEFAULT (lower(hex(randomblob(16)))),
                 title TEXT NOT NULL UNIQUE
             );
             CREATE TABLE IF NOT EXISTS project_revisions (
                 id INTEGER PRIMARY KEY AUTOINCREMENT,
                 project_id TEXT NOT NULL REFERENCES projects(id),
                 saved_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                 document TEXT NOT NULL
             );
             CREATE INDEX IF NOT EXISTS project_history ON project_revisions(project_id, id);
             CREATE TEMP VIEW history AS
                 SELECT 'default' AS project_id, id, document FROM revisions
                 UNION ALL
                 SELECT project_id, id, document FROM project_revisions;",
        )
        .map_err(|_| UNAVAILABLE)?;
        Ok(db)
    }

    pub fn list(&self) -> Result<Vec<Project>, String> {
        let db = self.open()?;
        let mut projects = vec![Project {
            id: DEFAULT.into(),
            title: DEFAULT_TITLE.into(),
        }];
        let mut statement = db
            .prepare("SELECT id, title FROM projects ORDER BY rowid")
            .map_err(|_| UNAVAILABLE)?;
        let rows = statement
            .query_map([], |row| {
                Ok(Project {
                    id: row.get(0)?,
                    title: row.get(1)?,
                })
            })
            .map_err(|_| UNAVAILABLE)?;
        for row in rows {
            projects.push(row.map_err(|_| UNAVAILABLE)?);
        }
        Ok(projects)
    }

    pub fn load(&mut self, project_id: &str) -> Result<Option<String>, String> {
        let row: Option<(i64, String)> = self
            .open()?
            .query_row(
                "SELECT id, document FROM history WHERE project_id = ?1 ORDER BY id DESC LIMIT 1",
                [project_id],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .optional()
            .map_err(|_| UNAVAILABLE)?;
        let (revision, data) = match row {
            Some((id, data)) => {
                archive::validate_document(&data)?;
                (id, Some(data))
            }
            None if project_id == DEFAULT => (0, None),
            None => return Err(UNKNOWN.into()),
        };
        self.loaded = Some((project_id.into(), revision));
        Ok(data)
    }

    fn check_revision(&self, project_id: &str, current: i64) -> Result<(), String> {
        match &self.loaded {
            Some((id, expected)) if id == project_id && *expected == current => Ok(()),
            Some((id, _)) if id == project_id => Err(CONFLICT.into()),
            _ => Err("Chargez le projet avant cette opération.".into()),
        }
    }

    pub fn save(&mut self, project_id: &str, data: &str) -> Result<(), String> {
        archive::validate_document(data)?;
        let mut db = self.open()?;
        let tx = db
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(|_| UNAVAILABLE)?;
        let (current, identical): (i64, bool) = tx
            .query_row(
                "SELECT id, document = ?2 FROM history WHERE project_id = ?1 ORDER BY id DESC LIMIT 1",
                [project_id, data],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .optional()
            .map_err(|_| UNAVAILABLE)?
            .unwrap_or_default();
        self.check_revision(project_id, current)?;
        if identical {
            return Ok(());
        }
        if project_id == DEFAULT {
            tx.execute("INSERT INTO revisions (document) VALUES (?1)", [data])
                .map_err(|_| UNAVAILABLE)?;
            tx.execute(
                "DELETE FROM revisions WHERE id NOT IN
                    (SELECT id FROM revisions ORDER BY id DESC LIMIT ?1)",
                [REVISIONS],
            )
            .map_err(|_| UNAVAILABLE)?;
        } else {
            insert_copy_revision(&tx, project_id, data)?;
            tx.execute(
                "DELETE FROM project_revisions WHERE project_id = ?1 AND id NOT IN
                    (SELECT id FROM project_revisions WHERE project_id = ?1 ORDER BY id DESC LIMIT ?2)",
                rusqlite::params![project_id, REVISIONS],
            ).map_err(|_| UNAVAILABLE)?;
        }
        let next = tx.last_insert_rowid();
        tx.commit().map_err(|_| UNAVAILABLE)?;
        self.loaded = Some((project_id.into(), next));
        Ok(())
    }

    pub fn export(&self, project_id: &str, initial: &str, path: &Path) -> Result<(), String> {
        let mut db = self.open()?;
        let tx = db.transaction().map_err(|_| UNAVAILABLE)?;
        let title: String = if project_id == DEFAULT {
            DEFAULT_TITLE.into()
        } else {
            tx.query_row(
                "SELECT title FROM projects WHERE id=?1",
                [project_id],
                |row| row.get(0),
            )
            .optional()
            .map_err(|_| UNAVAILABLE)?
            .ok_or(UNKNOWN)?
        };
        let mut revisions = Vec::new();
        let mut latest = 0;
        {
            let mut query = tx.prepare(
                "SELECT id, document FROM history WHERE project_id = ?1 ORDER BY id DESC LIMIT ?2"
            ).map_err(|_| UNAVAILABLE)?;
            let mut rows = query
                .query(rusqlite::params![project_id, REVISIONS])
                .map_err(|_| UNAVAILABLE)?;
            while let Some(row) = rows.next().map_err(|_| UNAVAILABLE)? {
                if revisions.is_empty() {
                    latest = row.get(0).map_err(|_| UNAVAILABLE)?;
                }
                revisions.push(row.get::<_, String>(1).map_err(|_| UNAVAILABLE)?);
            }
        }
        tx.commit().map_err(|_| UNAVAILABLE)?;
        self.check_revision(project_id, latest)?;
        revisions.reverse();
        if revisions.is_empty() && project_id == DEFAULT {
            revisions.push(initial.to_owned());
        }
        archive::write(path, &title, &revisions)
    }

    pub fn import(&self, path: &Path) -> Result<Project, String> {
        let (title, revisions) = archive::read(path)?;
        let mut db = self.open()?;
        let tx = db
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(|_| UNAVAILABLE)?;
        let title = copy_title(&tx, &title)?;
        let id: String = tx
            .query_row(
                "INSERT INTO projects (title) VALUES (?1) RETURNING id",
                [&title],
                |row| row.get(0),
            )
            .map_err(|_| UNAVAILABLE)?;
        for data in revisions {
            insert_copy_revision(&tx, &id, &data)?;
        }
        tx.commit().map_err(|_| UNAVAILABLE)?;
        Ok(Project { id, title })
    }
}

fn insert_copy_revision(db: &Connection, id: &str, data: &str) -> Result<(), String> {
    db.execute(
        "INSERT INTO project_revisions (project_id, document) VALUES (?1, ?2)",
        [id, data],
    )
    .map_err(|_| UNAVAILABLE)?;
    Ok(())
}

fn copy_title(db: &Connection, original: &str) -> Result<String, String> {
    let mut counter = 1;
    loop {
        let suffix = format!(" · copie {counter}");
        let stem: String = original
            .chars()
            .take(160 - suffix.chars().count())
            .collect();
        let title = format!("{}{suffix}", stem.trim_end());
        let used: bool = db
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM projects WHERE title = ?1)",
                [&title],
                |row| row.get(0),
            )
            .map_err(|_| UNAVAILABLE)?;
        if !used {
            return Ok(title);
        }
        counter += 1;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fixture() -> (tempfile::TempDir, Workspace) {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("Ébauches").join("workspace.sqlite3");
        (dir, Workspace::new(path))
    }

    #[cfg(unix)]
    #[test]
    fn database_and_directory_are_private_even_on_reopen() {
        use std::os::unix::fs::PermissionsExt;
        let (_dir, mut workspace) = fixture();
        workspace.load(DEFAULT).unwrap();
        let path = workspace.path.clone();
        let parent = path.parent().unwrap();
        let mode = |p: &std::path::Path| p.metadata().unwrap().permissions().mode() & 0o777;
        assert_eq!(mode(parent), 0o700);
        assert_eq!(mode(&path), 0o600);
        std::fs::set_permissions(parent, std::fs::Permissions::from_mode(0o755)).unwrap();
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o644)).unwrap();
        workspace.load(DEFAULT).unwrap();
        assert_eq!(mode(parent), 0o700);
        assert_eq!(mode(&path), 0o600);
    }

    fn draft(text: &str) -> String {
        let scenes: Vec<_> = (1..=7)
            .map(|chapter| {
                serde_json::json!({
                    "id": chapter.to_string(), "chapter": chapter, "title": "Le phare", "text": text
                })
            })
            .collect();
        serde_json::json!({
            "version": 1, "scenes": scenes, "active": "4", "guarded": true,
            "notes": [{ "scene": "4", "body": "Marée basse" }]
        })
        .to_string()
    }

    #[test]
    fn exact_roundtrip_after_reopening() {
        let (_dir, mut workspace) = fixture();
        let data = draft("La traversée 一 二");
        assert!(workspace.save(DEFAULT, &data).is_err());
        assert_eq!(workspace.load(DEFAULT).unwrap(), None);
        workspace.save(DEFAULT, &data).unwrap();
        assert_eq!(
            Workspace::new(workspace.path).load(DEFAULT).unwrap(),
            Some(data)
        );
    }

    #[test]
    fn invalid_or_oversized_drafts_cannot_replace_the_last_save() {
        let (_dir, mut workspace) = fixture();
        workspace.load(DEFAULT).unwrap();
        let data = draft("Écume");
        workspace.save(DEFAULT, &data).unwrap();
        for bad in ["{", "null", "[]", "{}", "{}{}", r#"{"x":}"#] {
            assert!(workspace.save(DEFAULT, bad).is_err());
        }
        let oversized = format!(r#"{{"x":"{}"}}"#, "x".repeat(16 * 1024 * 1024));
        assert!(workspace.save(DEFAULT, &oversized).is_err());
        assert_eq!(workspace.load(DEFAULT).unwrap(), Some(data));
    }

    #[test]
    fn stale_instance_cannot_overwrite_or_export_newer_work() {
        let (dir, mut a) = fixture();
        let mut b = Workspace::new(a.path.clone());
        let target = dir.path().join("conflit.scriptoria");
        a.load(DEFAULT).unwrap();
        b.load(DEFAULT).unwrap();
        a.save(DEFAULT, &draft("Écume")).unwrap();
        assert_eq!(b.save(DEFAULT, &draft("Brume")).unwrap_err(), CONFLICT);
        assert_eq!(
            b.export(DEFAULT, &draft("Brume"), &target).unwrap_err(),
            CONFLICT
        );
        assert!(!target.exists());
        assert_eq!(b.load(DEFAULT).unwrap(), Some(draft("Écume")));
        b.save(DEFAULT, &draft("Brume")).unwrap();
    }

    #[test]
    fn prune_failure_rolls_back_the_whole_transaction() {
        let (_dir, mut workspace) = fixture();
        workspace.load(DEFAULT).unwrap();
        for i in 1..=REVISIONS + 1 {
            let data = draft(&i.to_string());
            workspace.save(DEFAULT, &data).unwrap();
            workspace.save(DEFAULT, &data).unwrap();
        }
        let db = workspace.open().unwrap();
        let counts: (i64, i64) = db
            .query_row("SELECT COUNT(*), MIN(id) FROM revisions", [], |row| {
                Ok((row.get(0)?, row.get(1)?))
            })
            .unwrap();
        assert_eq!(counts, (REVISIONS, 2));
        db.execute_batch(
            "CREATE TRIGGER fail BEFORE DELETE ON revisions
             BEGIN SELECT RAISE(ABORT, 'interrupted'); END;",
        )
        .unwrap();
        let last = workspace.load(DEFAULT).unwrap();
        assert!(workspace.save(DEFAULT, &draft("Après")).is_err());
        assert_eq!(workspace.load(DEFAULT).unwrap(), last);
    }

    #[test]
    fn untouched_demo_can_be_exported_without_becoming_a_saved_project() {
        let (dir, mut workspace) = fixture();
        let target = dir.path().join("Démo.scriptoria");
        workspace.load(DEFAULT).unwrap();
        workspace
            .export(DEFAULT, &draft("Première"), &target)
            .unwrap();
        let project = workspace.import(&target).unwrap();
        assert_eq!(workspace.load(DEFAULT).unwrap(), None);
        assert_eq!(
            workspace.load(&project.id).unwrap(),
            Some(draft("Première"))
        );
    }

    #[test]
    fn alpha_one_and_two_imports_keep_independent_histories() {
        let (dir, mut workspace) = fixture();
        let target = dir.path().join("Ébauche.scriptoria");
        let originals = vec![draft("Première"), draft("Écume\nDeuxième ligne")];
        std::fs::create_dir_all(workspace.path.parent().unwrap()).unwrap();
        let legacy = Connection::open(&workspace.path).unwrap();
        legacy
            .execute_batch(
                "CREATE TABLE revisions (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            saved_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
            document TEXT NOT NULL
        );",
            )
            .unwrap();
        for data in &originals {
            legacy
                .execute("INSERT INTO revisions (document) VALUES (?1)", [data])
                .unwrap();
        }
        assert_eq!(workspace.load(DEFAULT).unwrap(), Some(originals[1].clone()));
        workspace.export(DEFAULT, &originals[1], &target).unwrap();
        assert_eq!(
            archive::read(&target).unwrap(),
            (DEFAULT_TITLE.into(), originals.clone())
        );

        let a = workspace.import(&target).unwrap();
        let b = workspace.import(&target).unwrap();
        assert_ne!(a.id, b.id);
        assert_eq!(a.title, "Les Marées de verre · copie 1");
        assert_eq!(b.title, "Les Marées de verre · copie 2");
        assert!(workspace.load("introuvable").is_err());
        assert!(workspace.save(&a.id, &draft("Hors contexte")).is_err());
        workspace.save(DEFAULT, &draft("Original")).unwrap();
        assert_eq!(workspace.load(&a.id).unwrap(), Some(originals[1].clone()));
        let mut concurrent = Workspace::new(workspace.path.clone());
        concurrent.load(&a.id).unwrap();
        for i in 1..=12 {
            workspace.save(&a.id, &draft(&i.to_string())).unwrap();
        }
        assert_eq!(
            concurrent.save(&a.id, &draft("Conflit")).unwrap_err(),
            CONFLICT
        );
        assert!(workspace.save(DEFAULT, &draft("Ancien onglet")).is_err());
        let edited = dir.path().join("Modifiée.scriptoria");
        workspace.export(&a.id, &draft("12"), &edited).unwrap();
        let expected = (3..=12).map(|i| draft(&i.to_string())).collect::<Vec<_>>();
        assert_eq!(archive::read(&edited).unwrap(), (a.title.clone(), expected));

        let mut reopened = Workspace::new(workspace.path);
        assert_eq!(reopened.list().unwrap().len(), 3);
        assert_eq!(reopened.load(DEFAULT).unwrap(), Some(draft("Original")));
        assert_eq!(reopened.load(&b.id).unwrap(), Some(originals[1].clone()));
        let unchanged = dir.path().join("Intacte.scriptoria");
        reopened.export(&b.id, &originals[1], &unchanged).unwrap();
        assert_eq!(archive::read(&unchanged).unwrap().1, originals);
        assert_eq!(reopened.load(&a.id).unwrap(), Some(draft("12")));
        let last: String = legacy
            .query_row(
                "SELECT document FROM revisions ORDER BY id DESC LIMIT 1",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(last, draft("Original"));
    }

    #[test]
    fn corrupt_archive_or_failed_import_leaves_no_partial_copy() {
        let (dir, mut workspace) = fixture();
        workspace.load(DEFAULT).unwrap();
        workspace.save(DEFAULT, &draft("Intact")).unwrap();
        let broken = dir.path().join("Tronquée.scriptoria");
        std::fs::write(&broken, b"PK").unwrap();
        assert!(workspace.import(&broken).is_err());
        let target = dir.path().join("Complet.scriptoria");
        archive::write(&target, "Essai", &[draft("1"), draft("2")]).unwrap();
        let db = workspace.open().unwrap();
        db.execute_batch(
            "CREATE TRIGGER interrupted BEFORE INSERT ON project_revisions
             WHEN EXISTS(SELECT 1 FROM project_revisions)
             BEGIN SELECT RAISE(ABORT, 'interrupted'); END;",
        )
        .unwrap();
        assert!(workspace.import(&target).is_err());
        assert_eq!(workspace.list().unwrap().len(), 1);
        let count: i64 = db
            .query_row("SELECT COUNT(*) FROM project_revisions", [], |row| {
                row.get(0)
            })
            .unwrap();
        assert_eq!(count, 0);
        workspace.save(DEFAULT, &draft("Toujours ouvert")).unwrap();
        assert_eq!(
            workspace.load(DEFAULT).unwrap(),
            Some(draft("Toujours ouvert"))
        );
    }

    #[test]
    fn opening_incompatible_copy_leaves_original_writable() {
        let (dir, mut workspace) = fixture();
        let archive = dir.path().join("Préversion.scriptoria");
        workspace.load(DEFAULT).unwrap();
        workspace.export(DEFAULT, &draft("Cap"), &archive).unwrap();
        let copy = workspace.import(&archive).unwrap();
        let mut malformed: serde_json::Value = serde_json::from_str(&draft("Cap")).unwrap();
        malformed["notes"] = serde_json::json!([["4", "B"]]);
        let db = workspace.open().unwrap();
        for (index, invalid) in ["{}".to_owned(), malformed.to_string()].iter().enumerate() {
            db.execute(
                "UPDATE project_revisions SET document = ?2 WHERE project_id = ?1",
                [&copy.id, invalid],
            )
            .unwrap();
            assert!(workspace.load(&copy.id).is_err());
            let next = draft(&format!("Après {index}"));
            workspace.save(DEFAULT, &next).unwrap();
            assert_eq!(
                Workspace::new(workspace.path.clone())
                    .load(DEFAULT)
                    .unwrap(),
                Some(next)
            );
        }
    }
}
