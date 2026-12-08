mod browser;
mod desk;
mod files;
mod float;
mod google;
mod mail;
mod phone;
mod programs;
mod screen;
mod voice;
mod wake;
mod web;

use base64::Engine;
use futures_util::StreamExt;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::ipc::Channel;
use tauri::menu::MenuBuilder;
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindow, WebviewWindowBuilder};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};
use tokio::sync::Notify;

pub(crate) type Res<T> = Result<T, String>;

pub(crate) fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}

#[derive(Default)]
pub(crate) struct Iris {
    /// Running requests and commands by id, so Stop can end them.
    cancels: Mutex<HashMap<String, Arc<Notify>>>,
    /// Physical rect (x, y, w, h) of the monitor the model last looked at: drawings go there.
    target: Mutex<Option<screen::Rect>>,
    /// The window in front at that moment, and where it was.
    seen: Mutex<Option<(isize, [i32; 4])>>,
    /// Counts drawings, so an old watcher ends when a new one starts.
    watch: std::sync::atomic::AtomicU32,
    drawings: Mutex<Vec<Value>>,
    /// Closing the window leaves Iris running in the tray.
    background: std::sync::atomic::AtomicBool,
    pub(crate) workspace: Mutex<Option<PathBuf>>,
}

impl Iris {
    pub(crate) fn start(&self, id: &str) -> Arc<Notify> {
        let n = Arc::new(Notify::new());
        self.cancels.lock().unwrap().insert(id.into(), n.clone());
        n
    }
    pub(crate) fn finish(&self, id: &str) {
        self.cancels.lock().unwrap().remove(id);
    }
}

// ---------------------------------------------------------------- AI providers

/// All of these speak the OpenAI chat-completions format.
fn endpoint(provider: &str) -> Res<&'static str> {
    Ok(match provider {
        "nvidia" => "https://integrate.api.nvidia.com/v1/chat/completions",
        "gemini" => "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
        "openai" => "https://api.openai.com/v1/chat/completions",
        "anthropic" => "https://api.anthropic.com/v1/chat/completions",
        "xai" => "https://api.x.ai/v1/chat/completions",
        _ => return Err("unknown provider".into()),
    })
}

fn key_entry(provider: &str) -> Res<keyring::Entry> {
    if provider != "tavily" {
        endpoint(provider)?;
    }
    keyring::Entry::new("app.iris.assistant", provider).map_err(err)
}

pub(crate) fn key(provider: &str) -> Option<String> {
    let stored = key_entry(provider).ok()?.get_password().ok();
    stored.or_else(|| std::env::var(format!("{}_API_KEY", provider.to_uppercase())).ok()).filter(|k| !k.is_empty())
}

/// The page only learns whether a key exists, never the key itself.
#[tauri::command]
fn has_key(provider: String) -> bool {
    key(&provider).is_some()
}

#[tauri::command]
fn set_key(provider: String, value: String) -> Res<()> {
    let entry = key_entry(&provider)?;
    if value.trim().is_empty() {
        return match entry.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(e) => Err(err(e)),
        };
    }
    entry.set_password(value.trim()).map_err(err)
}

#[tauri::command]
fn cancel(iris: State<'_, Iris>, id: String) {
    if let Some(n) = iris.cancels.lock().unwrap().get(&id) {
        n.notify_one();
    }
}

#[tauri::command]
async fn ai_stream(iris: State<'_, Iris>, id: String, provider: String, body: Value, on_data: Channel<String>) -> Res<()> {
    let stop = iris.start(&id);
    let result = tokio::select! {
        _ = stop.notified() => Err("cancelled".to_string()),
        r = stream(&provider, body, on_data) => r,
    };
    iris.finish(&id);
    result
}

async fn stream(provider: &str, body: Value, on_data: Channel<String>) -> Res<()> {
    let key = key(provider).ok_or("no-key")?;
    let client = reqwest::Client::builder().connect_timeout(Duration::from_secs(15)).read_timeout(Duration::from_secs(60)).build().map_err(err)?;
    let send = client.post(endpoint(provider)?).bearer_auth(&key).json(&body).send();
    // Without this a busy free model can hold the request open for minutes.
    let resp = tokio::time::timeout(Duration::from_secs(45), send).await.map_err(|_| "timeout")?.map_err(err)?;
    let status = resp.status();
    if !status.is_success() {
        let text: String = resp.text().await.unwrap_or_default().replace(&key, "***").chars().take(600).collect();
        return Err(format!("HTTP {}: {text}", status.as_u16()));
    }
    let mut chunks = resp.bytes_stream();
    let mut buf: Vec<u8> = Vec::new();
    while let Some(chunk) = chunks.next().await {
        buf.extend_from_slice(&chunk.map_err(err)?);
        while let Some(end) = buf.iter().position(|b| *b == b'\n') {
            let line: Vec<u8> = buf.drain(..=end).collect();
            if let Some(data) = String::from_utf8_lossy(&line).trim().strip_prefix("data:") {
                if data.trim() == "[DONE]" {
                    return Ok(());
                }
                on_data.send(data.trim().to_string()).map_err(err)?;
            }
        }
    }
    Ok(())
}

