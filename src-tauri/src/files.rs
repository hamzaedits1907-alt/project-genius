//! Iris's own saved data, and the one folder the user opened in the Workshop.

use crate::{err, Iris};
use std::path::{Component, Path, PathBuf};
use std::time::Duration;
use tauri::{AppHandle, Manager, State};
use tauri_plugin_dialog::DialogExt;

type Res<T> = Result<T, String>;

// ---------------------------------------------------------------- saved data

fn data_file(app: &AppHandle, name: &str) -> Res<PathBuf> {
    if name.is_empty() || !name.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') {
        return Err("bad name".into());
    }
    let dir = app.path().app_data_dir().map_err(err)?;
    std::fs::create_dir_all(&dir).map_err(err)?;
    Ok(dir.join(format!("{name}.json")))
}

#[tauri::command]
pub fn load(app: AppHandle, name: String) -> Res<Option<String>> {
    match std::fs::read_to_string(data_file(&app, &name)?) {
        Ok(s) => Ok(Some(s)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(err(e)),
    }
}

#[tauri::command]
pub fn save(app: AppHandle, name: String, json: String) -> Res<()> {
    let file = data_file(&app, &name)?;
    // Write beside it and rename, so a crash never leaves half a file.
    let tmp = file.with_extension("tmp");
    std::fs::write(&tmp, json).map_err(err)?;
    std::fs::rename(tmp, file).map_err(err)
}

#[tauri::command]
pub fn remove(app: AppHandle, name: String) -> Res<()> {
    match std::fs::remove_file(data_file(&app, &name)?) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(err(e)),
        _ => Ok(()),
    }
}

/// A small app Iris built, on an origin of its own. It may run, but reach nothing: no network, no storage, no Iris.
pub fn mini_app(app: &AppHandle, path: &str) -> tauri::http::Response<Vec<u8>> {
    let name = path.trim_matches('/');
    let html = if name.starts_with("app-") { load(app.clone(), name.into()).ok().flatten() } else { None };
    tauri::http::Response::builder()
        .status(if html.is_some() { 200 } else { 404 })
        .header("Content-Type", "text/html; charset=utf-8")
        .header("Content-Security-Policy", "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com data:; img-src data: blob:; media-src data: blob:; base-uri 'none'; form-action 'none'; sandbox allow-scripts")
        .body({
            let html = html.unwrap_or_default();
            let game = if html.contains("iris.game(") { concat!("<script>", include_str!("../../src/visuals/game.js.txt"), "</script>") } else { "" };
            include_str!("../../src/visuals/shell.html").replace("<!--GAME-->", game).replace("<!--APP-->", &html).into_bytes()
        })
        .unwrap()
}

// ---------------------------------------------------------------- workshop folder

fn remember_file(app: &AppHandle) -> Res<PathBuf> {
    Ok(app.path().app_data_dir().map_err(err)?.join("workspace.txt"))
}

pub fn restore_workspace(app: &AppHandle) {
    if let Ok(path) = remember_file(app).and_then(|f| std::fs::read_to_string(f).map_err(err)) {
        let path = PathBuf::from(path);
        if path.is_dir() {
            *app.state::<Iris>().workspace.lock().unwrap() = Some(path);
        }
    }
}

/// Only this native dialog can choose the folder, so neither the page nor the model can.
#[tauri::command]
pub async fn pick_workspace(app: AppHandle) -> Res<Option<String>> {
    let Some(picked) = app.dialog().file().blocking_pick_folder() else { return Ok(None) };
    let path = picked.into_path().map_err(err)?;
    let file = remember_file(&app)?;
    std::fs::create_dir_all(file.parent().unwrap_or(Path::new("."))).map_err(err)?;
    std::fs::write(file, path.to_string_lossy().as_bytes()).map_err(err)?;
    let shown = path.display().to_string();
    *app.state::<Iris>().workspace.lock().unwrap() = Some(path);
    Ok(Some(shown))
}

#[tauri::command]
pub fn workspace(iris: State<'_, Iris>) -> Option<String> {
    iris.workspace.lock().unwrap().as_ref().map(|p| p.display().to_string())
}

fn root(iris: &Iris) -> Res<PathBuf> {
    iris.workspace.lock().unwrap().clone().ok_or_else(|| "no folder is open in the Workshop".into())
}

