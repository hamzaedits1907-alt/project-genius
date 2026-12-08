//! Mail over IMAP and SMTP, the same way for both accounts: "google" signs in with Google's token, "iris" with a password.

use crate::google::{self, drop_secret, read_secret, secret};
use crate::{err, Res};
use async_imap::{Client, Session};
use base64::{engine::general_purpose::STANDARD, Engine};
use futures_util::TryStreamExt;
use lettre::message::{header, Attachment, Mailbox, Mailboxes, MultiPart, SinglePart};
use lettre::transport::smtp::authentication::{Credentials, Mechanism};
use lettre::{AsyncSmtpTransport, AsyncTransport, Message, Tokio1Executor};
use mail_parser::MessageParser;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::sync::Arc;
use std::time::Duration;
use tauri::{AppHandle, State};
use tauri_plugin_dialog::DialogExt;
use tokio::io::{AsyncRead, AsyncWrite};
use tokio::net::TcpStream;
use tokio_rustls::rustls;

pub trait Io: AsyncRead + AsyncWrite + Unpin + Send + std::fmt::Debug {}
impl<T: AsyncRead + AsyncWrite + Unpin + Send + std::fmt::Debug> Io for T {}
type Imap = Session<Box<dyn Io>>;

const PAGE: usize = 50;
// The start of each message is enough for the sender, the subject and a preview.
const ROW: &str = "(UID FLAGS INTERNALDATE BODY.PEEK[]<0.12000>)";
const SLOW: &str = "Posta sunucusu çok yavaş. Tekrar dene.";

/// Open connections by account, so that not every click has to sign in again.
#[derive(Default)]
pub struct Open(tokio::sync::Mutex<HashMap<String, Imap>>);

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Server {
    email: String,
    password: String,
    imap: String,
    smtp: String,
    smtp_port: u16,
}

struct Login {
    server: Server,
    /// The password is a Google token.
    token: bool,
}

async fn login(account: &str) -> Res<Login> {
    match account {
        "google" => Ok(Login {
            token: true,
            server: Server { email: google::email().ok_or("not-connected")?, password: google::access().await?, imap: "imap.gmail.com".into(), smtp: "smtp.gmail.com".into(), smtp_port: 465 },
        }),
        "iris" => Ok(Login { token: false, server: serde_json::from_value(read_secret("mail").ok_or("not-connected")?).map_err(err)? }),
        _ => Err("unknown account".into()),
    }
}

struct XOauth2(String);
impl async_imap::Authenticator for XOauth2 {
    type Response = String;
    fn process(&mut self, _: &[u8]) -> String {
        std::mem::take(&mut self.0) // a second challenge carries the error and wants an empty answer
    }
}

async fn sign_in(stream: Box<dyn Io>, l: &Login) -> Res<Imap> {
    let mut client = Client::new(stream);
    client.read_response().await.map_err(err)?.ok_or("Posta sunucusu cevap vermedi.")?;
    let s = &l.server;
    let done = if l.token {
        client.authenticate("XOAUTH2", XOauth2(format!("user={}\x01auth=Bearer {}\x01\x01", s.email, s.password))).await
    } else {
        client.login(&s.email, &s.password).await
    };
    done.map_err(|(e, _)| format!("Posta sunucusu girişi kabul etmedi ({e})."))
}

async fn connect(l: &Login) -> Res<Imap> {
    let host = &l.server.imap;
    let go = async {
        let tcp = TcpStream::connect((host.as_str(), 993)).await.map_err(|e| format!("{host} sunucusuna ulaşılamadı ({e})."))?;
        let roots = rustls::RootCertStore { roots: webpki_roots::TLS_SERVER_ROOTS.to_vec() };
        let config = rustls::ClientConfig::builder_with_provider(Arc::new(rustls::crypto::ring::default_provider()))
            .with_safe_default_protocol_versions()
            .map_err(err)?
            .with_root_certificates(roots)
            .with_no_client_auth();
        let name = rustls::pki_types::ServerName::try_from(host.clone()).map_err(err)?;
        let tls = tokio_rustls::TlsConnector::from(Arc::new(config)).connect(name, tcp).await.map_err(err)?;
        sign_in(Box::new(tls), l).await
    };
    tokio::time::timeout(Duration::from_secs(25), go).await.map_err(|_| SLOW)?
}

