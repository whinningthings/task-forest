use tauri::{AppHandle, Runtime};
use rusqlite::{params, Connection};
use std::sync::Mutex;
use serde::{Serialize, Deserialize};
use uuid::Uuid;
use chrono::{Local, Utc, DateTime, Duration};
use std::process::Command;
#[cfg(unix)]
use std::os::unix::net::UnixStream;
#[cfg(unix)]
use std::io::Write;

pub struct DbState(pub Mutex<Connection>);

#[derive(Serialize, Deserialize)]
pub struct Category {
    pub id: i32,
    pub name: String,
    pub color: Option<String>,
}

#[derive(Serialize, Deserialize)]
pub struct Tag {
    pub id: i32,
    pub name: String,
}

#[derive(Serialize, Deserialize)]
pub struct Task {
    pub id: String,
    pub title: String,
    pub description: Option<String>,
    pub deadline: Option<String>,
    pub status: String,
    pub created_at: String,
    pub updated_at: String,
    pub category_id: Option<i32>,
    pub category_name: Option<String>,
    pub tags: Vec<String>,
    pub recurrence: Option<String>,
    pub subtasks: Vec<Subtask>,
    pub completed_at: Option<String>,
    pub urgent: bool,
}

#[derive(Serialize, Deserialize)]
pub struct Subtask {
    pub id: String,
    pub title: String,
    pub is_completed: bool,
}

#[derive(Serialize, Deserialize)]
pub struct Note {
    pub id: String,
    pub content: String,
    pub timestamp: String,
}

#[derive(Serialize, Deserialize)]
pub struct FileLink {
    pub id: String,
    pub path: String,
    pub label: Option<String>,
}

#[derive(Serialize, Deserialize)]
pub struct TaskDetails {
    pub task: Task,
    pub subtasks: Vec<Subtask>,
    pub notes: Vec<Note>,
    pub links: Vec<FileLink>,
}

#[cfg(unix)]
#[derive(Serialize, Deserialize)]
struct JsonRpcRequest {
    jsonrpc: String,
    method: String,
    params: serde_json::Value,
    id: u64,
}

#[tauri::command]
pub fn get_tasks(state: tauri::State<'_, DbState>) -> Result<Vec<Task>, String> {
    let conn = state.0.lock().unwrap();
    let mut stmt = conn
        .prepare("SELECT t.id, t.title, t.description, t.deadline, t.status, t.created_at, t.updated_at, t.category_id, c.name, t.recurrence, t.completed_at, t.urgent 
                 FROM tasks t 
                 LEFT JOIN categories c ON t.category_id = c.id 
                 ORDER BY t.created_at DESC")
        .map_err(|e| e.to_string())?;
    
    let tasks_raw = stmt.query_map([], |row| {
        Ok((
            row.get::<_, String>(0)?,
            row.get::<_, String>(1)?,
            row.get::<_, Option<String>>(2)?,
            row.get::<_, Option<String>>(3)?,
            row.get::<_, String>(4)?,
            row.get::<_, String>(5)?,
            row.get::<_, String>(6)?,
            row.get::<_, Option<i32>>(7)?,
            row.get::<_, Option<String>>(8)?,
            row.get::<_, Option<String>>(9)?,
            row.get::<_, Option<String>>(10)?,
            row.get::<_, bool>(11)?,
        ))
    }).map_err(|e| e.to_string())?;

    let mut tasks = Vec::new();
    for res in tasks_raw {
        let (id, title, desc, dead, stat, created, updated, cat_id, cat_name, rec, comp, urg) = res.map_err(|e| e.to_string())?;
        
        let mut tag_stmt = conn.prepare("SELECT t.name FROM tags t JOIN task_tags tt ON t.id = tt.tag_id WHERE tt.task_id = ?1").map_err(|e| e.to_string())?;
        let tags = tag_stmt.query_map(params![id], |row| row.get(0)).map_err(|e| e.to_string())?.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())?;
        
        let mut subtask_stmt = conn.prepare("SELECT id, title, is_completed FROM subtasks WHERE task_id = ?1 ORDER BY rowid").map_err(|e| e.to_string())?;
        let subtasks = subtask_stmt.query_map(params![id], |row| {
            Ok(Subtask { id: row.get(0)?, title: row.get(1)?, is_completed: row.get(2)? })
        }).map_err(|e| e.to_string())?.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())?;
        
        tasks.push(Task {
            id, title, description: desc, deadline: dead, status: stat, created_at: created, updated_at: updated, category_id: cat_id, category_name: cat_name, tags, recurrence: rec, subtasks, completed_at: comp, urgent: urg,
        });
    }
    
    Ok(tasks)
}

