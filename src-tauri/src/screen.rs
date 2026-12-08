//! What is on the screen: which window is in front, and where its buttons and words are.
//! A vision model only guesses positions; Windows knows them exactly.

use crate::{err, Res};
use serde::Serialize;
use std::sync::mpsc;
use std::time::Duration;
use windows::core::BOOL;
use windows::Win32::Foundation::{HWND, LPARAM, RECT};
use windows::Win32::Graphics::Dwm::{DwmGetWindowAttribute, DWMWA_CLOAKED};
use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CLSCTX_INPROC_SERVER, COINIT_MULTITHREADED};
use windows::Win32::System::Variant::VARIANT;
use windows::Win32::UI::Accessibility::*;
use windows::Win32::UI::WindowsAndMessaging::{
    EnumWindows, GetWindowLongPtrW, GetWindowRect, GetWindowThreadProcessId, IsIconic, IsWindowVisible, GWL_EXSTYLE, WS_EX_TOOLWINDOW,
};

/// A monitor or window: x, y, width, height in physical pixels.
pub type Rect = (i32, i32, u32, u32);

#[derive(Serialize, Clone)]
pub struct Thing {
    pub kind: &'static str,
    pub name: String,
    /// Left, top, right, bottom in thousandths of the monitor.
    pub at: [i32; 4],
}

struct Search {
    monitor: Rect,
    found: Option<(isize, RECT)>,
}

unsafe extern "system" fn visit(hwnd: HWND, data: LPARAM) -> BOOL {
    let search = &mut *(data.0 as *mut Search);
    let mut pid = 0;
    GetWindowThreadProcessId(hwnd, Some(&mut pid));
    let mut cloaked = 0u32;
    let _ = DwmGetWindowAttribute(hwnd, DWMWA_CLOAKED, &mut cloaked as *mut u32 as *mut _, 4);
    let tool = GetWindowLongPtrW(hwnd, GWL_EXSTYLE) as u32 & WS_EX_TOOLWINDOW.0 != 0;
    if !IsWindowVisible(hwnd).as_bool() || IsIconic(hwnd).as_bool() || pid == std::process::id() || cloaked != 0 || tool {
        return true.into();
    }
    let mut r = RECT::default();
    if GetWindowRect(hwnd, &mut r).is_err() || r.right - r.left < 200 || r.bottom - r.top < 120 {
        return true.into();
    }
    let (x, y, w, h) = search.monitor;
    let (cx, cy) = ((r.left + r.right) / 2, (r.top + r.bottom) / 2);
    if cx < x || cy < y || cx >= x + w as i32 || cy >= y + h as i32 {
        return true.into();
    }
    search.found = Some((hwnd.0 as isize, r));
    false.into()
}

/// The window they are in fills its whole monitor, taskbar and all: a game or a film.
pub fn filled() -> bool {
    use windows::Win32::Graphics::Gdi::{GetMonitorInfoW, MonitorFromWindow, MONITORINFO, MONITOR_DEFAULTTONEAREST};
    use windows::Win32::UI::WindowsAndMessaging::{GetClassNameW, GetForegroundWindow, IsZoomed};
    unsafe {
        let h = GetForegroundWindow();
        let (mut pid, mut r, mut class) = (0, RECT::default(), [0u16; 32]);
        GetWindowThreadProcessId(h, Some(&mut pid));
        let n = GetClassNameW(h, &mut class).max(0) as usize;
        // The desktop fills it too, and so does what Windows shows over it.
        let desktop = ["Progman", "WorkerW", "Shell_TrayWnd", "XamlExplorerHostIslandWindow", "Windows.UI.Core.CoreWindow"].contains(&String::from_utf16_lossy(&class[..n]).as_str());
        if h.is_invalid() || pid == std::process::id() || desktop || IsZoomed(h).as_bool() || GetWindowRect(h, &mut r).is_err() {
            return false;
        }
        let mut m = MONITORINFO { cbSize: size_of::<MONITORINFO>() as u32, ..Default::default() };
        GetMonitorInfoW(MonitorFromWindow(h, MONITOR_DEFAULTTONEAREST), &mut m).as_bool()
            && r.left <= m.rcMonitor.left && r.top <= m.rcMonitor.top && r.right >= m.rcMonitor.right && r.bottom >= m.rcMonitor.bottom
    }
}

