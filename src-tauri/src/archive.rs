//! Portable Scriptoria v1 archives. Only the exact set of known files is read,
//! never a destination constructed from an untrusted ZIP entry. See docs/format.md.
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::HashSet;
use std::fs::File;
use std::io::{Read, Seek, SeekFrom, Write};
use std::path::Path;
use zip::{write::SimpleFileOptions, CompressionMethod, ZipArchive, ZipWriter};

const MIB: usize = 1024 * 1024;
const MAX_DOCUMENT: usize = 16 * MIB;
const MAX_REVISIONS: usize = 10;
const MAX_MANIFEST: usize = 16 * 1024;
const MAX_ARCHIVE: u64 = 194 * MIB as u64;
const INVALID: &str = "Archive Scriptoria invalide, incomplète ou endommagée.";
const BAD_SCHEMA: &str = "Projet incompatible ou liens entre scènes et notes invalides.";
const WRITE_ERROR: &str = "Export impossible. Vérifiez le dossier et l’espace disponible.";

const CHAPTERS: [&str; 7] = [
    "Le dernier passeur",
    "La baie d’Argent",
    "Une lettre de sel",
    "Le phare",
    "Les îles muettes",
    "La nuit des cartes",
    "L’autre rive",
];

const UNIVERSE: &str = "# Univers de démonstration

## Maëlle · Cartographe

![Maëlle](assets/maelle.svg)

Elle dessine les côtes de l’archipel et connaît le nom de chaque récif.

Révélation à partir de la scène `5` — Sa mère lui a légué le secret des spirales.

## Phare de Sève

Carte disponible à partir de la scène `4a`.

![Carte du littoral](assets/littoral.svg)

## Plan du roman

- I · La traversée — chapitres 1, 2 et 3
- II · Le retour — chapitres 4 et 5
- III · Le large — chapitres 6 et 7
";

const STATIC_FILES: [(&str, &[u8]); 3] = [
    ("universe.md", UNIVERSE.as_bytes()),
    (
        "assets/maelle.svg",
        include_bytes!("../../public/maelle.svg"),
    ),
    (
        "assets/littoral.svg",
        include_bytes!("../../public/littoral.svg"),
    ),
];

// Serde otherwise accepts positional arrays for structs. Check the original
// JSON shape before deserializing, preserving duplicate-field detection.
fn object<T: serde::de::DeserializeOwned>(raw: &str) -> Result<T, String> {
    if !raw.trim_start().starts_with('{') {
        return Err(BAD_SCHEMA.into());
    }
    serde_json::from_str(raw).map_err(|_| BAD_SCHEMA.into())
}

