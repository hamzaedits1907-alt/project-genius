//! What makes Iris a program: no traces of the browser underneath, and newer versions of itself.

use crate::{err, Res};
use tauri::{AppHandle, WebviewWindow};
use tauri_plugin_updater::UpdaterExt;

/// Turns off everything people know from browsers: menus, shortcuts, zoom, remembered forms, the address at the bottom.
pub fn plain(w: &WebviewWindow) {
    let _ = w.with_webview(|v| unsafe {
        use webview2_com::Microsoft::Web::WebView2::Win32::*;
        use windows::core::Interface;
        let Ok(core) = v.controller().CoreWebView2() else { return };
        // A browser asks whether a page may read what was copied. Here it is the program's own menu.
        let mut token = 0;
        let _ = core.add_PermissionRequested(
            &webview2_com::PermissionRequestedEventHandler::create(Box::new(|_, args| {
                if let Some(a) = args {
                    let mut kind = COREWEBVIEW2_PERMISSION_KIND::default();
                    a.PermissionKind(&mut kind)?;
                    if kind == COREWEBVIEW2_PERMISSION_KIND_CLIPBOARD_READ {
                        a.SetState(COREWEBVIEW2_PERMISSION_STATE_ALLOW)?;
                    }
                }
                Ok(())
            })),
            &mut token,
        );
        let Ok(s) = core.Settings() else { return };
        let _ = s.SetAreDefaultContextMenusEnabled(false);
        let _ = s.SetIsStatusBarEnabled(false);
        let _ = s.SetIsZoomControlEnabled(false);
        let _ = s.SetIsBuiltInErrorPageEnabled(false);
        if let Ok(s) = s.cast::<ICoreWebView2Settings3>() {
            let _ = s.SetAreBrowserAcceleratorKeysEnabled(cfg!(debug_assertions));
        }
        if let Ok(s) = s.cast::<ICoreWebView2Settings4>() {
            let _ = s.SetIsPasswordAutosaveEnabled(false);
            let _ = s.SetIsGeneralAutofillEnabled(false);
        }
        if let Ok(s) = s.cast::<ICoreWebView2Settings5>() {
            let _ = s.SetIsPinchZoomEnabled(false);
        }
        if let Ok(s) = s.cast::<ICoreWebView2Settings6>() {
            let _ = s.SetIsSwipeNavigationEnabled(false);
        }
    });
}

/// The number of a newer Iris, if there is one.
#[tauri::command]
pub async fn update_check(app: AppHandle) -> Res<Option<String>> {
    Ok(app.updater().map_err(err)?.check().await.map_err(err)?.map(|u| u.version))
}

/// Gets it, makes sure that it is really from us (its signature), and starts it.
#[tauri::command]
pub async fn update_install(app: AppHandle) -> Res<()> {
    let Some(u) = app.updater().map_err(err)?.check().await.map_err(err)? else { return Ok(()) };
    u.download_and_install(|_, _| {}, || {}).await.map_err(err)?;
    app.restart()
}
