//! What lives outside the window: the island at the top of the screen and the little one that walks about.

use crate::{desk, err, screen, Res};
use base64::Engine;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindow, WebviewWindowBuilder};
use windows::Media::Control::{GlobalSystemMediaTransportControlsSession as Session, GlobalSystemMediaTransportControlsSessionManager as Sessions, GlobalSystemMediaTransportControlsSessionPlaybackStatus as Status};
use windows::Storage::Streams::DataReader;
use windows::Win32::Foundation::{HWND, POINT, RECT};
use windows::Win32::UI::WindowsAndMessaging::*;

const LABELS: [&str; 2] = ["island", "pet"];
/// A game or a film fills the screen: both are gone and nothing is said.
static QUIET: AtomicBool = AtomicBool::new(false);

#[derive(Default)]
pub struct Floats {
    wanted: Mutex<[bool; 2]>,
    /// The solid parts of each window, in pixels from its corner. Clicks fall through the rest.
    solid: Mutex<HashMap<String, Vec<[f64; 4]>>>,
    /// Seconds since each page last gave a sign of life.
    silent: Mutex<HashMap<String, u32>>,
    /// What was to be said during a game or a film.
    later: Mutex<Vec<(String, String)>>,
}

fn hwnd(w: &WebviewWindow) -> Option<HWND> {
    w.hwnd().ok().map(|h| HWND(h.0 as _))
}

