#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod archive;
mod workspace;

use std::path::Path;
use std::sync::{Arc, Mutex};
use tauri::{Manager, State, WebviewWindow};
use workspace::{Project, Workspace};

type Session = Arc<Mutex<Workspace>>;

// Never block the window's event loop on a disk write or SQLite lock.
async fn on_disk<T: Send + 'static>(
    state: State<'_, Session>,
    operation: impl FnOnce(&mut Workspace) -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    let session = Arc::clone(state.inner());
    tauri::async_runtime::spawn_blocking(move || {
        let mut workspace = session
            .lock()
            .map_err(|_| "Session indisponible. Relancez Scriptoria.")?;
        operation(&mut workspace)
    })
    .await
    .map_err(|_| "Traitement interrompu. Veuillez réessayer.".to_owned())?
}

#[tauri::command]
async fn list_projects(state: State<'_, Session>) -> Result<Vec<Project>, String> {
    on_disk(state, |workspace| workspace.list()).await
}

#[tauri::command]
async fn create_project(state: State<'_, Session>, title: String) -> Result<Project, String> {
    on_disk(state, move |workspace| workspace.create(&title)).await
}

#[tauri::command]
async fn load_workspace(
    state: State<'_, Session>,
    project_id: String,
) -> Result<Option<String>, String> {
    on_disk(state, move |workspace| workspace.load(&project_id)).await
}

#[tauri::command]
async fn save_workspace(
    state: State<'_, Session>,
    project_id: String,
    data: String,
) -> Result<(), String> {
    on_disk(state, move |workspace| workspace.save(&project_id, &data)).await
}

fn archive_dialog(window: &WebviewWindow) -> rfd::AsyncFileDialog {
    rfd::AsyncFileDialog::new()
        .set_parent(window)
        .add_filter("Projet Scriptoria", &["scriptoria"])
}

// Selecting a file never gives the webview access to the filesystem.
// Keep the exact path confirmed by the native chooser, and never silently change its extension.
fn check_extension(path: &Path) -> Result<(), String> {
    if path
        .extension()
        .is_some_and(|ext| ext.eq_ignore_ascii_case("scriptoria"))
    {
        Ok(())
    } else {
        Err("Choisissez un fichier portant l’extension .scriptoria.".into())
    }
}

#[tauri::command]
async fn export_project(
    state: State<'_, Session>,
    window: WebviewWindow,
    project_id: String,
    data: String,
) -> Result<bool, String> {
    let Some(file) = archive_dialog(&window)
        .set_title("Exporter le projet")
        .set_file_name("Projet.scriptoria")
        .save_file()
        .await
    else {
        return Ok(false);
    };
    check_extension(file.path())?;
    on_disk(state, move |workspace| {
        workspace.export(&project_id, &data, file.path())?;
        Ok(true)
    })
    .await
}

#[tauri::command]
async fn import_project(
    state: State<'_, Session>,
    window: WebviewWindow,
) -> Result<Option<Project>, String> {
    let Some(file) = archive_dialog(&window)
        .set_title("Importer une copie du projet")
        .pick_file()
        .await
    else {
        return Ok(None);
    };
    check_extension(file.path())?;
    on_disk(state, move |workspace| {
        workspace.import(file.path()).map(Some)
    })
    .await
}

fn main() {
    tauri::Builder::default()
        .setup(|app| {
            let path = app.path().app_local_data_dir()?.join("workspace.sqlite3");
            app.manage(Arc::new(Mutex::new(Workspace::new(path))));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            list_projects,
            create_project,
            load_workspace,
            save_workspace,
            export_project,
            import_project
        ])
        .run(tauri::generate_context!())
        .expect("Impossible de lancer Scriptoria");
}