/// The frontmost window on a monitor that is not Iris.
pub fn front(monitor: Rect) -> Option<(isize, [i32; 4])> {
    let mut search = Search { monitor, found: None };
    // Returns an error when the visit stops early, which is how it finds something.
    let _ = unsafe { EnumWindows(Some(visit), LPARAM(&mut search as *mut _ as isize)) };
    search.found.map(|(h, r)| (h, [r.left, r.top, r.right, r.bottom]))
}

#[allow(non_upper_case_globals)]
fn kind(id: UIA_CONTROLTYPE_ID) -> Option<&'static str> {
    Some(match id {
        UIA_ButtonControlTypeId | UIA_SplitButtonControlTypeId => "button",
        UIA_EditControlTypeId => "field",
        UIA_HyperlinkControlTypeId => "link",
        UIA_MenuItemControlTypeId => "menu",
        UIA_TabItemControlTypeId => "tab",
        UIA_CheckBoxControlTypeId | UIA_RadioButtonControlTypeId => "check",
        UIA_ComboBoxControlTypeId => "list",
        UIA_ListItemControlTypeId | UIA_TreeItemControlTypeId | UIA_DataItemControlTypeId => "item",
        UIA_SliderControlTypeId => "slider",
        _ => return None,
    })
}

fn permille(r: [i32; 4], m: Rect) -> Option<[i32; 4]> {
    let x = |v: i32| (v - m.0) * 1000 / m.2.max(1) as i32;
    let y = |v: i32| (v - m.1) * 1000 / m.3.max(1) as i32;
    let at = [x(r[0]).max(0), y(r[1]).max(0), x(r[2]).min(1000), y(r[3]).min(1000)];
    (at[2] > at[0] && at[3] > at[1]).then_some(at)
}

fn controls(hwnd: isize, monitor: Rect) -> windows::core::Result<Vec<Thing>> {
    unsafe {
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        let ui: IUIAutomation = CoCreateInstance(&CUIAutomation, None, CLSCTX_INPROC_SERVER)?;
        let window = ui.ElementFromHandle(HWND(hwnd as *mut _))?;
        let cache = ui.CreateCacheRequest()?;
        for p in [UIA_NamePropertyId, UIA_BoundingRectanglePropertyId, UIA_ControlTypePropertyId] {
            cache.AddProperty(p)?;
        }
        let visible = ui.CreatePropertyCondition(UIA_IsOffscreenPropertyId, &VARIANT::from(false))?;
        let all = window.FindAllBuildCache(TreeScope_Descendants, &visible, &cache)?;
        let mut out = Vec::new();
        for i in 0..all.Length()?.min(3000) {
            let Ok(e) = all.GetElement(i) else { continue };
            let Some(kind) = e.CachedControlType().ok().and_then(kind) else { continue };
            let name: String = e.CachedName().map(|n| n.to_string()).unwrap_or_default().trim().chars().take(60).collect();
            let Ok(r) = e.CachedBoundingRectangle() else { continue };
            if let (false, Some(at)) = (name.is_empty(), permille([r.left, r.top, r.right, r.bottom], monitor)) {
                out.push(Thing { kind, name, at });
            }
            if out.len() == 110 {
                break;
            }
        }
        Ok(out)
    }
}

