use rusqlite::{params, Connection, Result};
use chrono::Local;
use std::fs;
use std::path::PathBuf;
use tauri::{AppHandle, Manager};

pub fn init_db(app: &AppHandle) -> Result<Connection> {
    let app_dir = app.path().app_data_dir().expect("Could not find app data directory");
    fs::create_dir_all(&app_dir).expect("Could not create app data directory");

    // One-time migration: the app data directory changed when the app was
    // renamed. If this fresh directory has no database yet, look for one left
    // behind by an earlier version in a sibling data directory and copy it over,
    // so every task, note and tag survives the rename. The old copy is left
    // untouched as a backup. (We deliberately don't hardcode the old folder
    // name — we simply look for any sibling that contains a tide_task.db.)
    if !app_dir.join("tide_task.db").exists() {
        if let Some(parent) = app_dir.parent() {
            if let Ok(entries) = fs::read_dir(parent) {
                let mut legacy: Option<std::path::PathBuf> = None;
                let mut legacy_time = None;
                for entry in entries.flatten() {
                    let dir = entry.path();
                    if dir == app_dir {
                        continue;
                    }
                    let candidate = dir.join("tide_task.db");
                    if candidate.exists() {
                        let modified = fs::metadata(&candidate)
                            .and_then(|m| m.modified())
                            .ok();
                        if legacy.is_none() || modified > legacy_time {
                            legacy = Some(dir);
                            legacy_time = modified;
                        }
                    }
                }
                if let Some(legacy_dir) = legacy {
                    let legacy_db = legacy_dir.join("tide_task.db");
                    let _ = fs::copy(&legacy_db, app_dir.join("tide_task.db"));
                    for suffix in ["-wal", "-shm"] {
                        let sidecar = legacy_dir.join(format!("tide_task.db{}", suffix));
                        if sidecar.exists() {
                            let _ = fs::copy(&sidecar, app_dir.join(format!("tide_task.db{}", suffix)));
                        }
                    }
                    log::info!("Migrated legacy database into {:?}", app_dir);
                }
            }
        }
    }

    let db_path = app_dir.join("tide_task.db");
    
    let conn = Connection::open(db_path)?;

    conn.execute(
        "CREATE TABLE IF NOT EXISTS categories (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL UNIQUE,
            color TEXT
        )",
        [],
    )?;

    conn.execute(
        "CREATE TABLE IF NOT EXISTS tasks (
            id TEXT PRIMARY KEY,
            title TEXT NOT NULL,
            description TEXT,
            deadline DATETIME,
            status TEXT NOT NULL,
            created_at DATETIME NOT NULL,
            updated_at DATETIME NOT NULL,
            category_id INTEGER,
            recurrence TEXT,
            FOREIGN KEY(category_id) REFERENCES categories(id)
        )",
        [],
    )?;

    // Migration: Ensure newer columns exist for older databases
    let _ = conn.execute("ALTER TABLE tasks ADD COLUMN recurrence TEXT", []);
    let _ = conn.execute("ALTER TABLE tasks ADD COLUMN completed_at TEXT", []);
    let _ = conn.execute("ALTER TABLE tasks ADD COLUMN urgent INTEGER DEFAULT 0", []);

    // Backfill: stamp completion time for tasks completed before the column existed
    let _ = conn.execute("UPDATE tasks SET completed_at = updated_at WHERE status = 'Done' AND completed_at IS NULL", []);

    // Backfill: give recurring tasks without a deadline a real due date, in
    // LOCAL time (UTC math once put a daily task two local days ahead).
    // Daily tasks are due TODAY; longer cycles start their first cycle today.
    let _ = conn.execute("UPDATE tasks SET deadline = date('now', 'localtime') WHERE recurrence = 'Daily' AND deadline IS NULL", []);
    let _ = conn.execute("UPDATE tasks SET deadline = date('now', 'localtime', '+7 day') WHERE recurrence = 'Weekly' AND deadline IS NULL", []);
    let _ = conn.execute("UPDATE tasks SET deadline = date('now', 'localtime', '+30 day') WHERE recurrence = 'Monthly' AND deadline IS NULL", []);
    let _ = conn.execute("UPDATE tasks SET deadline = date('now', 'localtime', '+365 day') WHERE recurrence = 'Yearly' AND deadline IS NULL", []);

    // Corrective pass: an uncompleted DAILY task is always due today (local).
    // If an old seed left its deadline in the future, pull it back — unless it
    // was freshly planted by a completion earlier today (that copy is due
    // tomorrow and must be left alone).
    let local_today = Local::now().date_naive();
    let today_str = local_today.format("%Y-%m-%d").to_string();
    let daily = conn.prepare(
        "SELECT id, deadline, created_at FROM tasks WHERE recurrence = 'Daily' AND status != 'Done'"
    ).and_then(|mut stmt| {
        stmt.query_map([], |row| {
            Ok((row.get::<_, String>(0)?, row.get::<_, Option<String>>(1)?, row.get::<_, String>(2)?))
        }).and_then(|rows| rows.collect::<Result<Vec<_>, _>>())
    });
    if let Ok(rows) = daily {
        for (id, deadline, created_at) in rows {
            if let Some(dl) = deadline {
                if let Some(ten) = dl.get(..10) {
                    if let Ok(due) = chrono::NaiveDate::parse_from_str(ten, "%Y-%m-%d") {
                        let created_local = chrono::DateTime::parse_from_rfc3339(&created_at)
                            .map(|dt| dt.with_timezone(&Local).date_naive())
                            .unwrap_or(local_today);
                        if due > local_today && created_local < local_today {
                            let _ = conn.execute(
                                "UPDATE tasks SET deadline = ?1 WHERE id = ?2",
                                params![today_str, id],
                            );
                        }
                    }
                }
            }
        }
    }

    conn.execute(
        "CREATE TABLE IF NOT EXISTS subtasks (
            id TEXT PRIMARY KEY,
            task_id TEXT NOT NULL,
            title TEXT NOT NULL,
            is_completed BOOLEAN NOT NULL DEFAULT 0,
            FOREIGN KEY(task_id) REFERENCES tasks(id) ON DELETE CASCADE
        )",
        [],
    )?;

    conn.execute(
        "CREATE TABLE IF NOT EXISTS tags (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL UNIQUE
        )",
        [],
    )?;

    conn.execute(
        "CREATE TABLE IF NOT EXISTS task_tags (
            task_id TEXT NOT NULL,
            tag_id INTEGER NOT NULL,
            PRIMARY KEY(task_id, tag_id),
            FOREIGN KEY(task_id) REFERENCES tasks(id) ON DELETE CASCADE,
            FOREIGN KEY(tag_id) REFERENCES tags(id) ON DELETE CASCADE
        )",
        [],
    )?;

    conn.execute(
        "CREATE TABLE IF NOT EXISTS notes (
            id TEXT PRIMARY KEY,
            task_id TEXT NOT NULL,
            content TEXT NOT NULL,
            timestamp DATETIME NOT NULL,
            FOREIGN KEY(task_id) REFERENCES tasks(id) ON DELETE CASCADE
        )",
        [],
    )?;

    conn.execute(
        "CREATE TABLE IF NOT EXISTS file_links (
            id TEXT PRIMARY KEY,
            task_id TEXT NOT NULL,
            path TEXT NOT NULL,
            label TEXT,
            FOREIGN KEY(task_id) REFERENCES tasks(id) ON DELETE CASCADE
        )",
        [],
    )?;

    Ok(conn)
}
