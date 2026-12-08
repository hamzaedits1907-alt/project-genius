//! Programs on this computer, worked through Windows' accessibility interface: buttons are pressed and
//! fields filled by name, without moving the mouse, so the person can go on with what they are doing.

use crate::{err, Res};
use serde::Serialize;
use std::sync::mpsc;
use std::time::Duration;
use windows::core::{Interface, BOOL, BSTR, PWSTR};
use windows::Win32::Foundation::{CloseHandle, HWND, LPARAM};
use windows::Win32::Graphics::Dwm::{DwmGetWindowAttribute, DWMWA_CLOAKED};
use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CLSCTX_INPROC_SERVER, COINIT_MULTITHREADED};
use windows::Win32::System::Threading::{OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION};
use windows::Win32::System::Variant::VARIANT;
use windows::Win32::UI::Accessibility::*;
use windows::Win32::UI::WindowsAndMessaging::{EnumChildWindows, EnumWindows, GetWindowTextW, GetWindowThreadProcessId, IsWindow, IsWindowVisible};

/// Never, whatever the person agreed to: what runs commands, guards secrets or changes Windows itself; and
/// browsers, for which Iris has one of its own.
const NEVER: &[&str] = &[
    "cmd", "powershell", "powershell_ise", "pwsh", "windowsterminal", "openconsole", "conhost", "wt", "bash", "mintty", "wsl", "regedit", "taskmgr", "mmc", "msconfig",
    "systemsettings", "control", "credentialuibroker", "consent", "lockapp", "logonui", "securityhealthui", "sechealthui", "applicationframehost", "securityhealthsystray", "explorer", "rundll32", "msiexec", "services",
    "chrome", "msedge", "msedgewebview2", "firefox", "opera", "brave", "vivaldi", "arc", "zen", "keepass", "keepassxc", "bitwarden", "1password", "lastpass", "dashlane", "proton pass", "nordpass",
    "claude", "code", "cursor", "devenv", "iris",
];

#[derive(Serialize)]
pub struct Program {
    id: String,
    exe: String,
    title: String,
}

#[derive(Serialize)]
pub struct Thing {
    kind: &'static str,
    name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    value: Option<String>,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    secret: bool,
}

#[derive(Serialize)]
pub struct Inside {
    exe: String,
    title: String,
    text: String,
    things: Vec<Thing>,
}

fn title(h: HWND) -> String {
    let mut b = [0u16; 256];
    let n = unsafe { GetWindowTextW(h, &mut b) };
    String::from_utf16_lossy(&b[..n.max(0) as usize])
}

/// Store apps, and Windows' own settings, all sit in the frame of one program: what counts is who is inside.
fn exe(h: HWND) -> Option<String> {
    let outer = owner(h)?;
    if outer != "applicationframehost" {
        return Some(outer);
    }
    let mut inside: Vec<String> = Vec::new();
    let _ = unsafe { EnumChildWindows(Some(h), Some(visit_child), LPARAM(&mut inside as *mut _ as isize)) };
    inside.into_iter().find(|e| e != "applicationframehost")
}

unsafe extern "system" fn visit_child(h: HWND, data: LPARAM) -> BOOL {
    let out = &mut *(data.0 as *mut Vec<String>);
    out.extend(owner(h));
    true.into()
}

fn owner(h: HWND) -> Option<String> {
    unsafe {
        let mut pid = 0;
        GetWindowThreadProcessId(h, Some(&mut pid));
        if pid == std::process::id() {
            return None;
        }
        let p = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid).ok()?;
        let mut b = [0u16; 1024];
        let mut n = b.len() as u32;
        let ok = QueryFullProcessImageNameW(p, PROCESS_NAME_WIN32, PWSTR(b.as_mut_ptr()), &mut n).is_ok();
        let _ = CloseHandle(p);
        let path = ok.then(|| String::from_utf16_lossy(&b[..n as usize]))?;
        Some(std::path::Path::new(&path).file_stem()?.to_string_lossy().to_lowercase())
    }
}

fn allowed(exe: &str) -> bool {
    !NEVER.contains(&exe)
}

unsafe extern "system" fn visit(h: HWND, data: LPARAM) -> BOOL {
    let out = &mut *(data.0 as *mut Vec<Program>);
    let mut cloaked = 0u32;
    let _ = DwmGetWindowAttribute(h, DWMWA_CLOAKED, &mut cloaked as *mut u32 as *mut _, 4);
    let title = title(h);
    if IsWindowVisible(h).as_bool() && cloaked == 0 && !title.is_empty() {
        if let Some(exe) = exe(h).filter(|e| allowed(e)) {
            out.push(Program { id: (h.0 as isize).to_string(), exe, title });
        }
    }
    true.into()
}

#[tauri::command]
pub fn program_list() -> Vec<Program> {
    let mut out: Vec<Program> = Vec::new();
    let _ = unsafe { EnumWindows(Some(visit), LPARAM(&mut out as *mut _ as isize)) };
    out
}