fn words(img: &image::RgbaImage) -> windows::core::Result<Vec<Thing>> {
    use windows::Graphics::Imaging::{BitmapPixelFormat, SoftwareBitmap};
    use windows::Media::Ocr::OcrEngine;
    use windows::Security::Cryptography::CryptographicBuffer;
    let max = OcrEngine::MaxImageDimension()?.min(2400);
    let k = (max as f32 / img.width().max(img.height()) as f32).min(1.0);
    let small = image::imageops::resize(img, (img.width() as f32 * k) as u32, (img.height() as f32 * k) as u32, image::imageops::FilterType::Triangle);
    let (w, h) = small.dimensions();
    let mut px = small.into_raw();
    px.chunks_exact_mut(4).for_each(|p| p.swap(0, 2));
    let buf = CryptographicBuffer::CreateFromByteArray(&px)?;
    let bmp = SoftwareBitmap::CreateCopyFromBuffer(&buf, BitmapPixelFormat::Bgra8, w as i32, h as i32)?;
    let mut out = Vec::new();
    for line in OcrEngine::TryCreateFromUserProfileLanguages()?.RecognizeAsync(&bmp)?.join()?.Lines()? {
        let (mut l, mut t, mut r, mut b) = (f32::MAX, f32::MAX, 0f32, 0f32);
        for word in line.Words()? {
            let x = word.BoundingRect()?;
            (l, t, r, b) = (l.min(x.X), t.min(x.Y), r.max(x.X + x.Width), b.max(x.Y + x.Height));
        }
        let name: String = line.Text()?.to_string().trim().chars().take(60).collect();
        if let (true, Some(at)) = (name.chars().count() > 2, permille([l as i32, t as i32, r as i32, b as i32], (0, 0, w, h))) {
            out.push(Thing { kind: "text", name, at });
        }
    }
    Ok(out)
}

/// Runs in a thread of its own: a program that hangs must not make Iris hang.
fn limited<T: Send + 'static>(f: impl FnOnce() -> windows::core::Result<Vec<T>> + Send + 'static) -> mpsc::Receiver<Vec<T>> {
    let (tx, rx) = mpsc::channel();
    std::thread::spawn(move || {
        let _ = tx.send(f().unwrap_or_default());
    });
    rx
}

/// Everything that can be pointed at: controls first, then text that no control already names.
pub fn things(window: Option<isize>, monitor: Rect, img: image::RgbaImage) -> Vec<Thing> {
    let wait = Duration::from_millis(3500);
    let controls = window.map(|h| limited(move || controls(h, monitor)));
    let words = limited(move || words(&img));
    let mut all = controls.and_then(|rx| rx.recv_timeout(wait).ok()).unwrap_or_default();
    for w in words.recv_timeout(wait).unwrap_or_default() {
        let c = [(w.at[0] + w.at[2]) / 2, (w.at[1] + w.at[3]) / 2];
        let known = all.iter().any(|t| t.kind != "text" && t.name.contains(&w.name) && c[0] >= t.at[0] && c[0] <= t.at[2] && c[1] >= t.at[1] && c[1] <= t.at[3]);
        if !known && all.len() < 190 {
            all.push(w);
        }
    }
    all
}

pub fn capture(x: i32, y: i32) -> Res<image::RgbaImage> {
    xcap::Monitor::from_point(x + 1, y + 1).map_err(err)?.capture_image().map_err(err)
}

#[cfg(test)]
mod tests {
    /// Reads the real desktop, so only on request; prints counts, never what is on it.
    #[test]
    #[ignore]
    fn sees_the_desktop() {
        let img = super::capture(0, 0).unwrap();
        let m = (0, 0, img.width(), img.height());
        let front = super::front(m);
        let t = std::time::Instant::now();
        let all = super::things(front.map(|f| f.0), m, img);
        let texts = all.iter().filter(|t| t.kind == "text").count();
        println!("window {} controls {} texts {texts} in {:?}", front.is_some(), all.len() - texts, t.elapsed());
        assert!(!all.is_empty());
    }
}
