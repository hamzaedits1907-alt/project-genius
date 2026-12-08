//! Signing in with Google (in the browser, with PKCE) and Google Calendar. Tokens never reach the page.

use crate::{err, Res};
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use ring::rand::SecureRandom;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::AppHandle;
use tauri_plugin_dialog::DialogExt;
use tokio::io::{AsyncReadExt, AsyncWriteExt};

const MAIL: &str = "https://mail.google.com/";
const CALENDAR: &str = "https://www.googleapis.com/auth/calendar.events";
const TOKEN_URL: &str = "https://oauth2.googleapis.com/token";

static ACCESS: Mutex<Option<(String, Instant)>> = Mutex::new(None);

pub fn secret(name: &str) -> Res<keyring::Entry> {
    keyring::Entry::new("app.iris.assistant", name).map_err(err)
}
pub fn read_secret(name: &str) -> Option<Value> {
    serde_json::from_str(&secret(name).ok()?.get_password().ok()?).ok()
}
pub fn drop_secret(name: &str) -> Res<()> {
    match secret(name)?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(err(e)),
    }
}

fn http() -> Res<reqwest::Client> {
    reqwest::Client::builder().timeout(Duration::from_secs(30)).build().map_err(err)
}

pub fn email() -> Option<String> {
    Some(read_secret("google-token")?["email"].as_str()?.into())
}

/// `email` is null until Google is connected; `client` says whether Iris knows its Google app.
#[tauri::command]
pub fn google_status() -> Value {
    json!({ "client": read_secret("google-client").is_some(), "email": email() })
}

fn parse_client(text: &str) -> Res<Value> {
    let v: Value = serde_json::from_str(text).map_err(|_| "Bu dosya okunamadı.")?;
    match (v["installed"]["client_id"].as_str(), v["installed"]["client_secret"].as_str()) {
        (Some(id), Some(secret)) => Ok(json!({ "id": id, "secret": secret })),
        _ => Err("Bu doğru dosya değil. Google'da türü “Masaüstü uygulaması” olan istemciyi indir.".into()),
    }
}

/// Takes the client file that Google Cloud lets its owner download.
#[tauri::command]
pub async fn google_setup(app: AppHandle) -> Res<bool> {
    let Some(file) = app.dialog().file().add_filter("JSON", &["json"]).blocking_pick_file() else { return Ok(false) };
    let text = std::fs::read_to_string(file.into_path().map_err(err)?).map_err(err)?;
    secret("google-client")?.set_password(&parse_client(&text)?.to_string()).map_err(err)?;
    Ok(true)
}

pub fn random() -> Res<String> {
    let mut bytes = [0u8; 32];
    ring::rand::SystemRandom::new().fill(&mut bytes).map_err(|_| "no randomness")?;
    Ok(URL_SAFE_NO_PAD.encode(bytes))
}

fn challenge(verifier: &str) -> String {
    URL_SAFE_NO_PAD.encode(ring::digest::digest(&ring::digest::SHA256, verifier.as_bytes()))
}

/// Reads the answer out of the browser's request line. None: some other request, such as the icon.
fn parse_answer(request: &str, state: &str) -> Option<Res<String>> {
    let path = request.split_whitespace().nth(1)?;
    let url = reqwest::Url::parse(&format!("http://127.0.0.1{path}")).ok()?;
    let q: HashMap<_, _> = url.query_pairs().into_owned().collect();
    if q.get("state")? != state {
        return None;
    }
    Some(q.get("code").cloned().ok_or_else(|| "Google'da izin verilmedi.".into()))
}

async fn wait_for_code(listener: tokio::net::TcpListener, state: &str) -> Res<String> {
    loop {
        let (mut sock, _) = listener.accept().await.map_err(err)?;
        let mut buf = vec![0; 8192];
        let n = match tokio::time::timeout(Duration::from_secs(5), sock.read(&mut buf)).await {
            Ok(Ok(n)) => n,
            _ => continue,
        };
        let got = parse_answer(&String::from_utf8_lossy(&buf[..n]), state);
        let text = match &got {
            Some(Ok(_)) => "Tamam. Bu sekmeyi kapatıp Iris'e dönebilirsin.",
            Some(Err(_)) => "İzin verilmedi. Iris'e dönüp tekrar deneyebilirsin.",
            None => "",
        };
        let page = format!("<!doctype html><meta charset=utf-8><title>Iris</title><body style=\"background:#0d0d0e;color:#f3f1ec;font:24px sans-serif;display:grid;place-content:center;height:90vh\">{text}");
        let head = format!("HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n", page.len());
        let _ = sock.write_all((head + &page).as_bytes()).await;
        if let Some(r) = got {
            return r;
        }
    }
}

async fn token(form: &[(&str, &str)]) -> Res<Value> {
    let v: Value = http()?.post(TOKEN_URL).form(form).send().await.map_err(err)?.json().await.map_err(err)?;
    match v["error"].as_str() {
        Some(e) => Err(e.into()),
        None => Ok(v),
    }
}

fn keep(v: &Value) -> Res<String> {
    let access = v["access_token"].as_str().ok_or("no token")?.to_string();
    let until = Instant::now() + Duration::from_secs(v["expires_in"].as_u64().unwrap_or(3600).saturating_sub(120));
    *ACCESS.lock().unwrap() = Some((access.clone(), until));
    Ok(access)
}

