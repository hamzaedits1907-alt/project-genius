//! Messages to the person's phone over ntfy.sh, a free service without an account. Whoever knows the
//! long random topic can read along, so it is treated like a password.

use crate::{err, Res};
use serde_json::{json, Value};
use std::time::Duration;

fn check(topic: &str) -> Res<()> {
    let ok = topic.strip_prefix("iris-").is_some_and(|t| t.len() == 24 && t.chars().all(|c| c.is_ascii_alphanumeric()));
    if ok { Ok(()) } else { Err("bad topic".into()) }
}

fn client() -> Res<reqwest::Client> {
    reqwest::Client::builder().timeout(Duration::from_secs(15)).redirect(reqwest::redirect::Policy::none()).build().map_err(err)
}

/// `buttons`: label and what is sent back when it is pressed.
#[tauri::command]
pub async fn phone_send(topic: String, title: String, text: String, buttons: Vec<(String, String)>) -> Res<()> {
    check(&topic)?;
    let actions: Vec<Value> = buttons.into_iter().take(3).map(|(label, body)| json!({ "action": "http", "label": label, "url": format!("https://ntfy.sh/{topic}R"), "method": "POST", "body": body, "clear": true })).collect();
    let text: String = text.chars().take(1500).collect();
    let r = client()?.post("https://ntfy.sh/").json(&json!({ "topic": topic, "title": title, "message": text, "actions": actions })).send().await.map_err(err)?;
    r.error_for_status().map(|_| ()).map_err(err)
}

/// What came back from the phone since then (seconds).
#[tauri::command]
pub async fn phone_answers(topic: String, since: u64) -> Res<Vec<String>> {
    check(&topic)?;
    let r = client()?.get(format!("https://ntfy.sh/{topic}R/json?poll=1&since={since}")).send().await.map_err(err)?;
    let text = r.error_for_status().map_err(err)?.text().await.map_err(err)?;
    Ok(text.lines().filter_map(|l| serde_json::from_str::<Value>(l).ok()).filter_map(|v| v["message"].as_str().map(str::to_string)).collect())
}
