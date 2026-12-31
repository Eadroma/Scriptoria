//! Single local workspace for the desktop preview. Each row is a complete,
//! immutable revision. The frontend owns the JSON schema and its migrations.

use rusqlite::{Connection, OptionalExtension, TransactionBehavior};
use serde_json::value::RawValue;
use std::path::PathBuf;

const MAX_BYTES: usize = 16 * 1024 * 1024;
const REVISIONS: i64 = 10;
const UNAVAILABLE: &str = "Stockage local inaccessible. Vérifiez le disque et les permissions.";
const CONFLICT: &str = "Une autre fenêtre a enregistré des changements. Copiez votre texte avant de rouvrir le projet.";

pub struct Workspace {
    path: PathBuf,
    // None until load succeeds. Zero represents a newly created workspace.
    loaded_revision: Option<i64>,
}

fn validate(data: &str) -> Result<(), String> {
    if data.len() > MAX_BYTES {
        return Err("Le projet dépasse la limite de 16 Mio de cette version.".into());
    }
    if !data.trim_start().starts_with('{') || serde_json::from_str::<&RawValue>(data).is_err() {
        return Err("Le projet doit être un objet JSON valide.".into());
    }
    Ok(())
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
        Self {
            path,
            loaded_revision: None,
        }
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
            "PRAGMA synchronous = FULL;
             CREATE TABLE IF NOT EXISTS revisions (
                 id INTEGER PRIMARY KEY AUTOINCREMENT,
                 saved_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                 document TEXT NOT NULL
             );",
        )
        .map_err(|_| UNAVAILABLE)?;
        Ok(db)
    }

    pub fn load(&mut self) -> Result<Option<String>, String> {
        self.loaded_revision = None;
        let row: Option<(i64, String)> = self
            .open()?
            .query_row(
                "SELECT id, document FROM revisions ORDER BY id DESC LIMIT 1",
                [],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .optional()
            .map_err(|_| UNAVAILABLE)?;
        if let Some((id, data)) = row {
            validate(&data)?;
            self.loaded_revision = Some(id);
            Ok(Some(data))
        } else {
            self.loaded_revision = Some(0);
            Ok(None)
        }
    }

    pub fn save(&mut self, data: &str) -> Result<(), String> {
        let expected = self
            .loaded_revision
            .ok_or("Chargez le projet avant tout enregistrement.")?;
        validate(data)?;
        let mut db = self.open()?;
        // Reserve the writer lock before checking for concurrent changes.
        let tx = db
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(|_| UNAVAILABLE)?;
        let (current, identical): (i64, bool) = tx
            .query_row(
                "SELECT id, document = ?1 FROM revisions ORDER BY id DESC LIMIT 1",
                [data],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .optional()
            .map_err(|_| UNAVAILABLE)?
            .unwrap_or_default();
        if current != expected {
            return Err(CONFLICT.into());
        }
        if identical {
            return Ok(());
        }
        tx.execute("INSERT INTO revisions (document) VALUES (?1)", [data])
            .map_err(|_| UNAVAILABLE)?;
        let next = tx.last_insert_rowid();
        tx.execute(
            "DELETE FROM revisions WHERE id NOT IN
             (SELECT id FROM revisions ORDER BY id DESC LIMIT ?1)",
            [REVISIONS],
        )
        .map_err(|_| UNAVAILABLE)?;
        tx.commit().map_err(|_| UNAVAILABLE)?;
        self.loaded_revision = Some(next);
        Ok(())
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
        workspace.load().unwrap();
        let path = workspace.path.clone();
        let parent = path.parent().unwrap();
        let mode = |p: &std::path::Path| p.metadata().unwrap().permissions().mode() & 0o777;
        assert_eq!(mode(parent), 0o700);
        assert_eq!(mode(&path), 0o600);
        std::fs::set_permissions(parent, std::fs::Permissions::from_mode(0o755)).unwrap();
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o644)).unwrap();
        workspace.load().unwrap();
        assert_eq!(mode(parent), 0o700);
        assert_eq!(mode(&path), 0o600);
    }

    #[test]
    fn exact_roundtrip_after_reopening() {
        let (_dir, mut workspace) = fixture();
        let draft = r#"{ "title": "La traversée", "chapters": ["一", "二"] }"#;
        assert!(workspace.save(draft).is_err());
        assert_eq!(workspace.load().unwrap(), None);
        workspace.save(draft).unwrap();
        assert_eq!(
            Workspace::new(workspace.path).load().unwrap().as_deref(),
            Some(draft)
        );
    }

    #[test]
    fn invalid_or_oversized_drafts_cannot_replace_the_last_save() {
        let (_dir, mut workspace) = fixture();
        workspace.load().unwrap();
        workspace.save("{}").unwrap();
        for bad in ["{", "null", "[]", "{}{}", r#"{"x":}"#] {
            assert!(workspace.save(bad).is_err());
        }
        assert!(workspace
            .save(&format!(r#"{{"x":"{}"}}"#, "x".repeat(MAX_BYTES)))
            .is_err());
        assert_eq!(workspace.load().unwrap().as_deref(), Some("{}"));
    }

    #[test]
    fn stale_instance_cannot_overwrite_newer_work() {
        let (_dir, mut a) = fixture();
        let mut b = Workspace::new(a.path.clone());
        a.load().unwrap();
        b.load().unwrap();
        a.save(r#"{"revision":1}"#).unwrap();
        assert_eq!(b.save("{}").unwrap_err(), CONFLICT);
        assert_eq!(b.load().unwrap().as_deref(), Some(r#"{"revision":1}"#));
        b.save("{}").unwrap();
    }

    #[test]
    fn prune_failure_rolls_back_the_whole_transaction() {
        let (_dir, mut workspace) = fixture();
        workspace.load().unwrap();
        for i in 1..=REVISIONS + 1 {
            let data = format!(r#"{{"version":{i}}}"#);
            workspace.save(&data).unwrap();
            workspace.save(&data).unwrap();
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
        let last = workspace.load().unwrap();
        assert!(workspace.save("{}").is_err());
        assert_eq!(workspace.load().unwrap(), last);
    }
}