/// A path inside `root`, or an error. Follows links, so a link cannot lead outside.
fn inside(root: &Path, rel: &str) -> Res<PathBuf> {
    let rel = Path::new(rel);
    if rel.components().any(|c| !matches!(c, Component::Normal(_) | Component::CurDir)) {
        return Err("the path must be inside the open folder".into());
    }
    for c in rel.components() {
        let name = c.as_os_str().to_string_lossy().to_lowercase();
        if name == ".git" || name.starts_with(".env") || name.contains(':') {
            return Err(format!("{name} is off limits"));
        }
    }
    let full = root.join(rel);
    let mut existing = full.as_path();
    while !existing.exists() {
        existing = existing.parent().ok_or("bad path")?;
    }
    let real_root = root.canonicalize().map_err(err)?;
    if !existing.canonicalize().map_err(err)?.starts_with(&real_root) {
        return Err("the path must be inside the open folder".into());
    }
    Ok(full)
}

const SKIP: &[&str] = &["node_modules", ".git", "target", "dist", "build", ".next", "__pycache__", ".venv"];

fn walk(dir: &Path, root: &Path, out: &mut Vec<String>) {
    let Ok(entries) = std::fs::read_dir(dir) else { return };
    let mut entries: Vec<_> = entries.flatten().collect();
    entries.sort_by_key(|e| e.file_name());
    for e in entries {
        if out.len() >= 400 {
            return;
        }
        let name = e.file_name().to_string_lossy().into_owned();
        let Ok(kind) = e.file_type() else { continue };
        if kind.is_dir() && !SKIP.contains(&name.as_str()) {
            walk(&e.path(), root, out);
        } else if kind.is_file() {
            if let Ok(rel) = e.path().strip_prefix(root) {
                out.push(rel.to_string_lossy().replace('\\', "/"));
            }
        }
    }
}

#[tauri::command]
pub async fn ws_list(iris: State<'_, Iris>) -> Res<Vec<String>> {
    let root = root(&iris)?;
    let mut out = Vec::new();
    walk(&root, &root, &mut out);
    Ok(out)
}

#[tauri::command]
pub async fn ws_read(iris: State<'_, Iris>, path: String) -> Res<String> {
    let file = inside(&root(&iris)?, &path)?;
    if std::fs::metadata(&file).map_err(err)?.len() > 400_000 {
        return Err("the file is too big (over 400 KB)".into());
    }
    std::fs::read_to_string(file).map_err(err)
}

#[tauri::command]
pub async fn ws_write(iris: State<'_, Iris>, path: String, content: String) -> Res<()> {
    let file = inside(&root(&iris)?, &path)?;
    if let Some(dir) = file.parent() {
        std::fs::create_dir_all(dir).map_err(err)?;
    }
    std::fs::write(file, content).map_err(err)
}

/// Runs only after the user approved this exact command in the window.
#[tauri::command]
pub async fn ws_run(iris: State<'_, Iris>, id: String, command: String) -> Res<String> {
    let root = root(&iris)?;
    let mut cmd = tokio::process::Command::new("powershell");
    cmd.args(["-NoProfile", "-NonInteractive", "-Command"])
        .arg(format!("[Console]::OutputEncoding=[Text.Encoding]::UTF8; {command}"))
        .current_dir(root)
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped())
        .kill_on_drop(true);
    #[cfg(windows)]
    cmd.creation_flags(0x0800_0000); // no console window
    for (name, _) in std::env::vars().filter(|(n, _)| n.ends_with("_API_KEY") || n.ends_with("_TOKEN")) {
        cmd.env_remove(name);
    }
    let child = cmd.spawn().map_err(err)?;
    let pid = child.id();
    let stop = iris.start(&id);
    let result = tokio::select! {
        out = child.wait_with_output() => out.map_err(err).map(|o| {
            let text = format!("{}{}", String::from_utf8_lossy(&o.stdout), String::from_utf8_lossy(&o.stderr));
            let n = text.chars().count();
            let tail: String = text.chars().skip(n.saturating_sub(12_000)).collect();
            format!("exit code {}\n{tail}", o.status.code().unwrap_or(-1))
        }),
        _ = stop.notified() => Err("stopped by the user".into()),
        _ = tokio::time::sleep(Duration::from_secs(180)) => Err("stopped: still running after 3 minutes".into()),
    };
    iris.finish(&id);
    if result.is_err() {
        if let Some(pid) = pid {
            let mut kill = tokio::process::Command::new("taskkill");
            kill.args(["/T", "/F", "/PID", &pid.to_string()]);
            #[cfg(windows)]
            kill.creation_flags(0x0800_0000);
            let _ = kill.output().await;
        }
    }
    result
}

#[cfg(test)]
mod tests {
    use super::inside;

    #[test]
    fn paths_stay_inside_the_folder() {
        let root = std::env::temp_dir();
        assert!(inside(&root, "a/b/new.txt").is_ok());
        for bad in ["../x", "a/../../x", "C:/Windows/x", "/etc/passwd", ".git/hooks/x", ".env", "a/.env.local", "a.txt:stream"] {
            assert!(inside(&root, bad).is_err(), "{bad}");
        }
    }
}