#[tauri::command]
pub async fn google_connect() -> Res<String> {
    let client = read_secret("google-client").ok_or("no-client")?;
    let (id, client_secret) = (client["id"].as_str().unwrap_or(""), client["secret"].as_str().unwrap_or(""));
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.map_err(err)?;
    let back = format!("http://127.0.0.1:{}", listener.local_addr().map_err(err)?.port());
    let (verifier, state) = (random()?, random()?);
    let (scope, hash) = (format!("openid email {MAIL} {CALENDAR}"), challenge(&verifier));
    let params = [
        ("client_id", id), ("redirect_uri", back.as_str()), ("response_type", "code"), ("scope", scope.as_str()), ("state", state.as_str()),
        ("code_challenge", hash.as_str()), ("code_challenge_method", "S256"), ("access_type", "offline"), ("prompt", "consent"),
    ];
    let url = reqwest::Url::parse_with_params("https://accounts.google.com/o/oauth2/v2/auth", params).map_err(err)?;
    tauri_plugin_opener::open_url(url.as_str(), None::<&str>).map_err(err)?;
    let code = tokio::time::timeout(Duration::from_secs(300), wait_for_code(listener, &state)).await.map_err(|_| "Çok uzun sürdü. Tekrar dene.")??;
    let v = token(&[("client_id", id), ("client_secret", client_secret), ("code", &code), ("code_verifier", &verifier), ("grant_type", "authorization_code"), ("redirect_uri", &back)]).await?;
    let granted = v["scope"].as_str().unwrap_or("");
    if ![MAIL, CALENDAR].iter().all(|s| granted.split(' ').any(|g| g == *s)) {
        return Err("Google'da posta ve takvim kutularının ikisini de işaretlemen gerekiyor.".into());
    }
    // The id token came straight from Google over TLS, so its signature need not be checked.
    let claims: Option<Value> = v["id_token"].as_str().and_then(|t| t.split('.').nth(1)).and_then(|p| URL_SAFE_NO_PAD.decode(p).ok()).and_then(|b| serde_json::from_slice(&b).ok());
    let email = claims.as_ref().and_then(|c| c["email"].as_str()).ok_or("no address")?.to_string();
    let refresh = v["refresh_token"].as_str().ok_or("no refresh token")?;
    secret("google-token")?.set_password(&json!({ "email": email, "refresh": refresh }).to_string()).map_err(err)?;
    keep(&v)?;
    Ok(email)
}

pub async fn disconnect() -> Res<()> {
    if let Some(refresh) = read_secret("google-token").and_then(|v| v["refresh"].as_str().map(String::from)) {
        let _ = http()?.post("https://oauth2.googleapis.com/revoke").form(&[("token", refresh)]).send().await;
    }
    *ACCESS.lock().unwrap() = None;
    drop_secret("google-token")
}

pub async fn access() -> Res<String> {
    let cached = ACCESS.lock().unwrap().clone();
    if let Some((t, until)) = cached {
        if Instant::now() < until {
            return Ok(t);
        }
    }
    let (c, t) = (read_secret("google-client").ok_or("not-connected")?, read_secret("google-token").ok_or("not-connected")?);
    let s = |v: &Value, k: &str| v[k].as_str().unwrap_or("").to_string();
    let got = token(&[("client_id", &s(&c, "id")), ("client_secret", &s(&c, "secret")), ("refresh_token", &s(&t, "refresh")), ("grant_type", "refresh_token")]).await;
    match got {
        Err(e) if e == "invalid_grant" => {
            drop_secret("google-token")?;
            Err("not-connected".into())
        }
        r => keep(&r?),
    }
}

/// Events of the main calendar: GET lists, POST adds, PATCH changes, DELETE removes.
#[tauri::command]
pub async fn google_calendar(method: String, id: Option<String>, query: Option<HashMap<String, String>>, body: Option<Value>) -> Res<Value> {
    let mut url = reqwest::Url::parse("https://www.googleapis.com/calendar/v3/calendars/primary/events").map_err(err)?;
    if let Some(id) = &id {
        if id.is_empty() || !id.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-') {
            return Err("bad id".into());
        }
        url.path_segments_mut().map_err(|_| "bad url")?.push(id);
    }
    url.query_pairs_mut().extend_pairs(query.unwrap_or_default());
    let req = match method.as_str() {
        "GET" => http()?.get(url),
        "POST" => http()?.post(url),
        "PATCH" if id.is_some() => http()?.patch(url),
        "DELETE" if id.is_some() => http()?.delete(url),
        _ => return Err("bad method".into()),
    };
    let req = req.bearer_auth(access().await?);
    let resp = match body { Some(b) => req.json(&b), None => req }.send().await.map_err(err)?;
    let status = resp.status();
    let v: Value = resp.json().await.unwrap_or(Value::Null);
    // 410: it was already deleted.
    if !status.is_success() && status.as_u16() != 410 {
        return Err(format!("Google Takvim: {}", v["error"]["message"].as_str().unwrap_or(status.as_str())));
    }
    Ok(v)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pkce_matches_the_rfc_example() {
        assert_eq!(challenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"), "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
    }

    #[test]
    fn only_the_right_state_is_accepted() {
        assert_eq!(parse_answer("GET /?state=s&code=a%2Fb HTTP/1.1", "s"), Some(Ok("a/b".into())));
        assert_eq!(parse_answer("GET /?state=x&code=a HTTP/1.1", "s"), None);
        assert_eq!(parse_answer("GET /favicon.ico HTTP/1.1", "s"), None);
        assert!(parse_answer("GET /?state=s&error=access_denied HTTP/1.1", "s").unwrap().is_err());
    }

    #[test]
    fn only_desktop_clients() {
        assert!(parse_client(r#"{"web":{"client_id":"a","client_secret":"b"}}"#).is_err());
        assert_eq!(parse_client(r#"{"installed":{"client_id":"a","client_secret":"b"}}"#).unwrap()["id"], "a");
    }
}