pub fn create_task_internal(state: &DbState, title: String, description: Option<String>, deadline: Option<String>, status: String, category_id: Option<i32>, recurrence: Option<String>, urgent: bool) -> Result<String, String> {
    let conn = state.0.lock().unwrap();
    let id = Uuid::new_v4().to_string();
    let now = Utc::now().to_rfc3339();
    let completed_at = if status == "Done" { Some(now.clone()) } else { None };

    // A recurring task with no deadline gets its first due date right away,
    // in LOCAL time. Daily tasks are due TODAY.
    let deadline = match (&recurrence, &deadline) {
        (Some(rec), None) => {
            let days = match rec.as_str() {
                "Daily" => 0,
                "Weekly" => 7,
                "Monthly" => 30,
                "Yearly" => 365,
                _ => 0,
            };
            Some((Local::now().date_naive() + Duration::days(days)).format("%Y-%m-%d").to_string())
        }
        _ => deadline,
    };
    
    conn.execute(
        "INSERT INTO tasks (id, title, description, deadline, status, created_at, updated_at, category_id, recurrence, completed_at, urgent) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)",
        params![id, title, description, deadline, status, now, now, category_id, recurrence, completed_at, urgent],
    ).map_err(|e| e.to_string())?;
    
    Ok(id)
}

#[derive(Serialize, Deserialize)]
pub struct CreateTaskPayload {
    pub title: String,
    pub description: Option<String>,
    pub deadline: Option<String>,
    pub status: String,
    pub category_id: Option<i32>,
    pub recurrence: Option<String>,
}

#[tauri::command]
pub fn create_task(state: tauri::State<'_, DbState>, title: String, description: Option<String>, deadline: Option<String>, status: String, category_id: Option<i32>, recurrence: Option<String>, urgent: Option<bool>) -> Result<String, String> {
    println!("Task Forest: Creating task - {} (Cat: {:?})", title, category_id);
    create_task_internal(&state, title, description, deadline, status, category_id, recurrence, urgent.unwrap_or(false))
}

#[tauri::command]
pub fn get_categories(state: tauri::State<'_, DbState>) -> Result<Vec<Category>, String> {
    let conn = state.0.lock().unwrap();
    let mut stmt = conn.prepare("SELECT id, name, color FROM categories").map_err(|e| e.to_string())?;
    let cats = stmt.query_map([], |row| {
        Ok(Category { id: row.get(0)?, name: row.get(1)?, color: row.get(2)?, })
    }).map_err(|e| e.to_string())?.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())?;
    Ok(cats)
}

#[tauri::command]
pub fn create_category(state: tauri::State<'_, DbState>, name: String, color: Option<String>) -> Result<i32, String> {
    let conn = state.0.lock().unwrap();
    conn.execute("INSERT INTO categories (name, color) VALUES (?1, ?2)", params![name, color]).map_err(|e| e.to_string())?;
    Ok(conn.last_insert_rowid() as i32)
}

