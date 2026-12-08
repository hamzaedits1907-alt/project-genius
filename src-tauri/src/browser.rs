//! Iris's own web browser: a separate window with its own cookies. It is steered over the DevTools
//! protocol inside this process, so nothing else on the computer can reach it. The pages in it get
//! no access to Iris (see capabilities/default.json) and cannot download anything.

use crate::{err, web, Res};
use serde_json::{json, Value};
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::time::Duration;
use tauri::webview::NewWindowResponse;
use tauri::{AppHandle, Manager, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder};
use webview2_com::CallDevToolsProtocolMethodCompletedHandler;
use windows::core::{HSTRING, PCWSTR};

const LABEL: &str = "browser";

/// Counts what is done in the browser, so that a page nobody uses any more can be put to sleep.
static USED: AtomicU32 = AtomicU32::new(0);

async fn cdp(w: &WebviewWindow, method: &str, params: Value) -> Res<Value> {
    let nr = USED.fetch_add(1, Ordering::SeqCst) + 1;
    if ASLEEP.swap(false, Ordering::SeqCst) {
        raw(w, "Page.setWebLifecycleState", json!({ "state": "active" })).await?;
    }
    let w2 = w.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(Duration::from_secs(120)).await;
        // Hidden and left alone, a page with films or advertisements would keep the computer busy for ever.
        if USED.load(Ordering::SeqCst) == nr && !w2.is_visible().unwrap_or(true) && raw(&w2, "Page.setWebLifecycleState", json!({ "state": "frozen" })).await.is_ok() {
            ASLEEP.store(true, Ordering::SeqCst);
        }
    });
    raw(w, method, params).await
}
static ASLEEP: AtomicBool = AtomicBool::new(false);

async fn raw(w: &WebviewWindow, method: &str, params: Value) -> Res<Value> {
    let (tx, rx) = tokio::sync::oneshot::channel::<Res<String>>();
    let (method, params) = (HSTRING::from(method), HSTRING::from(params.to_string()));
    w.with_webview(move |v| unsafe {
        let done = CallDevToolsProtocolMethodCompletedHandler::create(Box::new(move |status, json| {
            let _ = tx.send(status.map(|_| json).map_err(err));
            Ok(())
        }));
        // If this fails the handler is dropped, and so is tx: the wait below ends.
        if let Ok(core) = v.controller().CoreWebView2() {
            let _ = core.CallDevToolsProtocolMethod(PCWSTR(method.as_ptr()), PCWSTR(params.as_ptr()), &done);
        }
    })
    .map_err(err)?;
    let json = tokio::time::timeout(Duration::from_secs(20), rx).await.map_err(|_| "the browser did not answer")?.map_err(|_| "the browser is gone")??;
    serde_json::from_str(&json).map_err(err)
}

fn existing(app: &AppHandle) -> Res<WebviewWindow> {
    app.get_webview_window(LABEL).ok_or_else(|| "no page is open".into())
}

fn window(app: &AppHandle) -> Res<WebviewWindow> {
    if let Some(w) = app.get_webview_window(LABEL) {
        return Ok(w);
    }
    let popups = app.clone();
    WebviewWindowBuilder::new(app, LABEL, WebviewUrl::External(Url::parse("about:blank").map_err(err)?))
        .title("Iris'in tarayıcısı")
        .inner_size(1180.0, 800.0)
        .center()
        .visible(false)
        .focused(false)
        .data_directory(app.path().app_local_data_dir().map_err(err)?.join("browser"))
        .additional_browser_args("--disable-features=msWebOOUI,msPdfOOUI,CalculateNativeWinOcclusion --mute-audio")
        .on_navigation(|u| u.as_str() == "about:blank" || web::shape_ok(u))
        .on_download(|_, _| false)
        // What wants a new window opens in this one.
        .on_new_window(move |u, _| {
            if web::shape_ok(&u) {
                let app = popups.clone();
                tauri::async_runtime::spawn(async move {
                    if let Ok(w) = existing(&app) {
                        let _ = cdp(&w, "Page.navigate", json!({ "url": u.as_str() })).await;
                    }
                });
            }
            NewWindowResponse::Deny
        })
        .build()
        .map_err(err)
}

/// Runs a script in a world of its own: the page can neither see nor change it.
async fn run(w: &WebviewWindow, script: &str) -> Res<Value> {
    let tree = cdp(w, "Page.getFrameTree", json!({})).await?;
    let world = cdp(w, "Page.createIsolatedWorld", json!({ "frameId": tree["frameTree"]["frame"]["id"], "worldName": "iris" })).await?;
    let r = cdp(w, "Runtime.evaluate", json!({ "expression": script, "contextId": world["executionContextId"], "returnByValue": true, "awaitPromise": true })).await?;
    match r.get("exceptionDetails") {
        Some(e) => Err(e["exception"]["description"].as_str().unwrap_or("script error").lines().next().unwrap_or_default().to_string()),
        None => Ok(r["result"]["value"].clone()),
    }
}

/// Waits until the page has loaded and stopped changing.
async fn settle(w: &WebviewWindow) {
    let mut last = Value::Null;
    // Four seconds at most: pages with advertisements never stop.
    let end = tokio::time::Instant::now() + Duration::from_secs(4);
    while tokio::time::Instant::now() < end {
        tokio::time::sleep(Duration::from_millis(300)).await;
        let now = run(w, "document.readyState === 'complete' ? location.href + document.body?.innerText.length : ''").await.unwrap_or_default();
        if now.as_str().is_some_and(|s| !s.is_empty()) && now == last {
            return;
        }
        last = now;
    }
}

