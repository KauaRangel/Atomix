use std::env;
use tauri::WebviewUrl;

/// URL da interface web do Atomix.
/// Dev: http://localhost:3000
/// Release: ATOMIX_WEB_URL ou http://127.0.0.1:3000
fn web_url() -> String {
  if let Ok(url) = env::var("ATOMIX_WEB_URL") {
    let trimmed = url.trim().trim_end_matches('/').to_string();
    if !trimmed.is_empty() {
      return trimmed;
    }
  }
  if cfg!(debug_assertions) {
    "http://localhost:3000".to_string()
  } else {
    "http://127.0.0.1:3000".to_string()
  }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  tauri::Builder::default()
    .setup(|app| {
      let raw = web_url();
      let parsed = raw
        .parse()
        .map_err(|error| format!("ATOMIX_WEB_URL inválida ({raw}): {error}"))?;

      tauri::WebviewWindowBuilder::new(app, "main", WebviewUrl::External(parsed))
        .title("Atomix")
        .inner_size(1280.0, 800.0)
        .min_inner_size(960.0, 600.0)
        .resizable(true)
        .fullscreen(false)
        .center()
        .focused(true)
        .build()
        .map_err(|error| format!("Não foi possível abrir a janela Atomix ({raw}): {error}"))?;

      Ok(())
    })
    .run(tauri::generate_context!())
    .expect("erro ao iniciar o Atomix Desktop");
}