// ---------------------------------------------------------------- web

async fn tavily(key: &str, query: &str) -> Res<String> {
    let client = reqwest::Client::builder().timeout(Duration::from_secs(15)).build().map_err(err)?;
    let r = client.post("https://api.tavily.com/search").bearer_auth(key).json(&json!({ "query": query, "max_results": 8 })).send().await.map_err(err)?;
    let r: Value = r.error_for_status().map_err(err)?.json().await.map_err(err)?;
    let list = r["results"].as_array().filter(|l| !l.is_empty()).ok_or("no results")?;
    let s = |v: &Value| v.as_str().unwrap_or_default().to_string();
    Ok(list.iter().enumerate().map(|(i, x)| format!("{}. {} — {}\n{}\n", i + 1, s(&x["title"]), s(&x["url"]), s(&x["content"]))).collect::<Vec<_>>().join("\n"))
}

#[tauri::command]
async fn web_search(query: String) -> Res<String> {
    // A search service of their own, if they have a key for one.
    if let Some(key) = key("tavily") {
        if let Ok(text) = tavily(&key, &query).await {
            return Ok(text);
        }
    }
    let results = web::search(&query).await.map_err(err)?;
    Ok(if results.is_empty() { "No results.".into() } else { web::render_results(&results) })
}

#[tauri::command]
async fn web_read(url: String) -> Res<String> {
    let p = web::fetch(&url).await.map_err(err)?;
    let text: String = p.text.chars().take(14_000).collect();
    Ok(format!("{}\n{} (HTTP {})\n\n{text}", p.title.unwrap_or_default(), p.url, p.status))
}

#[tauri::command]
fn open_url(url: String) -> Res<()> {
    if !(url.starts_with("https://") || url.starts_with("http://")) {
        return Err("only web links can be opened".into());
    }
    tauri_plugin_opener::open_url(url, None::<&str>).map_err(err)
}

// ---------------------------------------------------------------- screen

fn own_windows(app: &AppHandle) -> Vec<WebviewWindow> {
    ["main", "quick", "island", "pet"].iter().filter_map(|l| app.get_webview_window(l)).collect()
}

#[tauri::command]
async fn look(app: AppHandle, iris: State<'_, Iris>) -> Res<Value> {
    hide_overlay(&app);
    let cursor = app.cursor_position().map_err(err)?;
    let found = app.monitor_from_point(cursor.x, cursor.y).map_err(err)?;
    let mon = match found {
        Some(m) => m,
        None => app.primary_monitor().map_err(err)?.ok_or("no monitor")?,
    };
    let (pos, size) = (*mon.position(), *mon.size());
    let monitor = (pos.x, pos.y, size.width, size.height);
    let front = screen::front(monitor);
    *iris.target.lock().unwrap() = Some(monitor);
    *iris.seen.lock().unwrap() = front;
    // Content protection hides Iris itself from the picture, so it sees what is behind it.
    for w in own_windows(&app) {
        let _ = w.set_content_protected(true);
    }
    tokio::time::sleep(Duration::from_millis(180)).await;
    let shot = tokio::task::spawn_blocking(move || -> Res<image::RgbaImage> {
        screen::capture(pos.x, pos.y)
    })
    .await;
    for w in own_windows(&app) {
        let _ = w.set_content_protected(false);
    }
    let img = shot.map_err(err)??;
    tokio::task::spawn_blocking(move || -> Res<Value> {
        let (w, h) = img.dimensions();
        let scale = (1600.0 / w as f32).min(1.0);
        let small = image::imageops::resize(&img, (w as f32 * scale) as u32, (h as f32 * scale) as u32, image::imageops::FilterType::Triangle);
        let mut out = Vec::new();
        image::codecs::jpeg::JpegEncoder::new_with_quality(&mut out, 80)
            .encode_image(&image::DynamicImage::ImageRgba8(small).to_rgb8())
            .map_err(err)?;
        let image = format!("data:image/jpeg;base64,{}", base64::engine::general_purpose::STANDARD.encode(out));
        Ok(json!({ "image": image, "things": screen::things(front.map(|f| f.0), monitor, img) }))
    })
    .await
    .map_err(err)?
}