fn objects<'de, T, D>(de: D) -> Result<Vec<T>, D::Error>
where
    D: serde::Deserializer<'de>,
    T: serde::de::DeserializeOwned,
{
    let rows = Vec::<&serde_json::value::RawValue>::deserialize(de)?;
    rows.into_iter()
        .map(|row| object(row.get()).map_err(serde::de::Error::custom))
        .collect()
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Manifest {
    format: String,
    version: u8,
    title: String,
    revisions: usize,
    #[serde(deserialize_with = "objects")]
    files: Vec<Entry>,
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Entry {
    path: String,
    sha256: String,
}

// The data returned to SQLite is the original JSON, never a reserialization.
// Keep these invariants aligned with decode() in src/model.ts.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Project {
    version: u8,
    #[serde(deserialize_with = "objects")]
    scenes: Vec<Scene>,
    active: String,
    #[serde(deserialize_with = "objects")]
    notes: Vec<Note>,
    #[serde(rename = "guarded")]
    _guarded: bool,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Scene {
    id: String,
    chapter: usize,
    title: String,
    text: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Note {
    scene: String,
    #[serde(rename = "body")]
    _body: String,
}

fn decode(raw: &str) -> Result<Project, String> {
    if raw.len() > MAX_DOCUMENT {
        return Err("Une révision dépasse 16 Mio.".into());
    }
    let project: Project = object(raw)?;
    let mut ids = HashSet::new();
    let mut chapter = 0;
    for scene in &project.scenes {
        if scene.id.is_empty()
            || !ids.insert(&scene.id)
            || !(1..=CHAPTERS.len()).contains(&scene.chapter)
            || !(chapter..=chapter + 1).contains(&scene.chapter)
        {
            return Err(BAD_SCHEMA.into());
        }
        chapter = scene.chapter;
    }
    if project.version != 1
        || chapter != CHAPTERS.len()
        || !ids.contains(&project.active)
        || project.notes.iter().any(|note| !ids.contains(&note.scene))
    {
        return Err(BAD_SCHEMA.into());
    }
    Ok(project)
}

pub(crate) fn validate_document(raw: &str) -> Result<(), String> {
    decode(raw).map(drop)
}

fn validate(title: &str, revisions: &[String]) -> Result<String, String> {
    if title.is_empty()
        || title.trim() != title
        || title.chars().count() > 160
        || title.chars().any(char::is_control)
        || !(1..=MAX_REVISIONS).contains(&revisions.len())
    {
        return Err(BAD_SCHEMA.into());
    }
    let (latest, history) = revisions.split_last().ok_or(BAD_SCHEMA)?;
    for raw in history {
        validate_document(raw)?;
    }
    let mut manuscript = format!("# {title}\n");
    let mut chapter = 0;
    for scene in decode(latest)?.scenes {
        if chapter != scene.chapter {
            chapter = scene.chapter;
            manuscript.push_str(&format!(
                "\n## Chapitre {} — {}\n",
                chapter,
                CHAPTERS[chapter - 1]
            ));
        }
        manuscript.push_str(&format!("\n### {}\n\n{}\n", scene.title, scene.text));
    }
    Ok(manuscript)
}

fn revision_path(index: usize) -> String {
    format!("revisions/{index:02}.json")
}

fn digest(bytes: &[u8]) -> String {
    format!("{:x}", Sha256::digest(bytes))
}

fn put(zip: &mut ZipWriter<&mut File>, name: &str, data: &[u8]) -> Result<(), String> {
    let options = SimpleFileOptions::default().compression_method(CompressionMethod::Stored);
    zip.start_file(name, options).map_err(|_| WRITE_ERROR)?;
    zip.write_all(data).map_err(|_| WRITE_ERROR.into())
}

/// Finish and sync the ZIP before exposing it under the user-selected name.
/// A concurrent writer winning the same name must never be overwritten.
pub fn write(path: &Path, title: &str, revisions: &[String]) -> Result<(), String> {
    let manuscript = validate(title, revisions)?;
    let mut temp = tempfile::NamedTempFile::new_in(path.parent().ok_or(WRITE_ERROR)?)
        .map_err(|_| WRITE_ERROR)?;
    let mut zip = ZipWriter::new(temp.as_file_mut());
    let mut manifest = Manifest {
        format: "scriptoria".into(),
        version: 1,
        title: title.into(),
        revisions: revisions.len(),
        files: Vec::new(),
    };
    let mut add = |name: &str, data: &[u8]| {
        manifest.files.push(Entry {
            path: name.into(),
            sha256: digest(data),
        });
        put(&mut zip, name, data)
    };
    for (index, raw) in revisions.iter().enumerate() {
        add(&revision_path(index + 1), raw.as_bytes())?;
    }
    add(
        "project.json",
        revisions.last().ok_or(BAD_SCHEMA)?.as_bytes(),
    )?;
    add("manuscript.md", manuscript.as_bytes())?;
    for (name, data) in STATIC_FILES {
        add(name, data)?;
    }
    put(
        &mut zip,
        "manifest.json",
        &serde_json::to_vec_pretty(&manifest).map_err(|_| WRITE_ERROR)?,
    )?;
    zip.finish()
        .map_err(|_| WRITE_ERROR)?
        .sync_all()
        .map_err(|_| WRITE_ERROR)?;
    temp.persist_noclobber(path)
        .map_err(|err| match err.error.kind() {
            std::io::ErrorKind::AlreadyExists => "Ce fichier existe déjà. Choisissez un autre nom.",
            _ => WRITE_ERROR,
        })?;
    Ok(())
}

// ZIP readers may silently merge duplicate names. Check the original ZIP32
// record count and cap metadata before asking the library to build its index.
fn open(path: &Path) -> Result<ZipArchive<File>, String> {
    let meta = path.symlink_metadata().map_err(|_| INVALID)?;
    if !meta.is_file() || meta.len() > MAX_ARCHIVE {
        return Err(INVALID.into());
    }
    let mut file = File::open(path).map_err(|_| INVALID)?;
    let mut footer = [0; 22];
    let end = file.seek(SeekFrom::End(-22)).map_err(|_| INVALID)?;
    file.read_exact(&mut footer).map_err(|_| INVALID)?;
    let count = u16::from_le_bytes([footer[10], footer[11]]) as usize;
    let size = u32::from_le_bytes(footer[12..16].try_into().unwrap()) as u64;
    let start = u32::from_le_bytes(footer[16..20].try_into().unwrap()) as u64;
    if &footer[..8] != b"PK\x05\x06\0\0\0\0"
        || footer[20..] != [0, 0]
        || footer[8..10] != footer[10..12]
        || !(7..=6 + MAX_REVISIONS).contains(&count)
        || size > 4096
        || start + size != end
    {
        return Err(INVALID.into());
    }
    let mut zip = ZipArchive::new(file).map_err(|_| INVALID)?;
    if zip.len() != count || zip.offset() != 0 || zip.central_directory_start() != start {
        return Err(INVALID.into());
    }
    // Require contiguous ordinary files, no preamble, hidden data, descriptor,
    // extra fields, comments, directory links or overlapping payloads.
    let mut offset = 0;
    let mut central = start;
    let mut local_headers = Vec::new();
    for index in 0..count {
        let entry = zip.by_index(index).map_err(|_| INVALID)?;
        let name = entry.name_raw();
        if !entry.is_file()
            || entry.encrypted()
            || entry.compression() != CompressionMethod::Stored
            || entry.size() != entry.compressed_size()
            || entry.size() > 17 * MIB as u64
            || entry.header_start() != offset
            || entry.central_header_start() != central
            || entry.data_start() != offset + 30 + name.len() as u64
            || entry
                .unix_mode()
                .is_some_and(|mode| !matches!(mode & 0o170000, 0 | 0o100000))
        {
            return Err(INVALID.into());
        }
        local_headers.push((offset, name.to_owned()));
        offset = entry.data_start() + entry.size();
        central += 46 + name.len() as u64;
    }
    if offset != start || central != end {
        return Err(INVALID.into());
    }
    // Also reject local names that differ from the directory seen by ZipArchive.
    let mut file = zip.into_inner();
    for (offset, name) in local_headers {
        file.seek(SeekFrom::Start(offset + 26))
            .map_err(|_| INVALID)?;
        let mut bytes = vec![0; 4 + name.len()];
        file.read_exact(&mut bytes).map_err(|_| INVALID)?;
        if bytes[..4] != (name.len() as u32).to_le_bytes() || bytes[4..] != name {
            return Err(INVALID.into());
        }
    }
    ZipArchive::new(file).map_err(|_| INVALID.into())
}

fn bytes(zip: &mut ZipArchive<File>, name: &str, max: usize) -> Result<Vec<u8>, String> {
    let mut file = zip.by_name(name).map_err(|_| INVALID)?;
    if file.name_raw() != name.as_bytes() || file.size() > max as u64 {
        return Err(INVALID.into());
    }
    let mut data = Vec::with_capacity(file.size() as usize);
    file.by_ref()
        .take(max as u64 + 1)
        .read_to_end(&mut data)
        .map_err(|_| INVALID)?;
    if data.len() as u64 != file.size() {
        return Err(INVALID.into());
    }
    Ok(data)
}

/// Validate all snapshots, derived views and originals before returning any data.
pub fn read(path: &Path) -> Result<(String, Vec<String>), String> {
    let mut zip = open(path)?;
    let raw = bytes(&mut zip, "manifest.json", MAX_MANIFEST)?;
    let manifest: Manifest =
        object(std::str::from_utf8(&raw).map_err(|_| INVALID)?).map_err(|_| INVALID)?;
    if manifest.format != "scriptoria"
        || manifest.version != 1
        || !(1..=MAX_REVISIONS).contains(&manifest.revisions)
        || zip.len() != manifest.revisions + 6
        || manifest.files.len() + 1 != zip.len()
    {
        return Err(INVALID.into());
    }
    let mut files = manifest.files.into_iter();
    let mut get = |name: &str, limit: usize| {
        let entry = files.next().ok_or(INVALID)?;
        let data = bytes(&mut zip, name, limit)?;
        if entry.path != name || entry.sha256 != digest(&data) {
            return Err::<_, String>(INVALID.into());
        }
        Ok(data)
    };
    let mut revisions = Vec::new();
    for index in 1..=manifest.revisions {
        let data = get(&revision_path(index), MAX_DOCUMENT)?;
        revisions.push(String::from_utf8(data).map_err(|_| INVALID)?);
    }
    let manuscript = validate(&manifest.title, &revisions)?;
    if get("project.json", MAX_DOCUMENT)? != revisions.last().ok_or(INVALID)?.as_bytes()
        || get("manuscript.md", 17 * MIB)? != manuscript.as_bytes()
    {
        return Err(INVALID.into());
    }
    for (name, data) in STATIC_FILES {
        if get(name, data.len())? != data {
            return Err(INVALID.into());
        }
    }
    Ok((manifest.title, revisions))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{json, Value};
    use std::fs;

    const TITLE: &str = "L’île d’Élodie 🌊";

    fn project() -> Value {
        let scenes: Vec<_> = (1..=7)
            .map(|chapter| {
                json!({
                    "chapter": chapter, "id": chapter.to_string(),
                    "title": "Le phare", "text": "À marée basse.\n\n海辺"
                })
            })
            .collect();
        json!({"version":1,"scenes":scenes,"active":"3","guarded":true,
            "notes":[{"scene":"2","body":"Écume, été 🌙"}]})
    }

    fn fixture() -> (tempfile::TempDir, std::path::PathBuf) {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("Côte 漢字.scriptoria");
        write(&path, TITLE, &[project().to_string()]).unwrap();
        (dir, path)
    }

    #[test]
    fn unicode_history_and_readable_files_roundtrip() {
        let dir = tempfile::tempdir().unwrap();
        for count in [1, 10] {
            let path = dir.path().join(format!("{count}.scriptoria"));
            let documents: Vec<_> = (1..=count)
                .map(|i| {
                    let mut p = project();
                    p["scenes"][0]["text"] = json!(format!("Écriture {i}"));
                    serde_json::to_string_pretty(&p).unwrap()
                })
                .collect();
            write(&path, TITLE, &documents).unwrap();
            assert_eq!(read(&path).unwrap(), (TITLE.into(), documents));
            let mut zip = ZipArchive::new(File::open(path).unwrap()).unwrap();
            let markdown =
                String::from_utf8(bytes(&mut zip, "manuscript.md", MIB).unwrap()).unwrap();
            assert!(markdown.starts_with(&format!("# {TITLE}\n")));
            assert!(markdown.contains(&format!("Écriture {count}")));
            assert!(markdown.contains("### Le phare\n\nÀ marée basse.\n\n海辺"));
            assert!(markdown.contains("## Chapitre 7 — L’autre rive"));
            assert_eq!(
                bytes(&mut zip, "universe.md", MIB).unwrap(),
                UNIVERSE.as_bytes()
            );
        }
    }

    #[test]
    fn rejected_writes_leave_no_temp_files_and_never_replace_a_destination() {
        let (dir, path) = fixture();
        let before = fs::read(&path).unwrap();
        assert!(write(&path, "Autre", &[project().to_string()]).is_err());
        assert_eq!(fs::read(&path).unwrap(), before);
        let other = dir.path().join("autre.scriptoria");
        assert!(write(&other, TITLE, &[]).is_err());
        assert!(write(&other, TITLE, &vec![project().to_string(); 11]).is_err());
        assert!(write(&other, TITLE, &["{}".into(), project().to_string()]).is_err());
        for title in ["", "\n", "avec\tcontrôle", " fin", &"é".repeat(161)] {
            assert!(write(&other, title, &[project().to_string()]).is_err());
        }
        let mut raw = project().to_string();
        raw.push_str(&" ".repeat(MAX_DOCUMENT - raw.len()));
        validate_document(&raw).unwrap();
        raw.push(' ');
        assert!(write(&other, TITLE, &[raw]).is_err());
        assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 1);
    }

    #[test]
    fn rejects_broken_links_and_incompatible_schema() {
        for (field, val) in [
            ("/version", json!(2)),
            ("/guarded", json!(0)),
            ("/active", json!("absent")),
            ("/scenes/2/id", json!("")),
            ("/scenes/3/id", json!("1")),
            ("/scenes/3/text", json!(null)),
            ("/scenes/3/title", json!([])),
            ("/scenes/1/chapter", json!(3)),
            ("/scenes/4/chapter", json!(1.5)),
            ("/scenes/4/chapter", json!(3)),
            ("/scenes/6/chapter", json!(8)),
            ("/notes/0/scene", json!("absent")),
            ("/notes/0/body", json!(true)),
        ] {
            let mut data = project();
            *data.pointer_mut(field).unwrap() = val;
            assert!(validate_document(&data.to_string()).is_err(), "{field}");
        }
    }

    #[test]
    fn rejects_positional_json_at_every_level() {
        let mut data = project();
        data["notes"] = json!([["4", "B"]]);
        assert!(validate_document(&data.to_string()).is_err());
        data["notes"] = json!([]);
        data["scenes"][0] = json!(["1", 1, "A", "B"]);
        assert!(validate_document(&data.to_string()).is_err());
        let positional = json!([1, project()["scenes"], "4", [], true]);
        assert!(validate_document(&positional.to_string()).is_err());
        assert!(object::<Manifest>(r#"["scriptoria",1,"T",1,[]]"#).is_err());
        assert!(object::<Manifest>(
            r#"{"format":"scriptoria","version":1,"title":"T","revisions":1,"files":[["a","b"]]}"#
        )
        .is_err());
    }

    // Repack with valid ZIP CRCs to exercise integrity checks above the container level.
    fn alter(path: &Path, change: impl FnOnce(&mut Manifest, &mut Vec<Vec<u8>>)) {
        let mut source = open(path).unwrap();
        let mut manifest: Manifest =
            serde_json::from_slice(&bytes(&mut source, "manifest.json", MAX_MANIFEST).unwrap())
                .unwrap();
        let mut contents: Vec<_> = manifest
            .files
            .iter()
            .map(|f| bytes(&mut source, &f.path, MIB).unwrap())
            .collect();
        drop(source);
        change(&mut manifest, &mut contents);
        let mut file = File::create(path).unwrap();
        let mut zip = ZipWriter::new(&mut file);
        for (entry, body) in manifest.files.iter().zip(contents) {
            put(&mut zip, &entry.path, &body).unwrap();
        }
        put(
            &mut zip,
            "manifest.json",
            &serde_json::to_vec(&manifest).unwrap(),
        )
        .unwrap();
        zip.finish().unwrap();
    }

    #[test]
    fn rejects_changed_payloads_even_if_attacker_recomputes_hashes() {
        for i in 0..6 {
            let (_dir, path) = fixture();
            alter(&path, |manifest, contents| {
                contents[i][0] ^= 1;
                manifest.files[i].sha256 = digest(&contents[i]);
            });
            assert!(read(&path).is_err(), "file {i}");
        }
    }

    #[test]
    fn rejects_checksum_version_and_path_mismatches() {
        for i in 0..3 {
            let (dir, path) = fixture();
            alter(&path, |manifest, _| match i {
                0 => manifest.files[0].sha256 = "0".repeat(64),
                1 => manifest.version = 2,
                _ => manifest.files[0].path = "../projet.json".into(),
            });
            assert!(read(&path).is_err());
            assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 1);
        }
    }

    #[test]
    fn rejects_duplicates_local_name_mismatch_and_truncation() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("deux.scriptoria");
        write(
            &path,
            TITLE,
            &[project().to_string(), project().to_string()],
        )
        .unwrap();
        let original = fs::read(&path).unwrap();
        let name = b"revisions/01.json";
        let positions: Vec<_> = original
            .windows(name.len())
            .enumerate()
            .filter_map(|(i, s)| (s == name).then_some(i))
            .collect();
        // Keep the manifest intact while duplicating a central and local name.
        let first = positions[0];
        let last = *positions.last().unwrap();
        let mut duplicate = original.clone();
        for i in [first, last] {
            duplicate[i..i + name.len()].copy_from_slice(b"revisions/02.json");
        }
        fs::write(&path, duplicate).unwrap();
        assert!(read(&path).is_err());
        let mut local = original.clone();
        local[first..first + 3].copy_from_slice(b"../");
        fs::write(&path, local).unwrap();
        assert!(read(&path).is_err());
        fs::write(&path, &original[..original.len() - 1]).unwrap();
        assert!(read(&path).is_err());
        File::create(&path)
            .unwrap()
            .set_len(MAX_ARCHIVE + 1)
            .unwrap();
        assert!(read(&path).is_err());
    }
}
