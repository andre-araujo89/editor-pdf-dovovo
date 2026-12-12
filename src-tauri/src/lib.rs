use std::path::PathBuf;
use std::sync::Mutex;
#[cfg(any(target_os = "macos", target_os = "ios"))]
use tauri::{Emitter, Manager};

/// PDFs recebidos ao abrir o app (por exemplo, com dois cliques num arquivo).
#[derive(Default)]
struct ArquivosIniciais(Mutex<Vec<String>>);

fn pdfs_dos_argumentos(args: impl Iterator<Item = String>) -> Vec<String> {
    args.filter(|a| a.to_lowercase().ends_with(".pdf"))
        .filter_map(|a| {
            let p = PathBuf::from(&a);
            p.is_file().then(|| p.canonicalize().unwrap_or(p).to_string_lossy().into_owned())
        })
        .collect()
}

/// Entrega ao app (uma vez) os arquivos com que ele foi aberto.
#[tauri::command]
fn arquivos_iniciais(estado: tauri::State<ArquivosIniciais>) -> Vec<String> {
    std::mem::take(&mut *estado.0.lock().unwrap())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .manage(ArquivosIniciais(Mutex::new(pdfs_dos_argumentos(std::env::args().skip(1)))))
        .invoke_handler(tauri::generate_handler![arquivos_iniciais])
        .build(tauri::generate_context!())
        .expect("erro ao iniciar o Editor de PDF");

    app.run(|_handle, _evento| {
        // No macOS, os arquivos abertos pelo Finder chegam como evento.
        #[cfg(any(target_os = "macos", target_os = "ios"))]
        if let tauri::RunEvent::Opened { urls } = _evento {
            let caminhos: Vec<String> = urls
                .into_iter()
                .filter_map(|u| u.to_file_path().ok())
                .map(|p| p.to_string_lossy().into_owned())
                .collect();
            if let Some(estado) = _handle.try_state::<ArquivosIniciais>() {
                estado.0.lock().unwrap().extend(caminhos.clone());
            }
            let _ = _handle.emit("abrir-arquivos", caminhos);
        }
    });
}