#[tauri::command]
async fn draw(app: AppHandle, iris: State<'_, Iris>, drawing: Value) -> Res<()> {
    let target = *iris.target.lock().unwrap();
    let monitor @ (x, y, w, h) = target.ok_or("look at the screen first")?;
    let seen = *iris.seen.lock().unwrap();
    if screen::front(monitor) != seen {
        return Err("the window changed or moved since the last look; look_at_screen again".into());
    }
    let overlay = match app.get_webview_window("overlay") {
        Some(o) => o,
        None => {
            let o = WebviewWindowBuilder::new(&app, "overlay", WebviewUrl::App("index.html#overlay".into()))
                .title("Iris")
                .transparent(true)
                .decorations(false)
                .shadow(false)
                .always_on_top(true)
                .skip_taskbar(true)
                .focused(false)
                .resizable(false)
                .visible(false)
                .build()
                .map_err(err)?;
            o.set_ignore_cursor_events(true).map_err(err)?;
            // Drawings never appear in the pictures Iris takes.
            let _ = o.set_content_protected(true);
            o
        }
    };
    overlay.set_position(tauri::PhysicalPosition::new(x, y)).map_err(err)?;
    overlay.set_size(tauri::PhysicalSize::new(w, h)).map_err(err)?;
    iris.drawings.lock().unwrap().push(drawing);
    if let Some(main) = app.get_webview_window("main") {
        if main.is_visible().unwrap_or(false) {
            let _ = main.minimize();
        }
    }
    overlay.show().map_err(err)?;
    // A mark that no longer sits on its button is worse than none.
    use std::sync::atomic::Ordering;
    let mine = iris.watch.fetch_add(1, Ordering::SeqCst) + 1;
    let watcher = app.clone();
    tokio::spawn(async move {
        loop {
            tokio::time::sleep(Duration::from_millis(350)).await;
            if watcher.state::<Iris>().watch.load(Ordering::SeqCst) != mine || !watcher.get_webview_window("overlay").is_some_and(|o| o.is_visible().unwrap_or(false)) {
                return;
            }
            if screen::front(monitor) != seen {
                return hide_overlay(&watcher);
            }
        }
    });
    app.emit_to("overlay", "drawing", ()).map_err(err)
}

#[tauri::command]
fn take_drawings(iris: State<'_, Iris>) -> Vec<Value> {
    std::mem::take(&mut *iris.drawings.lock().unwrap())
}

fn hide_overlay(app: &AppHandle) {
    app.state::<Iris>().drawings.lock().unwrap().clear();
    if let Some(o) = app.get_webview_window("overlay") {
        let _ = app.emit_to("overlay", "clear", ());
        let _ = o.hide();
    }
}

#[tauri::command]
async fn clear_screen(app: AppHandle) {
    hide_overlay(&app);
}

// ---------------------------------------------------------------- windows

fn toggle_quick(app: &AppHandle) {
    let Some(q) = app.get_webview_window("quick") else { return };
    if q.is_visible().unwrap_or(false) {
        let _ = q.hide();
    } else {
        let _ = q.center();
        let _ = q.show();
        let _ = q.set_focus();
    }
}

#[tauri::command]
async fn show_main(app: AppHandle) {
    bring(&app);
}

fn bring(app: &AppHandle) {
    if let Some(m) = app.get_webview_window("main") {
        let _ = m.unminimize();
        let _ = m.show();
        let _ = m.set_focus();
    }
}

#[tauri::command]
async fn hide_quick(app: AppHandle) {
    if let Some(q) = app.get_webview_window("quick") {
        let _ = q.hide();
    }
}

#[tauri::command]
fn stay(app: AppHandle, iris: State<'_, Iris>, background: bool, autostart: bool) -> Res<()> {
    use tauri_plugin_autostart::ManagerExt;
    iris.background.store(background, std::sync::atomic::Ordering::SeqCst);
    let auto = app.autolaunch();
    if cfg!(debug_assertions) || auto.is_enabled().map_err(err)? == autostart {
        return Ok(());
    }
    if autostart { auto.enable() } else { auto.disable() }.map_err(err)
}

