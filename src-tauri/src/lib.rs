use serde::Serialize;
use std::net::TcpStream;
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use std::time::Duration;
use tauri::{Manager, RunEvent};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_notification::NotificationExt;

const BACKEND_HOST: &str = "127.0.0.1";
const BACKEND_PORT: u16 = 8765;

struct BackendHandle(Mutex<Option<Child>>);

#[derive(Serialize)]
struct NativeOsInfo {
    os: &'static str,
    arch: &'static str,
    backend_url: String,
}

#[tauri::command]
fn get_native_os_info() -> NativeOsInfo {
    NativeOsInfo {
        os: std::env::consts::OS,
        arch: std::env::consts::ARCH,
        backend_url: format!("http://{BACKEND_HOST}:{BACKEND_PORT}"),
    }
}

#[tauri::command]
async fn pick_directory(app: tauri::AppHandle) -> Result<Option<String>, String> {
    let (tx, rx) = std::sync::mpsc::channel();
    app.dialog().file().pick_folder(move |folder| {
        let path_str = folder.and_then(|f| f.into_path().ok()).map(|p| p.to_string_lossy().to_string());
        let _ = tx.send(path_str);
    });
    rx.recv().map_err(|e| e.to_string())
}

#[tauri::command]
fn show_native_notification(app: tauri::AppHandle, title: String, body: String) -> Result<(), String> {
    app.notification()
        .builder()
        .title(&title)
        .body(&body)
        .show()
        .map_err(|e| e.to_string())
}

fn backend_reachable() -> bool {
    TcpStream::connect_timeout(
        &format!("{BACKEND_HOST}:{BACKEND_PORT}").parse().unwrap(),
        Duration::from_millis(250),
    )
    .is_ok()
}

fn locate_project_root() -> Option<PathBuf> {
    if let Ok(env_root) = std::env::var("GEMINI_AGENT_ROOT") {
        let p = PathBuf::from(env_root);
        if p.join("web.py").is_file() {
            return Some(p);
        }
    }
    let mut cur = std::env::current_dir().ok()?;
    for _ in 0..4 {
        if cur.join("web.py").is_file() {
            return Some(cur);
        }
        if !cur.pop() {
            break;
        }
    }
    None
}

fn spawn_python_backend() -> Option<Child> {
    if backend_reachable() {
        return None;
    }
    let root = locate_project_root()?;
    let venv_py = if cfg!(windows) {
        root.join(".venv").join("Scripts").join("python.exe")
    } else {
        root.join(".venv").join("bin").join("python")
    };
    let py = if venv_py.is_file() {
        venv_py.to_string_lossy().to_string()
    } else if cfg!(windows) {
        "python".to_string()
    } else {
        "python3".to_string()
    };
    Command::new(py)
        .arg(root.join("web.py"))
        .arg("--host")
        .arg(BACKEND_HOST)
        .arg("--port")
        .arg(BACKEND_PORT.to_string())
        .current_dir(&root)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .ok()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let child = spawn_python_backend();
    // Wait briefly for loopback sidecar readiness
    for _ in 0..30 {
        if backend_reachable() {
            break;
        }
        std::thread::sleep(Duration::from_millis(150));
    }

    let app = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .manage(BackendHandle(Mutex::new(child)))
        .invoke_handler(tauri::generate_handler![
            get_native_os_info,
            pick_directory,
            show_native_notification
        ])
        .setup(|app| {
            if let Some(win) = app.get_webview_window("main") {
                if backend_reachable() {
                    let url = format!("http://{BACKEND_HOST}:{BACKEND_PORT}/")
                        .parse()
                        .expect("valid loopback URL");
                    let _ = win.navigate(url);
                }
            }
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building Gemini Agent desktop shell");

    app.run(|app_handle, event| {
        if let RunEvent::Exit = event {
            if let Some(handle) = app_handle.try_state::<BackendHandle>() {
                if let Ok(mut guard) = handle.0.lock() {
                    if let Some(mut proc) = guard.take() {
                        let _ = proc.kill();
                    }
                }
            }
        }
    });
}