fn build(app: &AppHandle, label: &str) -> Res<()> {
    let (w, h) = if label == "island" { (460.0, 640.0) } else { (300.0, 340.0) };
    let win = WebviewWindowBuilder::new(app, label, WebviewUrl::App(format!("index.html#{label}").into()))
        .title("Iris")
        .inner_size(w, h)
        .transparent(true)
        .decorations(false)
        .shadow(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .focused(false)
        .focusable(label == "island")
        .resizable(false)
        // Files can be dropped on both.
        .disable_drag_drop_handler()
        .build()
        .map_err(err)?;
    crate::shell::plain(&win);
    if let (Some(h), Ok(Some(m))) = (hwnd(&win).filter(|_| label == "island"), app.primary_monitor()) {
        top(h, &m);
    }
    win.set_ignore_cursor_events(true).map_err(err)
}

#[tauri::command]
pub async fn floats(app: AppHandle, state: State<'_, Floats>, island: bool, pet: bool) -> Res<()> {
    *state.wanted.lock().unwrap() = [island, pet];
    for (label, on) in LABELS.into_iter().zip([island, pet]) {
        match app.get_webview_window(label) {
            Some(w) if !on => w.destroy().map_err(err)?,
            None if on => build(&app, label)?,
            _ => {}
        }
        if !on {
            state.solid.lock().unwrap().remove(label);
        }
    }
    Ok(())
}

/// Where a page is solid. Also its sign of life.
#[tauri::command]
pub fn float_solid(window: WebviewWindow, state: State<'_, Floats>, parts: Vec<[f64; 4]>) {
    state.silent.lock().unwrap().insert(window.label().into(), 0);
    state.solid.lock().unwrap().insert(window.label().into(), parts);
}

#[tauri::command]
pub fn float_alive(window: WebviewWindow, state: State<'_, Floats>) {
    state.silent.lock().unwrap().insert(window.label().into(), 0);
}

/// Moves the little one. It does that sixty times a second, so nothing else happens here.
#[tauri::command]
pub fn float_move(window: WebviewWindow, x: i32, y: i32) {
    if let (Some(h), "pet") = (hwnd(&window), window.label()) {
        unsafe {
            let _ = SetWindowPos(h, None, x, y, 0, 0, SWP_NOSIZE | SWP_NOACTIVATE | SWP_NOZORDER | SWP_ASYNCWINDOWPOS);
        }
    }
}

/// The island takes a message, if it is there to be seen.
pub fn note(app: &AppHandle, title: &str, body: &str) -> bool {
    if QUIET.load(Ordering::Relaxed) {
        app.state::<Floats>().later.lock().unwrap().push((title.into(), body.into()));
        return true;
    }
    let _ = app.emit("note", json!({ "title": title, "body": body }));
    let seen = app.state::<Floats>().solid.lock().unwrap().contains_key("island");
    seen && app.get_webview_window("island").is_some()
}

fn through(h: HWND, on: bool) {
    let bits = (WS_EX_TRANSPARENT | WS_EX_LAYERED).0 as isize;
    unsafe {
        let now = GetWindowLongPtrW(h, GWL_EXSTYLE);
        let then = if on { now | bits } else { now & !bits };
        if then != now {
            SetWindowLongPtrW(h, GWL_EXSTYLE, then);
        }
    }
}

/// Puts the island in the middle of the upper edge.
fn top(h: HWND, m: &tauri::Monitor) {
    let mut r = RECT::default();
    if unsafe { GetWindowRect(h, &mut r) }.is_err() {
        return;
    }
    let (x, y) = (m.position().x + (m.size().width as i32 - (r.right - r.left)) / 2, m.work_area().position.y);
    if (r.left, r.top) != (x, y) {
        unsafe {
            let _ = SetWindowPos(h, None, x, y, 0, 0, SWP_NOSIZE | SWP_NOACTIVATE | SWP_NOZORDER | SWP_ASYNCWINDOWPOS);
        }
    }
}

/// Once a second: are they where they belong, and is it a moment to be seen at all?
fn second(app: &AppHandle) {
    let quiet = desk::user_busy();
    if QUIET.swap(quiet, Ordering::Relaxed) != quiet {
        let held = if quiet { vec![] } else { std::mem::take(&mut *app.state::<Floats>().later.lock().unwrap()) };
        for (title, body) in held {
            let _ = crate::notify(app.clone(), title, body);
        }
    }
    let state = app.state::<Floats>();
    let wanted = *state.wanted.lock().unwrap();
    for (label, on) in LABELS.into_iter().zip(wanted) {
        let Some(w) = app.get_webview_window(label).filter(|_| on) else { continue };
        let Some(h) = hwnd(&w) else { continue };
        if unsafe { IsWindowVisible(h) }.as_bool() == quiet {
            let _ = unsafe { ShowWindowAsync(h, if quiet { SW_HIDE } else { SW_SHOWNOACTIVATE }) };
        }
        if quiet {
            state.silent.lock().unwrap().insert(label.into(), 0);
            continue;
        }
        unsafe {
            let _ = SetWindowPos(h, Some(HWND_TOPMOST), 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_ASYNCWINDOWPOS);
        }
        // A page that hung or died is put back.
        let lost = {
            let mut silent = state.silent.lock().unwrap();
            let n = silent.entry(label.into()).or_default();
            *n += 1;
            *n > 60
        };
        if lost {
            state.silent.lock().unwrap().insert(label.into(), 0);
            state.solid.lock().unwrap().remove(label);
            let _ = w.destroy();
            let again = app.clone();
            tauri::async_runtime::spawn(async move {
                tokio::time::sleep(Duration::from_millis(800)).await;
                if app_wants(&again, label) {
                    if let Err(e) = build(&again, label) {
                        eprintln!("{label}: {e}");
                    }
                }
            });
            continue;
        }
        if label == "island" {
            if let Ok(Some(m)) = app.primary_monitor() {
                top(h, &m);
            }
        }
    }
}

fn app_wants(app: &AppHandle, label: &str) -> bool {
    let w = *app.state::<Floats>().wanted.lock().unwrap();
    LABELS.iter().position(|l| *l == label).is_some_and(|i| w[i]) && app.get_webview_window(label).is_none()
}

pub fn start(app: AppHandle) {
    let music = app.clone();
    std::thread::spawn(move || watch_music(music));
    std::thread::spawn(move || {
        let mut told = Value::Null;
        for n in 0u64.. {
            std::thread::sleep(Duration::from_millis(33));
            if n % 30 == 0 {
                second(&app);
            }
            if QUIET.load(Ordering::Relaxed) {
                continue;
            }
            let mut at = POINT::default();
            if unsafe { GetCursorPos(&mut at) }.is_err() {
                continue;
            }
            let solid = app.state::<Floats>().solid.lock().unwrap().clone();
            for (label, parts) in &solid {
                let Some(h) = app.get_webview_window(label).as_ref().and_then(hwnd) else { continue };
                let mut r = RECT::default();
                if unsafe { GetWindowRect(h, &mut r) }.is_ok() {
                    let (x, y) = ((at.x - r.left) as f64, (at.y - r.top) as f64);
                    through(h, !parts.iter().any(|p| x >= p[0] && y >= p[1] && x < p[2] && y < p[3]));
                }
            }
            // What the little one has to know about its world.
            if n % 60 == 0 {
                told = Value::Null; // a page that has just opened knows nothing yet
            }
            if n % 4 == 0 && app.get_webview_window("pet").is_some() {
                if let Ok(Some(m)) = app.primary_monitor() {
                    let (p, s, a) = (*m.position(), *m.size(), *m.work_area());
                    let front = screen::front((p.x, p.y, s.width, s.height)).map(|f| f.1);
                    let now = json!({ "cursor": [at.x, at.y], "front": front, "area": [a.position.x, a.position.y, a.position.x + a.size.width as i32, a.position.y + a.size.height as i32] });
                    if now != told {
                        let _ = app.emit_to("pet", "desk", &now);
                        told = now;
                    }
                }
            }
        }
    });
}

// ---------------------------------------------------------------- music

fn session() -> windows::core::Result<Session> {
    Sessions::RequestAsync()?.join()?.GetCurrentSession()
}

fn playing() -> windows::core::Result<Value> {
    let s = session()?;
    let p = s.TryGetMediaPropertiesAsync()?.join()?;
    let on = s.GetPlaybackInfo()?.PlaybackStatus()? == Status::Playing;
    let t = s.GetTimelineProperties()?;
    // Programs tell their position only now and then.
    let unix = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap_or_default().as_secs_f64();
    let since = unix - (t.LastUpdatedTime()?.UniversalTime as f64 / 1e7 - 11_644_473_600.0);
    let (at, end) = (t.Position()?.Duration as f64 / 1e7, t.EndTime()?.Duration as f64 / 1e7);
    let at = if on && (0.0..36_000.0).contains(&since) { at + since } else { at };
    Ok(json!({ "title": p.Title()?.to_string(), "artist": p.Artist()?.to_string(), "playing": on, "at": at.min(end).max(0.0), "end": end }))
}

fn watch_music(app: AppHandle) {
    let mut had = false;
    loop {
        std::thread::sleep(Duration::from_millis(1500));
        if QUIET.load(Ordering::Relaxed) || app.state::<Floats>().solid.lock().unwrap().is_empty() {
            continue;
        }
        let now = playing().ok().filter(|m| m["title"].as_str().is_some_and(|t| !t.is_empty()));
        if now.is_some() || had {
            let _ = app.emit("music", &now);
        }
        had = now.is_some();
    }
}

/// The picture of what is playing.
#[tauri::command]
pub async fn music_cover() -> Option<String> {
    let read = || -> windows::core::Result<String> {
        let s = session()?.TryGetMediaPropertiesAsync()?.join()?.Thumbnail()?.OpenReadAsync()?.join()?;
        let n = (s.Size()? as u32).min(3_000_000);
        let kind = s.ContentType()?.to_string();
        let r = DataReader::CreateDataReader(&s)?;
        r.LoadAsync(n)?.join()?;
        let mut buf = vec![0; n as usize];
        r.ReadBytes(&mut buf)?;
        let kind = if kind.starts_with("image/") && !kind.contains("svg") { kind } else { "image/jpeg".into() };
        Ok(format!("data:{kind};base64,{}", base64::engine::general_purpose::STANDARD.encode(buf)))
    };
    tokio::task::spawn_blocking(move || read().ok()).await.ok().flatten()
}

/// Opens the island to ask something, or closes it again. Without it, Iris itself opens.
pub fn ask(app: &AppHandle) {
    let there = app.state::<Floats>().solid.lock().unwrap().contains_key("island") && !QUIET.load(Ordering::Relaxed);
    match app.get_webview_window("island").filter(|_| there) {
        Some(w) => {
            let on = !w.is_focused().unwrap_or(false);
            if on {
                let _ = w.set_focus();
            }
            let _ = app.emit_to("island", "open", on);
        }
        None => crate::bring(app),
    }
}

#[tauri::command]
pub async fn island_open(app: AppHandle) {
    if app.get_webview_window("island").is_some_and(|w| w.is_focused().unwrap_or(false)) {
        return;
    }
    ask(&app);
}