#[tauri::command]
fn notify(app: AppHandle, title: String, body: String) -> Res<()> {
    if float::note(&app, &title, &body) {
        return Ok(());
    }
    use tauri_plugin_notification::NotificationExt;
    app.notification().builder().title(title).body(body).show().map_err(err)
}

pub fn run() {
    // "Hey Iris" must be able to answer aloud before anything was clicked.
    let mut args = std::env::var("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS").unwrap_or_default();
    args.push_str(" --autoplay-policy=no-user-gesture-required");
    std::env::set_var("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS", args.trim());
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            bring(app)
        }))
        .plugin(tauri_plugin_autostart::init(tauri_plugin_autostart::MacosLauncher::LaunchAgent, Some(vec!["--hidden"])))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .manage(Iris::default())
        .manage(mail::Open::default())
        .manage(float::Floats::default())
        .setup(|app| {
            files::restore_workspace(app.handle());
            float::start(app.handle().clone());
            // Started by Windows: stay in the tray.
            if !std::env::args().any(|a| a == "--hidden") {
                bring(app.handle());
            }
            let menu = MenuBuilder::new(app).text("open", "Iris'i aç").text("quick", "Hızlı sor").separator().text("quit", "Tamamen kapat").build()?;
            TrayIconBuilder::new()
                .icon(app.default_window_icon().ok_or("no icon")?.clone())
                .tooltip("Iris")
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, e| match e.id().as_ref() {
                    "open" => bring(app),
                    "quick" => toggle_quick(app),
                    _ => app.exit(0),
                })
                .on_tray_icon_event(|tray, e| {
                    if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = e {
                        bring(tray.app_handle())
                    }
                })
                .build(app)?;
            WebviewWindowBuilder::new(app, "quick", WebviewUrl::App("index.html#quick".into()))
                .title("Iris")
                .inner_size(640.0, 320.0)
                .focused(false)
                .decorations(false)
                .always_on_top(true)
                .skip_taskbar(true)
                .resizable(false)
                .visible(false)
                .build()?;
            let keys = app.global_shortcut();
            // Another program may already own a shortcut; Iris still has to start.
            for (combo, action) in [("ctrl+shift+space", toggle_quick as fn(&AppHandle)), ("ctrl+shift+x", hide_overlay)] {
                if let Err(e) = keys.on_shortcut(combo, move |app, _, ev| {
                    if ev.state == ShortcutState::Pressed {
                        action(app)
                    }
                }) {
                    eprintln!("shortcut {combo}: {e}");
                }
            }
            Ok(())
        })
        .on_window_event(|w, e| {
            if let ("browser", tauri::WindowEvent::CloseRequested { api, .. }) = (w.label(), e) {
                api.prevent_close();
                let _ = w.hide();
            }
            if let ("main", tauri::WindowEvent::CloseRequested { api, .. }) = (w.label(), e) {
                let app = w.app_handle();
                if app.state::<Iris>().background.load(std::sync::atomic::Ordering::SeqCst) {
                    api.prevent_close();
                    let _ = w.hide();
                    let _ = app.emit_to("main", "hidden", ());
                } else {
                    app.exit(0);
                }
            }
        })
        .register_uri_scheme_protocol("irisapp", |ctx, req| files::mini_app(ctx.app_handle(), req.uri().path()))
        .invoke_handler(tauri::generate_handler![
            has_key, set_key, cancel, ai_stream, web_search, web_read, open_url, look, draw, take_drawings, clear_screen,
            show_main, hide_quick, float::floats, float::float_solid, float::float_alive, float::float_move, float::music_cover, float::show_quick, wake::wake, stay, notify, desk::open_app, desk::media_key, desk::find_files, desk::open_file, desk::make_image, desk::user_busy, desk::save_document, programs::program_list, programs::program_read, programs::program_do, phone::phone_send, phone::phone_answers, browser::browser_open, browser::browser_read, browser::browser_do, browser::browser_search, browser::browser_send, browser::browser_shot, browser::browser_show, browser::browser_clear, voice::voice_hear, voice::voice_say, files::load, files::save, files::remove, files::pick_workspace, files::workspace,
            files::ws_list, files::ws_read, files::ws_write, files::ws_run,
            google::google_status, google::google_setup, google::google_connect, google::google_calendar, mail::mail_account, mail::mail_connect,
            mail::mail_disconnect, mail::mail_folders, mail::mail_list, mail::mail_read, mail::mail_flag, mail::mail_move, mail::mail_save_file, mail::mail_send
        ])
        .run(tauri::generate_context!())
        .unwrap_or_else(|e| eprintln!("{}", json!({ "fatal": e.to_string() })));
}
