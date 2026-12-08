//! Small things on the computer: opening apps and documents, music keys, making a picture.

use crate::{err, key, Res};
use serde_json::{json, Value};
use std::path::PathBuf;
use std::time::Duration;
use tauri::{AppHandle, Manager};
use windows::Win32::UI::Input::KeyboardAndMouse::{keybd_event, KEYBD_EVENT_FLAGS, KEYEVENTF_KEYUP};

fn simple(s: &str) -> String {
    s.to_lowercase().replace('ı', "i").replace("i\u{307}", "i").chars().filter(|c| c.is_alphanumeric()).collect()
}

/// Exact name first, then names that start with it, then names that contain it.
fn best<'a>(list: &'a [(String, String)], wanted: &str) -> Option<&'a (String, String)> {
    let w = simple(wanted);
    if w.is_empty() {
        return None;
    }
    let rank = |n: &str| match simple(n) {
        n if n == w => Some(0),
        n if n.starts_with(&w) => Some(1),
        n if w.len() > 2 && n.contains(&w) => Some(2),
        _ => None,
    };
    list.iter().filter_map(|a| rank(&a.0).map(|r| (r, a.0.len(), a))).min_by_key(|x| (x.0, x.1)).map(|x| x.2)
}

/// Opens an installed program by the name it has in the Start menu.
#[tauri::command]
pub async fn open_app(name: String) -> Res<String> {
    use std::os::windows::process::CommandExt;
    let mut cmd = std::process::Command::new("powershell.exe");
    cmd.args(["-NoProfile", "-NonInteractive", "-Command", "[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-StartApps | ForEach-Object { $_.Name + \"`t\" + $_.AppID }"]).creation_flags(0x0800_0000);
    let out = tokio::time::timeout(Duration::from_secs(20), tokio::process::Command::from(cmd).output()).await.map_err(|_| "timeout")?.map_err(err)?;
    let list: Vec<(String, String)> = String::from_utf8_lossy(&out.stdout).lines().filter_map(|l| l.split_once('\t')).map(|(a, b)| (a.trim().into(), b.trim().into())).collect();
    let (found, id) = best(&list, &name).ok_or_else(|| format!("No installed program is called {name}."))?;
    // Some Start menu entries are links to web pages or uninstallers.
    if id.contains("://") || simple(found).contains("uninstall") {
        return Err(format!("{found} cannot be opened this way."));
    }
    std::process::Command::new("explorer.exe").arg(format!("shell:AppsFolder\\{id}")).spawn().map_err(err)?;
    Ok(found.clone())
}

#[tauri::command]
pub fn media_key(action: String, times: u8) -> Res<()> {
    let vk = match action.as_str() {
        "play_pause" => 0xB3,
        "next" => 0xB0,
        "previous" => 0xB1,
        "volume_up" => 0xAF,
        "volume_down" => 0xAE,
        "mute" => 0xAD,
        _ => return Err("unknown action".into()),
    };
    for _ in 0..times.clamp(1, 50) {
        unsafe {
            keybd_event(vk, 0, KEYBD_EVENT_FLAGS(1), 0);
            keybd_event(vk, 0, KEYBD_EVENT_FLAGS(1) | KEYEVENTF_KEYUP, 0);
        }
    }
    Ok(())
}

// ---------------------------------------------------------------- the person's documents

/// Only things that open in a viewer. Anything that runs stays shut.
const OPENABLE: [&str; 33] = [
    "pdf", "doc", "docx", "odt", "rtf", "txt", "md", "xls", "xlsx", "ods", "csv", "ppt", "pptx", "odp", "png", "jpg", "jpeg", "gif", "webp", "bmp", "heic", "mp3", "wav", "m4a", "flac", "ogg", "mp4", "mkv", "mov", "webm", "avi",
    "epub", "psd",
];

fn homes(app: &AppHandle) -> Vec<PathBuf> {
    let p = app.path();
    [p.desktop_dir(), p.document_dir(), p.download_dir(), p.picture_dir(), p.video_dir(), p.audio_dir()].into_iter().flatten().collect()
}

fn openable(p: &std::path::Path) -> bool {
    p.extension().is_some_and(|e| OPENABLE.contains(&e.to_string_lossy().to_lowercase().as_str()))
}

#[tauri::command]
pub async fn find_files(app: AppHandle, words: String) -> Res<Vec<String>> {
    let wanted: Vec<String> = words.split_whitespace().map(simple).filter(|w| !w.is_empty()).collect();
    if wanted.is_empty() {
        return Ok(vec![]);
    }
    let dirs = homes(&app);
    tokio::task::spawn_blocking(move || {
        let end = std::time::Instant::now() + Duration::from_secs(6);
        let mut found: Vec<(std::time::SystemTime, String)> = vec![];
        let mut todo: Vec<(PathBuf, u8)> = dirs.into_iter().map(|d| (d, 0)).collect();
        while let Some((dir, depth)) = todo.pop() {
            for e in std::fs::read_dir(dir).into_iter().flatten().flatten() {
                let (name, kind) = (e.file_name().to_string_lossy().into_owned(), e.file_type());
                if name.starts_with('.') || name == "node_modules" || std::time::Instant::now() > end {
                    continue;
                }
                // Links are not followed: they can leave the person's folders.
                match kind {
                    Ok(k) if k.is_dir() && depth < 6 => todo.push((e.path(), depth + 1)),
                    Ok(k) if k.is_file() && openable(&e.path()) && wanted.iter().all(|w| simple(&name).contains(w)) => {
                        found.push((e.metadata().and_then(|m| m.modified()).unwrap_or(std::time::UNIX_EPOCH), e.path().display().to_string()))
                    }
                    _ => {}
                }
            }
        }
        found.sort_by(|a, b| b.0.cmp(&a.0));
        Ok(found.into_iter().take(15).map(|f| f.1).collect())
    })
    .await
    .map_err(err)?
}