async fn take(open: &Open, account: &str) -> Res<Imap> {
    let kept = open.0.lock().await.remove(account);
    if let Some(mut s) = kept {
        if matches!(tokio::time::timeout(Duration::from_secs(5), s.noop()).await, Ok(Ok(()))) {
            return Ok(s);
        }
    }
    connect(&login(account).await?).await
}

/// Runs work on a connection, which is kept only if the work succeeded.
macro_rules! with {
    ($open:expr, $account:expr, |$s:ident| $work:expr) => {{
        let mut session = take(&$open, &$account).await?;
        let $s = &mut session;
        let done: Res<_> = tokio::time::timeout(Duration::from_secs(60), async { $work }).await.map_err(|_| SLOW.to_string())?;
        let done = done?;
        $open.0.lock().await.insert($account.clone(), session);
        done
    }};
}

// ---------------------------------------------------------------- accounts

fn smtp(l: &Login) -> Res<AsyncSmtpTransport<Tokio1Executor>> {
    let s = &l.server;
    let b = if s.smtp_port == 465 { AsyncSmtpTransport::<Tokio1Executor>::relay(&s.smtp) } else { AsyncSmtpTransport::<Tokio1Executor>::starttls_relay(&s.smtp) };
    let b = b.map_err(err)?.port(s.smtp_port).timeout(Some(Duration::from_secs(40))).credentials(Credentials::new(s.email.clone(), s.password.clone()));
    Ok(if l.token { b.authentication(vec![Mechanism::Xoauth2]) } else { b }.build())
}

#[tauri::command]
pub fn mail_account(account: String) -> Option<String> {
    if account == "google" { google::email() } else { Some(read_secret("mail")?["email"].as_str()?.into()) }
}

/// Keeps the account only after both servers have accepted it.
#[tauri::command]
pub async fn mail_connect(open: State<'_, Open>, server: Server) -> Res<()> {
    let l = Login { server, token: false };
    let s = connect(&l).await?;
    smtp(&l)?.test_connection().await.map_err(|e| format!("Gönderme sunucusu kabul etmedi ({e})."))?;
    secret("mail")?.set_password(&serde_json::to_string(&l.server).map_err(err)?).map_err(err)?;
    open.0.lock().await.insert("iris".into(), s);
    Ok(())
}

#[tauri::command]
pub async fn mail_disconnect(open: State<'_, Open>, account: String) -> Res<()> {
    open.0.lock().await.remove(&account);
    if account == "google" { google::disconnect().await } else { drop_secret("mail") }
}

// ---------------------------------------------------------------- reading

/// Folder names travel in IMAP's own UTF-7.
fn decode_name(s: &str) -> String {
    let mut out = String::new();
    let mut rest = s;
    while let Some(at) = rest.find('&') {
        out.push_str(&rest[..at]);
        let Some(len) = rest[at..].find('-') else { return s.into() };
        let code = &rest[at + 1..at + len];
        if code.is_empty() {
            out.push('&');
        } else {
            let Ok(bytes) = base64::engine::general_purpose::STANDARD_NO_PAD.decode(code.replace(',', "/")) else { return s.into() };
            let units: Vec<u16> = bytes.chunks_exact(2).map(|b| u16::from_be_bytes([b[0], b[1]])).collect();
            out.push_str(&String::from_utf16_lossy(&units));
        }
        rest = &rest[at + len + 1..];
    }
    out + rest
}

/// What a folder is for, from what the server says or else from its usual names.
fn role(name: &str, attributes: &str) -> Option<&'static str> {
    if name.eq_ignore_ascii_case("INBOX") {
        return Some("inbox");
    }
    for (flag, role) in [("Sent", "sent"), ("Trash", "trash"), ("Junk", "spam"), ("Drafts", "drafts"), ("Archive", "archive"), ("All", "archive"), ("Flagged", "starred")] {
        if attributes.split_whitespace().any(|a| a == flag) {
            return Some(role);
        }
    }
    let full = decode_name(name).to_lowercase();
    Some(match full.rsplit(['/', '.']).next().unwrap_or("") {
        "sent" | "sent items" | "sent messages" | "gesendet" | "gesendete objekte" => "sent",
        "trash" | "deleted" | "deleted items" | "deleted messages" | "papierkorb" | "gelöscht" => "trash",
        "spam" | "junk" | "bulk" | "bulk mail" | "spamverdacht" => "spam",
        "drafts" | "draft" | "entwürfe" => "drafts",
        "archive" | "archiv" => "archive",
        _ => return None,
    })
}