#[tauri::command]
pub fn update_category(state: tauri::State<'_, DbState>, id: i32, name: String, color: Option<String>) -> Result<(), String> {
    let conn = state.0.lock().unwrap();
    conn.execute("UPDATE categories SET name = ?1, color = ?2 WHERE id = ?3", params![name, color, id]).map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub fn delete_category(state: tauri::State<'_, DbState>, id: i32) -> Result<(), String> {
    let conn = state.0.lock().unwrap();
    conn.execute("DELETE FROM categories WHERE id = ?1", params![id]).map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub fn get_tags(state: tauri::State<'_, DbState>) -> Result<Vec<Tag>, String> {
    let conn = state.0.lock().unwrap();
    let mut stmt = conn.prepare("SELECT id, name FROM tags").map_err(|e| e.to_string())?;
    let tags = stmt.query_map([], |row| {
        Ok(Tag { id: row.get(0)?, name: row.get(1)?, })
    }).map_err(|e| e.to_string())?.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())?;
    Ok(tags)
}

#[tauri::command]
pub fn create_tag(state: tauri::State<'_, DbState>, name: String) -> Result<i32, String> {
    let conn = state.0.lock().unwrap();
    conn.execute("INSERT INTO tags (name) VALUES (?1)", params![name]).map_err(|e| e.to_string())?;
    Ok(conn.last_insert_rowid() as i32)
}

#[tauri::command]
pub fn update_tag(state: tauri::State<'_, DbState>, id: i32, name: String) -> Result<(), String> {
    let conn = state.0.lock().unwrap();
    conn.execute("UPDATE tags SET name = ?1 WHERE id = ?2", params![name, id]).map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub fn delete_tag(state: tauri::State<'_, DbState>, id: i32) -> Result<(), String> {
    let conn = state.0.lock().unwrap();
    conn.execute("DELETE FROM tags WHERE id = ?1", params![id]).map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub fn assign_tag_to_task(state: tauri::State<'_, DbState>, task_id: String, tag_id: i32) -> Result<(), String> {
    let conn = state.0.lock().unwrap();
    conn.execute("INSERT OR IGNORE INTO task_tags (task_id, tag_id) VALUES (?1, ?2)", params![task_id, tag_id]).map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub fn update_task_category(state: tauri::State<'_, DbState>, task_id: String, category_id: Option<i32>) -> Result<(), String> {
    let conn = state.0.lock().unwrap();
    conn.execute("UPDATE tasks SET category_id = ?1 WHERE id = ?2", params![category_id, task_id]).map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub fn set_task_urgent(state: tauri::State<'_, DbState>, task_id: String, urgent: bool) -> Result<(), String> {
    let conn = state.0.lock().unwrap();
    conn.execute("UPDATE tasks SET urgent = ?1 WHERE id = ?2", params![urgent, task_id]).map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub fn update_task(state: tauri::State<'_, DbState>, task_id: String, title: String, description: Option<String>, deadline: Option<String>) -> Result<(), String> {
    let conn = state.0.lock().unwrap();
    let now = Utc::now().to_rfc3339();
    conn.execute(
        "UPDATE tasks SET title = ?1, description = ?2, deadline = ?3, updated_at = ?4 WHERE id = ?5",
        params![title, description, deadline, now, task_id],
    ).map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub fn delete_task(state: tauri::State<'_, DbState>, task_id: String) -> Result<(), String> {
    let conn = state.0.lock().unwrap();
    conn.execute("DELETE FROM subtasks WHERE task_id = ?1", params![task_id]).map_err(|e| e.to_string())?;
    conn.execute("DELETE FROM notes WHERE task_id = ?1", params![task_id]).map_err(|e| e.to_string())?;
    conn.execute("DELETE FROM file_links WHERE task_id = ?1", params![task_id]).map_err(|e| e.to_string())?;
    conn.execute("DELETE FROM task_tags WHERE task_id = ?1", params![task_id]).map_err(|e| e.to_string())?;
    conn.execute("DELETE FROM tasks WHERE id = ?1", params![task_id]).map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub fn clear_completed(state: tauri::State<'_, DbState>) -> Result<usize, String> {
    let conn = state.0.lock().unwrap();
    let ids: Vec<String> = conn.prepare("SELECT id FROM tasks WHERE status = 'Done'")
        .map_err(|e| e.to_string())?
        .query_map([], |row| row.get(0))
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())?;
    let count = ids.len();
    for id in ids {
        conn.execute("DELETE FROM subtasks WHERE task_id = ?1", params![id]).map_err(|e| e.to_string())?;
        conn.execute("DELETE FROM notes WHERE task_id = ?1", params![id]).map_err(|e| e.to_string())?;
        conn.execute("DELETE FROM file_links WHERE task_id = ?1", params![id]).map_err(|e| e.to_string())?;
        conn.execute("DELETE FROM task_tags WHERE task_id = ?1", params![id]).map_err(|e| e.to_string())?;
    }
    conn.execute("DELETE FROM tasks WHERE status = 'Done'", []).map_err(|e| e.to_string())?;
    Ok(count)
}

#[tauri::command]
pub fn search_tasks(state: tauri::State<'_, DbState>, query: String) -> Result<Vec<Task>, String> {
    let conn = state.0.lock().unwrap();
    let pattern = format!("%{}%", query);
    let mut stmt = conn.prepare(
        "SELECT DISTINCT t.id, t.title, t.description, t.deadline, t.status, t.created_at, t.updated_at, t.category_id, c.name, t.recurrence, t.completed_at, t.urgent
         FROM tasks t
         LEFT JOIN categories c ON t.category_id = c.id
         LEFT JOIN subtasks s ON s.task_id = t.id
         LEFT JOIN notes n ON n.task_id = t.id
         LEFT JOIN task_tags tt ON tt.task_id = t.id
         LEFT JOIN tags tg ON tg.id = tt.tag_id
         WHERE t.title LIKE ?1 OR t.description LIKE ?1 OR s.title LIKE ?1 OR n.content LIKE ?1 OR tg.name LIKE ?1 OR c.name LIKE ?1
         ORDER BY t.updated_at DESC"
    ).map_err(|e| e.to_string())?;

    let rows = stmt.query_map(params![pattern], |row| {
        Ok((
            row.get::<_, String>(0)?,
            row.get::<_, String>(1)?,
            row.get::<_, Option<String>>(2)?,
            row.get::<_, Option<String>>(3)?,
            row.get::<_, String>(4)?,
            row.get::<_, String>(5)?,
            row.get::<_, String>(6)?,
            row.get::<_, Option<i32>>(7)?,
            row.get::<_, Option<String>>(8)?,
            row.get::<_, Option<String>>(9)?,
            row.get::<_, Option<String>>(10)?,
            row.get::<_, bool>(11)?,
        ))
    }).map_err(|e| e.to_string())?;

    let mut tasks = Vec::new();
    for res in rows {
        let (id, title, desc, dead, stat, created, updated, cat_id, cat_name, rec, comp, urg) = res.map_err(|e| e.to_string())?;
        let mut tag_stmt = conn.prepare("SELECT t.name FROM tags t JOIN task_tags tt ON t.id = tt.tag_id WHERE tt.task_id = ?1").map_err(|e| e.to_string())?;
        let tags = tag_stmt.query_map(params![id], |row| row.get(0)).map_err(|e| e.to_string())?.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())?;
        let mut subtask_stmt = conn.prepare("SELECT id, title, is_completed FROM subtasks WHERE task_id = ?1 ORDER BY rowid").map_err(|e| e.to_string())?;
        let subtasks = subtask_stmt.query_map(params![id], |row| {
            Ok(Subtask { id: row.get(0)?, title: row.get(1)?, is_completed: row.get(2)? })
        }).map_err(|e| e.to_string())?.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())?;
        tasks.push(Task {
            id, title, description: desc, deadline: dead, status: stat, created_at: created, updated_at: updated,
            category_id: cat_id, category_name: cat_name, tags, recurrence: rec, subtasks, completed_at: comp, urgent: urg,
        });
    }
    Ok(tasks)
}

#[tauri::command]
pub fn get_task_details(state: tauri::State<'_, DbState>, id: String) -> Result<TaskDetails, String> {
    let conn = state.0.lock().unwrap();
    let task = conn.query_row(
        "SELECT t.id, t.title, t.description, t.deadline, t.status, t.created_at, t.updated_at, t.category_id, c.name, t.recurrence, t.completed_at, t.urgent 
         FROM tasks t 
         LEFT JOIN categories c ON t.category_id = c.id 
         WHERE t.id = ?1",
        params![id],
        |row| Ok(Task {
            id: row.get(0)?, title: row.get(1)?, description: row.get(2)?, deadline: row.get(3)?,
            status: row.get(4)?, created_at: row.get(5)?, updated_at: row.get(6)?,
            category_id: row.get(7)?, category_name: row.get(8)?,
            tags: vec![], recurrence: row.get(9)?, subtasks: vec![], completed_at: row.get(10)?, urgent: row.get(11)?,
        })
    ).map_err(|e| e.to_string())?;

    let mut tag_stmt = conn.prepare("SELECT t.name FROM tags t JOIN task_tags tt ON t.id = tt.tag_id WHERE tt.task_id = ?1").map_err(|e| e.to_string())?;
    let tags = tag_stmt.query_map(params![id], |row| row.get(0)).map_err(|e| e.to_string())?.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())?;

    let mut task_with_tags = task;
    task_with_tags.tags = tags;

    let mut subtask_stmt = conn.prepare("SELECT id, title, is_completed FROM subtasks WHERE task_id = ?1").map_err(|e| e.to_string())?;
    let subtasks = subtask_stmt.query_map(params![id], |row| {
        Ok(Subtask { id: row.get(0)?, title: row.get(1)?, is_completed: row.get(2)?, })
    }).map_err(|e| e.to_string())?.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())?;

    let mut note_stmt = conn.prepare("SELECT id, content, timestamp FROM notes WHERE task_id = ?1 ORDER BY timestamp DESC").map_err(|e| e.to_string())?;
    let notes = note_stmt.query_map(params![id], |row| {
        Ok(Note { id: row.get(0)?, content: row.get(1)?, timestamp: row.get(2)?, })
    }).map_err(|e| e.to_string())?.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())?;

    let mut link_stmt = conn.prepare("SELECT id, path, label FROM file_links WHERE task_id = ?1").map_err(|e| e.to_string())?;
    let links = link_stmt.query_map(params![id], |row| {
        Ok(FileLink { id: row.get(0)?, path: row.get(1)?, label: row.get(2)?, })
    }).map_err(|e| e.to_string())?.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())?;

    Ok(TaskDetails { task: task_with_tags, subtasks, notes, links })
}

#[tauri::command]
pub fn add_subtask(state: tauri::State<'_, DbState>, task_id: String, title: String) -> Result<String, String> {
    let conn = state.0.lock().unwrap();
    let id = Uuid::new_v4().to_string();
    conn.execute("INSERT INTO subtasks (id, task_id, title, is_completed) VALUES (?1, ?2, ?3, ?4)", params![id, task_id, title, false]).map_err(|e| e.to_string())?;
    Ok(id)
}

#[tauri::command]
pub fn toggle_subtask(state: tauri::State<'_, DbState>, subtask_id: String) -> Result<(), String> {
    let conn = state.0.lock().unwrap();
    conn.execute("UPDATE subtasks SET is_completed = NOT is_completed WHERE id = ?1", params![subtask_id]).map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub fn add_note(state: tauri::State<'_, DbState>, task_id: String, content: String) -> Result<String, String> {
    let conn = state.0.lock().unwrap();
    let id = Uuid::new_v4().to_string();
    let now = Utc::now().to_rfc3339();
    conn.execute("INSERT INTO notes (id, task_id, content, timestamp) VALUES (?1, ?2, ?3, ?4)", params![id, task_id, content, now]).map_err(|e| e.to_string())?;
    Ok(id)
}

#[tauri::command]
pub fn add_file_link(state: tauri::State<'_, DbState>, task_id: String, path: String, label: Option<String>) -> Result<String, String> {
    let conn = state.0.lock().unwrap();
    let id = Uuid::new_v4().to_string();
    conn.execute("INSERT INTO file_links (id, task_id, path, label) VALUES (?1, ?2, ?3, ?4)", params![id, task_id, path, label]).map_err(|e| e.to_string())?;
    Ok(id)
}

#[tauri::command]
pub fn update_task_status(state: tauri::State<'_, DbState>, id: String, status: String) -> Result<(), String> {
    let conn = state.0.lock().unwrap();
    let now = Utc::now().to_rfc3339();
    
    let task_data: (String, Option<String>, Option<String>, Option<i32>, Option<String>) = conn.query_row(
        "SELECT title, description, deadline, category_id, recurrence FROM tasks WHERE id = ?1",
        params![id],
        |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?, row.get(4)?))
    ).map_err(|e| e.to_string())?;

    if status == "Done" {
        if let Some(rec) = &task_data.4 {
            // Roll forward from LOCAL today (UTC math made evening completions
            // skip a day for the user's timezone).
            let today = Local::now().date_naive();
            let next_deadline = match rec.as_str() {
                "Daily" => (today + Duration::days(1)).format("%Y-%m-%d").to_string(),
                "Weekly" => (today + Duration::weeks(1)).format("%Y-%m-%d").to_string(),
                "Monthly" => (today + Duration::days(30)).format("%Y-%m-%d").to_string(),
                "Yearly" => (today + Duration::days(365)).format("%Y-%m-%d").to_string(),
                _ => today.format("%Y-%m-%d").to_string(),
            };

            let new_id = Uuid::new_v4().to_string();
            conn.execute(
                "INSERT INTO tasks (id, title, description, deadline, status, created_at, updated_at, category_id, recurrence, completed_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
                params![new_id, task_data.0, task_data.1, next_deadline, "To Do", now, now, task_data.3, rec, None::<String>],
            ).map_err(|e| e.to_string())?;
        }
    }

    let completed_at = if status == "Done" { Some(now.clone()) } else { None };
    conn.execute("UPDATE tasks SET status = ?1, updated_at = ?2, completed_at = ?3 WHERE id = ?4", params![status, now, completed_at, id]).map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub fn open_path(path: String) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        Command::new("open").arg(path).spawn().map_err(|e| e.to_string())?;
    }
    #[cfg(target_os = "windows")]
    {
        Command::new("explorer").arg(path).spawn().map_err(|e| e.to_string())?;
    }
    #[cfg(target_os = "linux")]
    {
        Command::new("xdg-open").arg(path).spawn().map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[cfg(unix)]
#[tauri::command]
pub fn send_signal_reminder(message: String, phone_number: String) -> Result<(), String> {
    let mut stream = UnixStream::connect("/tmp/signal-cli.sock").map_err(|e| format!("Could not connect to Signal daemon: {}", e))?;
    
    let request = JsonRpcRequest {
        jsonrpc: "2.0".to_string(),
        method: "send".to_string(),
        params: serde_json::json!({
            "recipient": phone_number,
            "message": message
        }),
        id: 1,
    };

    let req_bytes = serde_json::to_vec(&request).map_err(|e| e.to_string())?;
    stream.write_all(&req_bytes).map_err(|e| e.to_string())?;
    
    Ok(())
}

#[cfg(not(unix))]
#[tauri::command]
pub fn send_signal_reminder(_message: String, _phone_number: String) -> Result<(), String> {
    Err("Signal reminders require the signal-cli daemon (macOS/Linux only).".to_string())
}

#[tauri::command]
pub fn toggle_widget(app: AppHandle) -> Result<(), String> {
    let _window = tauri::WebviewWindowBuilder::new(
        &app,
        "widget",
        tauri::WebviewUrl::App("widget.html".into()),
    )
    .title("Task Forest Widget")
    .inner_size(300.0, 400.0)
    .always_on_top(true)
    .decorations(false)
    .transparent(true)
    .build()
    .map_err(|e| e.to_string())?;
    
    Ok(())
}
