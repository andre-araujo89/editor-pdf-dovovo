// Evita abrir uma janela de console junto com o app no Windows.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    editor_pdf_lib::run()
}
