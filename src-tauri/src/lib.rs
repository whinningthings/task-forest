use tauri::Manager;

#[cfg(unix)]
use std::io::Read;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  tauri::Builder::default()
    .setup(|app| {
      if cfg!(debug_assertions) {
        app.handle().plugin(
          tauri_plugin_log::Builder::default()
            .level(log::LevelFilter::Info)
            .build(),
        )?;
      }

      let conn = db::init_db(&app.handle()).expect("Failed to initialize database");
      app.manage(commands::DbState(std::sync::Mutex::new(conn)));

      // Start Signal Listener Thread (Unix only — see start_signal_listener below)
      #[cfg(unix)]
      start_signal_listener(app.handle().clone());

      Ok(())
    })
    .invoke_handler(tauri::generate_handler![
      commands::get_tasks,
      commands::create_task,
      commands::open_path,
      commands::toggle_widget,
      commands::send_signal_reminder,
      commands::get_task_details,
      commands::add_subtask,
      commands::toggle_subtask,
      commands::add_note,
      commands::add_file_link,
      commands::update_task_status,
      commands::update_task,
      commands::delete_task,
      commands::clear_completed,
      commands::search_tasks,
      commands::get_categories,
      commands::create_category,
      commands::update_category,
      commands::delete_category,
      commands::update_task_category,
      commands::set_task_urgent,
      commands::get_tags,
      commands::create_tag,
      commands::update_tag,
      commands::delete_tag
    ])
    .run(tauri::generate_context!())
    .expect("error while building tauri application");
}

// Signal daemon listener — Unix sockets don't exist on Windows, so this
// entire feature is compiled only on macOS/Linux. The app works fully
// without it; the /add-by-Signal integration is simply unavailable there.
#[cfg(unix)]
fn start_signal_listener(app_handle: tauri::AppHandle) {
  std::thread::spawn(move || {
    loop {
      log::info!("Attempting to connect to Signal socket...");
      if let Ok(mut stream) = std::os::unix::net::UnixStream::connect("/tmp/signal-cli.sock") {
        log::info!("Connected to Signal socket! Listening for messages...");
        let mut buffer = [0u8; 8192];
        loop {
          match stream.read(&mut buffer) {
            Ok(0) => {
              log::warn!("Signal socket connection closed.");
              break;
            }
            Ok(n) => {
              let msg = String::from_utf8_lossy(&buffer[..n]);
              log::info!("Socket received: {}", msg);

              if msg.contains("receiveMessage") {
                log::info!("Detected a new message!");
                if msg.contains("/add") {
                  log::info!("Detected '/add' command!");

                  if let Some(pos) = msg.find("\"message\":\"") {
                    let start = pos + 11;
                    let rest = &msg[start..];
                    if let Some(end) = rest.find('"') {
                      let task_title = &rest[..end];
                      log::info!("Extracted task title: {}", task_title);

                      let state = app_handle.state::<commands::DbState>();
                      let result = commands::create_task_internal(
                        &state,
                        task_title.to_string(),
                        None,
                        None,
                        "To Do".to_string(),
                        None,
                        None,
                        false
                      );

                      match result {
                        Ok(id) => log::info!("Successfully added task to DB: {}", id),
                        Err(e) => log::error!("Failed to add task to DB: {}", e),
                      }
                    }
                  }
                }
              }
            }
            Err(e) => {
              log::error!("Socket read error: {}", e);
              break;
            }
          }
        }
      } else {
        log::error!("Could not connect to /tmp/signal-cli.sock. Is the daemon running?");
      }
      std::thread::sleep(std::time::Duration::from_secs(5));
    }
  });
}

mod db;
mod commands;