/// The window, if it is still there and may be touched.
fn check(id: &str) -> Res<(isize, String)> {
    let n: isize = id.parse().map_err(|_| "no such window")?;
    let h = HWND(n as *mut _);
    if !unsafe { IsWindow(Some(h)) }.as_bool() {
        return Err("that window is gone; list again".into());
    }
    let e = exe(h).filter(|e| allowed(e)).ok_or("that program is off limits")?;
    Ok((n, e))
}

/// In a thread of its own, with an end: a program that hangs must not make Iris hang.
async fn limited<T: Send + 'static>(f: impl FnOnce() -> Res<T> + Send + 'static) -> Res<T> {
    tokio::task::spawn_blocking(move || {
        let (tx, rx) = mpsc::channel();
        std::thread::spawn(move || {
            let _ = unsafe { CoInitializeEx(None, COINIT_MULTITHREADED) };
            let _ = tx.send(f());
        });
        rx.recv_timeout(Duration::from_secs(10)).map_err(|_| "the program does not answer".to_string())?
    })
    .await
    .map_err(err)?
}

#[allow(non_upper_case_globals)]
fn kind(id: UIA_CONTROLTYPE_ID) -> Option<&'static str> {
    Some(match id {
        UIA_ButtonControlTypeId | UIA_SplitButtonControlTypeId => "button",
        UIA_EditControlTypeId | UIA_DocumentControlTypeId => "field",
        UIA_HyperlinkControlTypeId => "link",
        UIA_MenuItemControlTypeId => "menu",
        UIA_TabItemControlTypeId => "tab",
        UIA_CheckBoxControlTypeId | UIA_RadioButtonControlTypeId => "check",
        UIA_ComboBoxControlTypeId => "list",
        UIA_ListItemControlTypeId | UIA_TreeItemControlTypeId | UIA_DataItemControlTypeId => "item",
        _ => return None,
    })
}

type Found = Vec<(IUIAutomationElement, Thing)>;

/// Everything that can be used in a window, always in the same order, and the words in it.
fn look(h: isize) -> windows::core::Result<(Found, String)> {
    unsafe {
        let ui: IUIAutomation = CoCreateInstance(&CUIAutomation, None, CLSCTX_INPROC_SERVER)?;
        let window = ui.ElementFromHandle(HWND(h as *mut _))?;
        let cache = ui.CreateCacheRequest()?;
        for p in [UIA_NamePropertyId, UIA_ControlTypePropertyId, UIA_IsPasswordPropertyId, UIA_IsEnabledPropertyId] {
            cache.AddProperty(p)?;
        }
        let visible = ui.CreatePropertyCondition(UIA_IsOffscreenPropertyId, &VARIANT::from(false))?;
        let all = window.FindAllBuildCache(TreeScope_Descendants, &visible, &cache)?;
        let (mut out, mut text): (Found, String) = (Vec::new(), String::new());
        for i in 0..all.Length()?.min(4000) {
            let Ok(e) = all.GetElement(i) else { continue };
            let Ok(t) = e.CachedControlType() else { continue };
            let name: String = e.CachedName().map(|n| n.to_string()).unwrap_or_default().trim().chars().take(90).collect();
            if t == UIA_TextControlTypeId && text.len() < 6000 && !name.is_empty() {
                text.push_str(&name);
                text.push('\n');
            }
            let (Some(kind), Ok(on)) = (kind(t), e.CachedIsEnabled()) else { continue };
            if !on.as_bool() || out.len() >= 160 || (name.is_empty() && kind != "field") {
                continue;
            }
            let secret = e.CachedIsPassword().map(|b| b.as_bool()).unwrap_or(true);
            let value = if kind == "field" && !secret { value(&e).map(|v| v.chars().take(400).collect()) } else { None };
            out.push((e, Thing { kind, name, value, secret }));
        }
        Ok((out, text))
    }
}

fn value(e: &IUIAutomationElement) -> Option<String> {
    unsafe {
        if let Ok(v) = e.GetCurrentPatternAs::<IUIAutomationValuePattern>(UIA_ValuePatternId) {
            return v.CurrentValue().ok().map(|s| s.to_string());
        }
        let t = e.GetCurrentPatternAs::<IUIAutomationTextPattern>(UIA_TextPatternId).ok()?;
        t.DocumentRange().ok()?.GetText(400).ok().map(|s| s.to_string())
    }
}

#[tauri::command]
pub async fn program_read(id: String) -> Res<Inside> {
    let (h, exe) = check(&id)?;
    limited(move || {
        let (found, text) = look(h).map_err(err)?;
        Ok(Inside { exe, title: title(HWND(h as *mut _)), text, things: found.into_iter().map(|f| f.1).collect() })
    })
    .await
}