async fn folders(s: &mut Imap) -> Res<Vec<Value>> {
    let names: Vec<_> = s.list(Some(""), Some("*")).await.map_err(err)?.try_collect().await.map_err(err)?;
    let unread = s.status("INBOX", "(UNSEEN)").await.map_err(err)?.unseen.unwrap_or(0);
    let mut all = Vec::new();
    for n in &names {
        let attributes = n.attributes().iter().map(|a| format!("{a:?}")).collect::<Vec<_>>().join(" ");
        let role = role(n.name(), &attributes);
        if !attributes.contains("NoSelect") {
            all.push(json!({ "id": n.name(), "name": decode_name(n.name()), "role": role, "unread": if role == Some("inbox") { unread } else { 0 } }));
        }
    }
    Ok(all)
}

fn person(m: mail_parser::Mailbox) -> Value {
    json!({ "name": m.name().unwrap_or(""), "email": m.address().unwrap_or("") })
}

fn row(f: &async_imap::types::Fetch) -> Option<Value> {
    use async_imap::types::Flag;
    let m = MessageParser::new().parse(f.body()?)?;
    let has = |x: Flag| f.flags().any(|y| y == x);
    let preview = m.body_preview(200).unwrap_or_default().split_whitespace().collect::<Vec<_>>().join(" ");
    Some(json!({
        "uid": f.uid?,
        "from": m.from().and_then(|a| a.first()).map(person),
        "to": m.to().and_then(|a| a.first()).map(person),
        "subject": m.subject().unwrap_or(""),
        "date": f.internal_date().map(|d| d.timestamp()).or(m.date().map(|d| d.to_timestamp())).unwrap_or(0) * 1000,
        "seen": has(Flag::Seen),
        "starred": has(Flag::Flagged),
        "preview": preview,
    }))
}

fn search_text(query: &str, gmail: bool) -> String {
    let q = query.chars().filter(|c| !c.is_control()).collect::<String>().replace('\\', "\\\\").replace('"', "\\\"");
    let charset = if q.is_ascii() { "" } else { "CHARSET UTF-8 " };
    match (query, gmail) {
        ("is:starred", false) => "FLAGGED".into(),
        ("is:unread", false) => "UNSEEN".into(),
        (_, true) => format!("{charset}X-GM-RAW \"{q}\""),
        _ => format!("{charset}TEXT \"{q}\""),
    }
}

async fn list(s: &mut Imap, folder: &str, query: &str, skip: usize, gmail: bool) -> Res<Value> {
    let exists = s.examine(folder).await.map_err(err)?.exists as usize;
    let (total, got): (usize, Vec<_>) = if query.is_empty() {
        let hi = exists.saturating_sub(skip);
        if hi == 0 {
            return Ok(json!({ "total": exists, "items": [] }));
        }
        let lo = hi.saturating_sub(PAGE - 1).max(1);
        (exists, s.fetch(format!("{lo}:{hi}"), ROW).await.map_err(err)?.try_collect().await.map_err(err)?)
    } else {
        let mut uids: Vec<u32> = s.uid_search(search_text(query, gmail)).await.map_err(err)?.into_iter().collect();
        uids.sort_unstable_by(|a, b| b.cmp(a));
        let some: Vec<String> = uids.iter().skip(skip).take(PAGE).map(u32::to_string).collect();
        if some.is_empty() {
            return Ok(json!({ "total": uids.len(), "items": [] }));
        }
        (uids.len(), s.uid_fetch(some.join(","), ROW).await.map_err(err)?.try_collect().await.map_err(err)?)
    };
    let mut items: Vec<Value> = got.iter().filter_map(row).collect();
    items.sort_by_key(|v| std::cmp::Reverse(v["date"].as_i64()));
    Ok(json!({ "total": total, "items": items }))
}

async fn raw(s: &mut Imap, folder: &str, uid: u32) -> Res<Vec<u8>> {
    s.select(folder).await.map_err(err)?;
    let got: Vec<_> = s.uid_fetch(uid.to_string(), "(UID BODY.PEEK[])").await.map_err(err)?.try_collect().await.map_err(err)?;
    got.iter().find_map(|f| f.body()).map(<[u8]>::to_vec).ok_or("Bu ileti artık burada değil.".into())
}

async fn flag(s: &mut Imap, uid: u32, change: &str) -> Res<()> {
    let _: Vec<_> = s.uid_store(uid.to_string(), change).await.map_err(err)?.try_collect().await.map_err(err)?;
    Ok(())
}

