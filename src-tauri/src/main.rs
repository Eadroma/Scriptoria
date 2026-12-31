#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod workspace;

use std::sync::{Arc, Mutex};
use tauri::{Manager, State};
use workspace::Workspace;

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
async fn load_workspace(state: State<'_, Session>) -> Result<Option<String>, String> {
    on_disk(state, Workspace::load).await
}

#[tauri::command]
async fn save_workspace(state: State<'_, Session>, data: String) -> Result<(), String> {
    on_disk(state, move |workspace| workspace.save(&data)).await
}

fn main() {
    tauri::Builder::default()
        .setup(|app| {
            let path = app.path().app_local_data_dir()?.join("workspace.sqlite3");
            app.manage(Arc::new(Mutex::new(Workspace::new(path))));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![load_workspace, save_workspace])
        .run(tauri::generate_context!())
        .expect("Impossible de lancer Scriptoria");
}
