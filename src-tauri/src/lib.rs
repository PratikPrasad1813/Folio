#[cfg(desktop)]
mod oauth;
#[cfg(desktop)]
mod ondevice;
mod secrets;

#[cfg(desktop)]
use std::time::Duration;
#[cfg(desktop)]
use tauri::{Emitter, Manager};

/// How long Folio is given to shut down cleanly after its window has closed.
///
/// When the last window closes, the SQL plugin closes the local database
/// before the program ends. On some computers (typically with real-time
/// antivirus scanning of the database files, such as McAfee) that wait can
/// last forever, which leaves an invisible Folio process behind: the taskbar
/// icon and Alt + Tab show nothing, a second launch cannot reach it, and the
/// uninstaller reports that Folio is still running. After this many seconds
/// Folio ends itself. Every change is already saved, because the local
/// database commits each change as it happens.
#[cfg(desktop)]
const SHUTDOWN_GRACE_SECONDS: u64 = 6;

/// Gives the person a working Folio window: brings the existing one to the
/// front, or opens a fresh one when none exists (for example when an earlier
/// copy of Folio is still shutting down). Returns true when a new window had
/// to be created.
#[cfg(desktop)]
fn bring_up_main_window(app: &tauri::AppHandle) -> bool {
  let mut created = false;

  if app.get_webview_window("main").is_none() {
    let config = app
      .config()
      .app
      .windows
      .iter()
      .find(|window| window.label == "main")
      .or_else(|| app.config().app.windows.first());

    if let Some(config) = config
      && let Ok(builder) = tauri::WebviewWindowBuilder::from_config(app, config)
    {
      created = builder.build().is_ok();
    }
  }

  if let Some(window) = app.get_webview_window("main") {
    let _ = window.show();
    let _ = window.unminimize();
    let _ = window.set_focus();
  }

  created
}

/// Ends the program a few seconds after the main window is gone, unless the
/// person has opened Folio again in the meantime. See SHUTDOWN_GRACE_SECONDS.
#[cfg(desktop)]
fn start_exit_watchdog(app: tauri::AppHandle) {
  let _ = std::thread::Builder::new()
    .name("folio-exit-watchdog".into())
    .spawn(move || {
      std::thread::sleep(Duration::from_secs(SHUTDOWN_GRACE_SECONDS));
      if app.get_webview_window("main").is_none() {
        // The on-device AI engine is a separate program: close it too, so it does not keep using memory.
        ondevice::shutdown_app(&app);
        std::process::exit(0);
      }
    });
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  let mut builder = tauri::Builder::default();
  #[cfg(desktop)]
  {
    builder = builder.plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
      // This callback runs inside the window system's message handler, so the
      // real work happens on its own thread and never blocks that handler.
      let app = app.clone();
      let deep_link = args.into_iter().find(|arg| arg.starts_with("folio://"));
      let _ = std::thread::Builder::new()
        .name("folio-second-launch".into())
        .spawn(move || {
          let created = bring_up_main_window(&app);

          if let Some(url) = deep_link {
            if created {
              // A brand-new window needs a moment before it can hear events.
              // (Sign-in also checks for its code every two seconds, so
              // nothing is lost if this is missed.)
              std::thread::sleep(Duration::from_secs(3));
            }
            let _ = app.emit("deep-link://new-url", vec![url]);
          }
        });
    }));

    builder = builder.on_window_event(|window, event| {
      if let tauri::WindowEvent::Destroyed = event
        && window.label() == "main"
      {
        start_exit_watchdog(window.app_handle().clone());
      }
    });
  }

  let builder = builder
    .plugin(tauri_plugin_deep_link::init())
    .plugin(tauri_plugin_opener::init())
    // Local-first storage: the SQLite workspace mirror (folio.db) that powers
    // the offline-capable desktop data layer and the background sync engine.
    .plugin(tauri_plugin_sql::Builder::default().build())
    // Folio AI for a local user: direct requests to the chosen provider, with
    // the key kept in this computer's password store.
    .plugin(tauri_plugin_http::init());

  // Folio AI on this computer (the on-device models) is for desktop computers only.
  #[cfg(desktop)]
  let builder = builder
    .manage(ondevice::OnDeviceState::default())
    .manage(oauth::OAuthState::default())
    .invoke_handler(tauri::generate_handler![
    secrets::ai_secret_set,
    secrets::ai_secret_get,
    secrets::ai_secret_delete,
    oauth::google_loopback_start,
    oauth::google_loopback_wait,
    ondevice::ondevice_status,
    ondevice::ondevice_install,
    ondevice::ondevice_progress,
    ondevice::ondevice_cancel,
    ondevice::ondevice_remove,
    ondevice::ondevice_start,
    ondevice::ondevice_stop,
    ondevice::ondevice_pdf_text
  ]);
  #[cfg(not(desktop))]
  let builder = builder.invoke_handler(tauri::generate_handler![
    secrets::ai_secret_set,
    secrets::ai_secret_get,
    secrets::ai_secret_delete
  ]);

  builder
    .setup(|app| {
      #[cfg(all(debug_assertions, any(target_os = "linux", target_os = "windows")))]
      {
        use tauri_plugin_deep_link::DeepLinkExt;
        app.deep_link().register_all()?;
      }
      if cfg!(debug_assertions) {
        app.handle().plugin(
          tauri_plugin_log::Builder::default()
            .level(log::LevelFilter::Info)
            .build(),
        )?;
      }
      Ok(())
    })
    .build(tauri::generate_context!())
    .expect("error while building tauri application")
    .run(|app, event| {
      // Closing Folio also closes the on-device AI engine.
      #[cfg(desktop)]
      if let tauri::RunEvent::Exit = event {
        ondevice::shutdown_app(app);
      }
      #[cfg(not(desktop))]
      let _ = (app, event);
    });
}