fn message(bytes: &[u8]) -> Res<Value> {
    let m = MessageParser::new().parse(bytes).ok_or("Bu ileti okunamadı.")?;
    let people = |l: Option<mail_parser::AddressList>| l.map(|l| l.mailboxes().map(person).collect::<Vec<_>>()).unwrap_or_default();
    let has_html = m.parts().any(|p| p.is_content_type("text", "html") && p.in_html_body());
    let mut html = if has_html { m.body_html(0).map(|h| h.into_owned()) } else { None };
    let mut files = Vec::new();
    for (i, p) in m.attachments().enumerate() {
        let mime = p.content_type().map(|c| format!("{}/{}", c.ctype(), c.subtype().unwrap_or("octet-stream")).to_lowercase()).unwrap_or_default();
        let cid = p.content_id().map(|c| format!("cid:{}", c.trim_matches(['<', '>'])));
        match (&mut html, cid) {
            // A picture inside the text.
            (Some(h), Some(cid)) if mime.starts_with("image/") && h.contains(&cid) => *h = h.replace(&cid, &format!("data:{mime};base64,{}", STANDARD.encode(p.decoded()))),
            _ => files.push(json!({ "index": i, "name": p.attachment_name().unwrap_or("ek"), "size": p.decoded_len() })),
        }
    }
    Ok(json!({
        "from": m.from().and_then(|a| a.first()).map(person),
        "replyTo": m.reply_to().and_then(|a| a.first()).map(person),
        "to": people(m.to()),
        "cc": people(m.cc()),
        "subject": m.subject().unwrap_or(""),
        "date": m.date().map(|d| d.to_timestamp() * 1000).unwrap_or(0),
        "messageId": m.message_id(),
        "html": html,
        "text": m.body_text(0).unwrap_or_default(),
        "files": files,
    }))
}

#[tauri::command]
pub async fn mail_folders(open: State<'_, Open>, account: String) -> Res<Vec<Value>> {
    Ok(with!(open, account, |s| folders(s).await))
}

#[tauri::command]
pub async fn mail_list(open: State<'_, Open>, account: String, folder: String, query: String, skip: usize) -> Res<Value> {
    let gmail = account == "google";
    Ok(with!(open, account, |s| list(s, &folder, query.trim(), skip, gmail).await))
}

#[tauri::command]
pub async fn mail_read(open: State<'_, Open>, account: String, folder: String, uid: u32) -> Res<Value> {
    let bytes = with!(open, account, |s| {
        let b = raw(s, &folder, uid).await?;
        flag(s, uid, "+FLAGS (\\Seen)").await?;
        Ok(b)
    });
    message(&bytes)
}

#[tauri::command]
pub async fn mail_flag(open: State<'_, Open>, account: String, folder: String, uid: u32, name: String, on: bool) -> Res<()> {
    let name = match name.as_str() {
        "seen" => "\\Seen",
        "starred" => "\\Flagged",
        _ => return Err("bad flag".into()),
    };
    with!(open, account, |s| {
        s.select(&folder).await.map_err(err)?;
        flag(s, uid, &format!("{}FLAGS ({name})", if on { '+' } else { '-' })).await
    });
    Ok(())
}

#[tauri::command]
pub async fn mail_move(open: State<'_, Open>, account: String, folder: String, uid: u32, to: String) -> Res<()> {
    with!(open, account, |s| {
        s.select(&folder).await.map_err(err)?;
        s.uid_mv(uid.to_string(), &to).await.map_err(err)
    });
    Ok(())
}

#[tauri::command]
pub async fn mail_save_file(app: AppHandle, open: State<'_, Open>, account: String, folder: String, uid: u32, index: usize) -> Res<bool> {
    let bytes = with!(open, account, |s| raw(s, &folder, uid).await);
    let (name, data) = {
        let m = MessageParser::new().parse(&bytes).ok_or("Bu ileti okunamadı.")?;
        let part = m.attachments().nth(index).ok_or("Ek bulunamadı.")?;
        let name: String = part.attachment_name().unwrap_or("ek").chars().map(|c| if c.is_control() || "\\/:*?\"<>|".contains(c) { '_' } else { c }).collect();
        (name, part.decoded().into_owned())
    };
    let Some(path) = app.dialog().file().set_file_name(name).blocking_save_file() else { return Ok(false) };
    std::fs::write(path.into_path().map_err(err)?, data).map_err(err)?;
    Ok(true)
}

