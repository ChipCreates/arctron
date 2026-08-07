#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_store::Builder::new().build())
        .plugin(tauri_plugin_opener::init())
        // WebviewWindow::close() (used by the old quit()) only closes the
        // window/webview — on Android that doesn't reliably terminate the
        // app the way a "Quit" button implies. plugin-process's exit()
        // calls std::process::exit directly, which actually ends the
        // process on every platform Tauri targets.
        .plugin(tauri_plugin_process::init());

    // tauri-plugin-haptics is only a dependency on android/ios (Cargo.toml)
    // — desktop targets have no vibration hardware to abstract.
    #[cfg(any(target_os = "android", target_os = "ios"))]
    let builder = builder.plugin(tauri_plugin_haptics::init());

    builder
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