const READ: &str = include_str!("browser.js");

async fn read(w: &WebviewWindow, from: u32) -> Res<Value> {
    run(w, &format!("({READ}).read({from})")).await
}

#[tauri::command]
pub async fn browser_open(app: AppHandle, url: String) -> Res<Value> {
    let url = Url::parse(url.trim()).or_else(|_| Url::parse(&format!("https://{}", url.trim()))).map_err(err)?;
    web::public(&url).await?;
    let w = window(&app)?;
    let r = cdp(&w, "Page.navigate", json!({ "url": url.as_str() })).await?;
    if let Some(e) = r["errorText"].as_str().filter(|e| !e.is_empty() && *e != "net::ERR_ABORTED") {
        return Err(format!("the page did not open: {e}"));
    }
    settle(&w).await;
    read(&w, 0).await
}

#[tauri::command]
pub async fn browser_read(app: AppHandle, from: u32) -> Res<Value> {
    read(&existing(&app)?, from).await
}

/// click, type, select, scroll, back. `name` is what the person or the rules agreed to: the thing must still be called that.
#[tauri::command]
pub async fn browser_do(app: AppHandle, action: String, nr: u32, name: String, text: String) -> Res<Value> {
    let w = existing(&app)?;
    let arg = |s: &str| Value::from(s).to_string();
    match action.as_str() {
        "back" => {
            run(&w, "history.back()").await?;
        }
        "scroll" => {
            run(&w, &format!("scrollBy(0, innerHeight * {})", if text == "up" { -0.8 } else { 0.8 })).await?;
        }
        "select" => {
            run(&w, &format!("({READ}).select({nr}, {}, {})", arg(&name), arg(&text))).await?;
        }
        "click" | "type" => {
            let at = run(&w, &format!("({READ}).aim({nr}, {}, {})", arg(&name), action == "type")).await?;
            for (kind, n) in [("mouseMoved", 0), ("mousePressed", 1), ("mouseReleased", 1)] {
                cdp(&w, "Input.dispatchMouseEvent", json!({ "type": kind, "x": at["x"], "y": at["y"], "button": if n == 1 { "left" } else { "none" }, "clickCount": n })).await?;
            }
            if action == "type" {
                run(&w, &format!("({READ}).clear({nr})")).await?;
                if text.is_empty() {
                    run(&w, "document.execCommand('delete')").await?;
                } else {
                    cdp(&w, "Input.insertText", json!({ "text": text })).await?;
                }
            }
        }
        _ => return Err("unknown action".into()),
    }
    settle(&w).await;
    read(&w, 0).await
}

async fn enter(w: &WebviewWindow) -> Res<()> {
    for kind in ["keyDown", "keyUp"] {
        cdp(w, "Input.dispatchKeyEvent", json!({ "type": kind, "key": "Enter", "code": "Enter", "windowsVirtualKeyCode": 13, "text": "\r" })).await?;
    }
    Ok(())
}

/// Enter in a message box that holds exactly what the person agreed to.
#[tauri::command]
pub async fn browser_send(app: AppHandle, nr: u32, name: String, text: String) -> Res<Value> {
    let w = existing(&app)?;
    run(&w, &format!("({READ}).send({nr}, {}, {})", Value::from(name), Value::from(text))).await?;
    enter(&w).await?;
    settle(&w).await;
    read(&w, 0).await
}

/// Enter in a search box, and only there.
#[tauri::command]
pub async fn browser_search(app: AppHandle, nr: u32) -> Res<Value> {
    let w = existing(&app)?;
    run(&w, &format!("({READ}).search({nr})")).await?;
    enter(&w).await?;
    settle(&w).await;
    read(&w, 0).await
}

#[tauri::command]
pub async fn browser_shot(app: AppHandle) -> Res<String> {
    let w = existing(&app)?;
    // Never a picture of a page where someone signs in or pays.
    if run(&w, &format!("({READ}).secret()")).await? != Value::Bool(false) {
        return Err("this page has private fields".into());
    }
    let r = cdp(&w, "Page.captureScreenshot", json!({ "format": "jpeg", "quality": 60 })).await?;
    Ok(format!("data:image/jpeg;base64,{}", r["data"].as_str().ok_or("no picture")?))
}

/// The person takes over, or gives it back.
#[tauri::command]
pub async fn browser_show(app: AppHandle, on: bool) -> Res<()> {
    let w = existing(&app)?;
    if !on {
        w.hide().map_err(err)?;
        // From now on it may fall asleep.
        return cdp(&w, "Page.getFrameTree", json!({})).await.map(|_| ());
    }
    // Wakes it, if it sleeps.
    cdp(&w, "Page.getFrameTree", json!({})).await?;
    w.unminimize().map_err(err)?;
    w.show().map_err(err)?;
    w.set_focus().map_err(err)
}

/// Signs out everywhere.
#[tauri::command]
pub async fn browser_clear(app: AppHandle) -> Res<()> {
    let w = window(&app)?;
    w.clear_all_browsing_data().map_err(err)?;
    cdp(&w, "Page.navigate", json!({ "url": "about:blank" })).await.map(|_| ())
}