// ---------------------------------------------------------------- sending

#[derive(Deserialize)]
pub struct File {
    name: String,
    mime: String,
    /// base64
    data: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Draft {
    to: String,
    #[serde(default)]
    cc: String,
    subject: String,
    text: String,
    in_reply_to: Option<String>,
    #[serde(default)]
    files: Vec<File>,
}

fn compose(from: &str, name: &str, d: &Draft) -> Res<Message> {
    let from = Mailbox::new((!name.is_empty()).then(|| name.into()), from.parse().map_err(err)?);
    let people = |s: &str| s.replace(';', ",").trim().trim_end_matches(',').parse::<Mailboxes>().map_err(|_| format!("Bu adres doğru görünmüyor: {s}"));
    // lettre's own id would contain the computer's name.
    let id = format!("<{}@{}>", google::random()?, from.email.domain());
    let mut b = Message::builder().from(from).mailbox(header::To::from(people(&d.to)?)).subject(d.subject.replace(['\r', '\n'], " ")).message_id(Some(id));
    if !d.cc.trim().is_empty() {
        b = b.mailbox(header::Cc::from(people(&d.cc)?));
    }
    if let Some(r) = d.in_reply_to.as_ref().filter(|r| !r.chars().any(char::is_control)) {
        let r = format!("<{}>", r.trim_matches(['<', '>']));
        b = b.in_reply_to(r.clone()).references(r);
    }
    let text = SinglePart::plain(d.text.clone());
    if d.files.is_empty() {
        return b.singlepart(text).map_err(err);
    }
    let mut all = MultiPart::mixed().singlepart(text);
    for f in &d.files {
        let kind = header::ContentType::parse(&f.mime).or_else(|_| header::ContentType::parse("application/octet-stream")).map_err(err)?;
        all = all.singlepart(Attachment::new(f.name.clone()).body(STANDARD.decode(&f.data).map_err(err)?, kind));
    }
    b.multipart(all).map_err(err)
}

async fn keep_copy(s: &mut Imap, bytes: &[u8]) -> Res<()> {
    let all = folders(s).await?;
    let sent = all.iter().find(|f| f["role"] == "sent").and_then(|f| f["id"].as_str()).ok_or("no sent folder")?;
    s.append(sent, Some("(\\Seen)"), None, bytes).await.map_err(err)
}

#[tauri::command]
pub async fn mail_send(open: State<'_, Open>, account: String, name: String, draft: Draft) -> Res<()> {
    let l = login(&account).await?;
    let m = compose(&l.server.email, name.trim(), &draft)?;
    let bytes = m.formatted();
    smtp(&l)?.send(m).await.map_err(|e| format!("Gönderilemedi ({e})."))?;
    if account != "google" {
        // Gmail keeps a copy by itself. The mail is out, so failing to keep one is not a failure to send.
        let copy: Res<()> = async {
            with!(open, account, |s| keep_copy(s, &bytes).await);
            Ok(())
        }
        .await;
        if let Err(e) = copy {
            eprintln!("sent copy: {e}");
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn folder_names() {
        assert_eq!(decode_name("Entw&APw-rfe"), "Entwürfe");
        assert_eq!(decode_name("A &- B"), "A & B");
        assert_eq!(role("Entw&APw-rfe", ""), Some("drafts"));
        assert_eq!(role("[Gmail]/Papierkorb", "Trash"), Some("trash"));
        assert_eq!(role("Okul", "Unmarked"), None);
    }

    #[test]
    fn search_cannot_break_out() {
        assert_eq!(search_text("a\" ALL\r\nA1 LOGOUT", false), "TEXT \"a\\\" ALLA1 LOGOUT\"");
        assert_eq!(search_text("sınav", true), "CHARSET UTF-8 X-GM-RAW \"sınav\"");
        assert_eq!(search_text("is:starred", false), "FLAGGED");
    }

    #[test]
    fn what_is_sent_can_be_read_back() {
        let d = Draft {
            to: "Ayşe <ayse@example.com>; b@example.com".into(),
            cc: "".into(),
            subject: "Sınav\r\nBcc: x@example.com".into(),
            text: "Yarın görüşürüz".into(),
            in_reply_to: Some("a@b".into()),
            files: vec![File { name: "not.txt".into(), mime: "text/plain".into(), data: "c2VsYW0=".into() }],
        };
        let v = message(&compose("ben@example.com", "Ben", &d).unwrap().formatted()).unwrap();
        assert_eq!(v["subject"], "Sınav  Bcc: x@example.com");
        assert_eq!(v["to"][0]["name"], "Ayşe");
        assert_eq!(v["to"].as_array().unwrap().len(), 2);
        assert!(v["text"].as_str().unwrap().contains("Yarın görüşürüz"));
        assert_eq!(v["files"][0]["name"], "not.txt");
        assert!(v["html"].is_null());
        assert!(compose("ben@example.com", "", &Draft { to: "yanlış".into(), ..d }).is_err());
    }

    /// Plays the server's side of an IMAP conversation, in memory.
    async fn serve(stream: tokio::io::DuplexStream, mail: Vec<u8>) -> Vec<String> {
        use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
        let (r, mut w) = tokio::io::split(stream);
        let mut lines = BufReader::new(r).lines();
        let mut seen = Vec::new();
        w.write_all(b"* OK ready\r\n").await.unwrap();
        while let Ok(Some(line)) = lines.next_line().await {
            let (tag, cmd) = line.split_once(' ').unwrap();
            let mut out: Vec<u8> = Vec::new();
            if cmd.starts_with("LIST") {
                out.extend(b"* LIST (\\HasNoChildren) \"/\" INBOX\r\n* LIST (\\Noselect) \"/\" \"[Gmail]\"\r\n* LIST (\\HasNoChildren \\Sent) \"/\" \"Gesendet\"\r\n");
            } else if cmd.starts_with("STATUS") {
                out.extend(b"* STATUS INBOX (UNSEEN 3)\r\n");
            } else if cmd.starts_with("EXAMINE") || cmd.starts_with("SELECT") {
                out.extend(b"* 1 EXISTS\r\n* FLAGS (\\Seen \\Flagged)\r\n");
            } else if cmd.starts_with("UID SEARCH") {
                out.extend(b"* SEARCH 7\r\n");
            } else if cmd.contains("FETCH") {
                let section = if cmd.contains("<0.") { "BODY[]<0>" } else { "BODY[]" };
                out.extend(format!("* 1 FETCH (UID 7 FLAGS (\\Flagged) INTERNALDATE \"08-Dec-2026 10:00:00 +0100\" {section} {{{}}}\r\n", mail.len()).bytes());
                out.extend(&mail);
                out.extend(b")\r\n");
            }
            out.extend(format!("{tag} OK done\r\n").bytes());
            seen.push(cmd.to_string());
            w.write_all(&out).await.unwrap();
        }
        seen
    }

    #[tokio::test]
    async fn a_whole_visit() {
        let d = Draft { to: "a@example.com".into(), cc: "".into(), subject: "Türkçe konu ğüşıö".into(), text: "Merhaba dünya".into(), in_reply_to: None, files: vec![] };
        let (ours, theirs) = tokio::io::duplex(1 << 16);
        let server = tokio::spawn(serve(theirs, compose("ben@example.com", "Ben", &d).unwrap().formatted()));
        let l = Login { token: false, server: Server { email: "ben@example.com".into(), password: "a\"b".into(), imap: "".into(), smtp: "".into(), smtp_port: 0 } };
        let mut s = sign_in(Box::new(ours), &l).await.unwrap();
        let f = folders(&mut s).await.unwrap();
        assert_eq!(f.len(), 2);
        assert_eq!((&f[0]["unread"], &f[1]["role"]), (&json!(3), &json!("sent")));
        for query in ["", "dünya"] {
            let v = list(&mut s, "INBOX", query, 0, false).await.unwrap();
            let i = &v["items"][0];
            assert_eq!((&i["uid"], &i["subject"], &i["preview"]), (&json!(7), &json!("Türkçe konu ğüşıö"), &json!("Merhaba dünya")));
            assert_eq!((&i["seen"], &i["starred"], &i["date"]), (&json!(false), &json!(true), &json!(1796720400000u64)));
        }
        assert!(message(&raw(&mut s, "INBOX", 7).await.unwrap()).unwrap()["text"].as_str().unwrap().contains("Merhaba dünya"));
        flag(&mut s, 7, "+FLAGS (\\Seen)").await.unwrap();
        s.uid_mv("7", "Gesendet").await.unwrap();
        drop(s);
        let seen = server.await.unwrap();
        assert_eq!(seen[0], r#"LOGIN "ben@example.com" "a\"b""#);
        assert!(seen.contains(&"UID MOVE 7 \"Gesendet\"".to_string()), "{seen:?}");
    }
}