/// click or type. `name` is what the person or the rules agreed to: the thing must still be called that.
#[tauri::command]
pub async fn program_do(id: String, nr: usize, name: String, action: String, text: String) -> Res<Inside> {
    let (h, _) = check(&id)?;
    limited(move || {
        let (found, _) = look(h).map_err(err)?;
        let (e, t) = found.get(nr).filter(|f| f.1.name == name).ok_or("that has changed; read again")?;
        if t.secret {
            return Err("only the person may do that".into());
        }
        unsafe {
            if action == "type" {
                let v: IUIAutomationValuePattern = e.GetCurrentPatternAs(UIA_ValuePatternId).map_err(|_| "this program does not let anything be written there")?;
                if v.CurrentIsReadOnly().map(|b| b.as_bool()).unwrap_or(true) {
                    return Err("that cannot be changed".into());
                }
                v.SetValue(&BSTR::from(text)).map_err(err)
            } else {
                press(e)
            }
        }
    })
    .await?;
    tokio::time::sleep(Duration::from_millis(700)).await;
    program_read(id).await
}

unsafe fn press(e: &IUIAutomationElement) -> Res<()> {
    fn pattern<T: Interface>(e: &IUIAutomationElement, id: UIA_PATTERN_ID) -> Option<T> {
        unsafe { e.GetCurrentPatternAs::<T>(id).ok() }
    }
    if let Some(p) = pattern::<IUIAutomationInvokePattern>(e, UIA_InvokePatternId) {
        return p.Invoke().map_err(err);
    }
    if let Some(p) = pattern::<IUIAutomationTogglePattern>(e, UIA_TogglePatternId) {
        return p.Toggle().map_err(err);
    }
    if let Some(p) = pattern::<IUIAutomationSelectionItemPattern>(e, UIA_SelectionItemPatternId) {
        return p.Select().map_err(err);
    }
    if let Some(p) = pattern::<IUIAutomationExpandCollapsePattern>(e, UIA_ExpandCollapsePatternId) {
        return p.Expand().map_err(err);
    }
    let p: IUIAutomationLegacyIAccessiblePattern = pattern(e, UIA_LegacyIAccessiblePatternId).ok_or("that cannot be pressed")?;
    p.DoDefaultAction().map_err(err)
}

/// What the person has selected in the program in front, or else what they last copied. Only ever read when they press the button for it.
#[tauri::command]
pub async fn selected() -> Res<Option<(String, &'static str)>> {
    limited(|| Ok(selection().map(|t| (t, "selected")).or_else(|| copied().map(|t| (t, "copied"))))).await
}

fn tidy(t: String) -> Option<String> {
    let t: String = t.trim().chars().take(12_000).collect();
    (t.chars().count() > 1).then_some(t)
}

fn selection() -> Option<String> {
    unsafe {
        let ui: IUIAutomation = CoCreateInstance(&CUIAutomation, None, CLSCTX_INPROC_SERVER).ok()?;
        let walk = ui.ControlViewWalker().ok()?;
        let mut e = ui.GetFocusedElement().ok()?;
        if e.CurrentIsPassword().map(|b| b.as_bool()).unwrap_or(true) {
            return None;
        }
        // The words often belong to something around what has the focus.
        for _ in 0..6 {
            if let Ok(t) = e.GetCurrentPatternAs::<IUIAutomationTextPattern>(UIA_TextPatternId) {
                let got = t.GetSelection().ok().and_then(|r| r.GetElement(0).ok()).and_then(|r| r.GetText(12_000).ok());
                if let Some(t) = got.and_then(|t| tidy(t.to_string())) {
                    return Some(t);
                }
            }
            e = walk.GetParentElement(&e).ok()?;
        }
        None
    }
}

fn copied() -> Option<String> {
    use windows::core::w;
    use windows::Win32::Foundation::HGLOBAL;
    use windows::Win32::System::DataExchange::*;
    use windows::Win32::System::Memory::{GlobalLock, GlobalSize, GlobalUnlock};
    const CF_UNICODETEXT: u32 = 13;
    unsafe {
        OpenClipboard(None).ok()?;
        // Password managers mark what they copy like this.
        let secret = IsClipboardFormatAvailable(RegisterClipboardFormatW(w!("ExcludeClipboardContentFromMonitorProcessing"))).is_ok();
        let text = GetClipboardData(CF_UNICODETEXT).ok().filter(|_| !secret).and_then(|h| {
            let h = HGLOBAL(h.0);
            let p = GlobalLock(h) as *const u16;
            if p.is_null() {
                return None;
            }
            let all = std::slice::from_raw_parts(p, GlobalSize(h) / 2);
            let t = String::from_utf16_lossy(all.split(|c| *c == 0).next().unwrap_or(&[]));
            let _ = GlobalUnlock(h);
            Some(t)
        });
        let _ = CloseClipboard();
        text.and_then(tidy)
    }
}