/// A game, a film or a presentation fills the screen: not the moment to speak up.
#[tauri::command]
pub fn user_busy() -> bool {
    use windows::Win32::UI::Shell::{SHQueryUserNotificationState, QUNS_ACCEPTS_NOTIFICATIONS, QUNS_APP};
    unsafe { SHQueryUserNotificationState() }.is_ok_and(|s| s != QUNS_ACCEPTS_NOTIFICATIONS && s != QUNS_APP) || crate::screen::filled()
}

fn own_dir(app: &AppHandle) -> Res<PathBuf> {
    Ok(app.path().document_dir().map_err(err)?.join("Iris"))
}

/// Saves something Iris made into Documents\Iris, never over another file. Gives back where.
#[tauri::command]
pub fn save_document(app: AppHandle, name: String, kind: String, content: String) -> Res<String> {
    if !["html", "md", "csv", "txt"].contains(&kind.as_str()) {
        return Err("kind must be html, md, csv or txt".into());
    }
    let name: String = name.chars().filter(|c| c.is_alphanumeric() || *c == ' ' || *c == '-').take(80).collect();
    let name = if name.trim().is_empty() { "Belge" } else { name.trim() };
    let dir = own_dir(&app)?;
    std::fs::create_dir_all(&dir).map_err(err)?;
    for i in 1..1000 {
        let file = dir.join(if i == 1 { format!("{name}.{kind}") } else { format!("{name} {i}.{kind}") });
        match std::fs::File::create_new(&file) {
            Ok(mut f) => {
                use std::io::Write;
                f.write_all(if kind == "csv" { b"\xef\xbb\xbf" } else { b"" }).map_err(err)?; // Excel needs it for ş and ğ
                f.write_all(content.as_bytes()).map_err(err)?;
                return Ok(file.display().to_string());
            }
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(e) => return Err(err(e)),
        }
    }
    Err("too many files of that name".into())
}

#[tauri::command]
pub fn open_file(app: AppHandle, path: String) -> Res<()> {
    let real = std::fs::canonicalize(&path).map_err(err)?;
    let inside = homes(&app).iter().filter_map(|d| std::fs::canonicalize(d).ok()).any(|d| real.starts_with(d));
    // Pages Iris saved itself are cleaned of anything that runs before they are written.
    let mine = real.extension().is_some_and(|e| e == "html") && own_dir(&app).and_then(|d| std::fs::canonicalize(d).map_err(err)).is_ok_and(|d| real.starts_with(d));
    if !inside || !(openable(&real) || mine) {
        return Err("only documents, pictures, music and videos in their own folders can be opened".into());
    }
    tauri_plugin_opener::open_path(path, None::<&str>).map_err(err)
}

// ---------------------------------------------------------------- pictures

/// A picture from words, as a data address.
#[tauri::command]
pub async fn make_image(prompt: String) -> Res<String> {
    let key = key("nvidia").ok_or("no-key")?;
    let client = reqwest::Client::builder().timeout(Duration::from_secs(45)).build().map_err(err)?;
    // Models come and go at NVIDIA: the next one when one is not there.
    let mut why = String::new();
    for model in ["black-forest-labs/flux.2-klein-4b", "black-forest-labs/flux.1-schnell", "black-forest-labs/flux.3-image-klein", "black-forest-labs/flux.1-dev", "stabilityai/stable-diffusion-3-medium"] {
        let resp = match client.post(format!("https://ai.api.nvidia.com/v1/genai/{model}")).bearer_auth(&key).json(&json!({ "prompt": prompt, "width": 1024, "height": 1024, "steps": 4 })).send().await {
            Ok(r) => r,
            Err(e) => { why = err(e); continue }
        };
        let status = resp.status();
        if !status.is_success() {
            why = format!("HTTP {}", status.as_u16());
            #[cfg(debug_assertions)]
            eprintln!("image {model}: {why}");
            // A wrong key or too many requests are the same everywhere.
            if matches!(status.as_u16(), 401 | 402 | 429) { break }
            continue;
        }
        let v: Value = match resp.json().await { Ok(v) => v, Err(e) => { why = err(e); continue } };
        let a = &v["artifacts"][0];
        if a["finishReason"] == "CONTENT_FILTERED" {
            return Err("the picture service refused this request".into());
        }
        match a["base64"].as_str() {
            Some(b) if !b.is_empty() => return Ok(format!("data:image/jpeg;base64,{b}")),
            _ => why = "no picture came back".into(),
        }
    }
    Err(why)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn picks_the_right_program() {
        let l: Vec<(String, String)> = ["Spotify", "Word Uninstall", "Word", "Google Chrome", "Hesap Makinesi"].map(|n| (n.to_string(), "x".to_string())).to_vec();
        let got = |w| best(&l, w).map(|x| x.0.as_str());
        assert_eq!((got("spotify"), got("word"), got("chrome"), got("hesap makinesi"), got("yok")), (Some("Spotify"), Some("Word"), Some("Google Chrome"), Some("Hesap Makinesi"), None));
    }
    #[test]
    fn never_opens_programs() {
        for (f, ok) in [("a.pdf", true), ("a.PDF", true), ("a.exe", false), ("a.pdf.lnk", false), ("a.html", false), ("a", false)] {
            assert_eq!(openable(std::path::Path::new(f)), ok, "{f}");
        }
    }
}
