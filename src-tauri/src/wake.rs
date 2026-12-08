//! "Hey Iris". Windows' own speech recogniser listens for these two words only, on this computer;
//! no sound is kept or sent anywhere.

use crate::Res;
use std::ffi::c_void;
use std::sync::atomic::{AtomicU32, Ordering};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};
use windows::core::{w, Interface, Result as Win, HSTRING, PCWSTR};
use windows::Win32::Media::Speech::*;
use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CoTaskMemFree, CLSCTX_ALL, COINIT_MULTITHREADED};

/// Counts up whenever listening starts or stops; an older listener ends.
static TURN: AtomicU32 = AtomicU32::new(0);
const WAKE: u32 = 1;
const SURE: f32 = 0.35;

/// Things that sound like it. Heard as themselves, they wake nobody.
const OTHERS: [PCWSTR; 11] = [w!("hey"), w!("iris"), w!("hey siri"), w!("hallo"), w!("hey paris"), w!("hey boris"), w!("hey doris"), w!("hey chris"), w!("hey ist"), w!("hey ihr"), w!("eins")];

struct Ear {
    ctx: ISpRecoContext,
    _rec: ISpRecognizer,
    _grammar: ISpRecoGrammar,
}

unsafe fn category(id: PCWSTR) -> Win<ISpObjectTokenCategory> {
    let c: ISpObjectTokenCategory = CoCreateInstance(&SpObjectTokenCategory, None, CLSCTX_ALL)?;
    c.SetId(id, false)?;
    Ok(c)
}

/// Languages whose "Iris" sounds like the Turkish one come first.
unsafe fn recognizer() -> Win<(ISpObjectToken, bool)> {
    let c = category(SPCAT_RECOGNIZERS)?;
    for (lang, plain) in [(w!("Language=407"), true), (w!("Language=410"), true), (w!("Language=40a"), true), (w!("Language=c0a"), true), (w!("Language=40c"), true), (w!("Language=409"), false), (w!("Language=809"), false)] {
        let mut t = None;
        if let Ok(all) = c.EnumTokens(lang, PCWSTR::null()) {
            let _ = all.Next(1, &mut t, None);
        }
        if let Some(t) = t {
            return Ok((t, plain));
        }
    }
    Err(windows::Win32::Foundation::E_NOTIMPL.into())
}

impl Ear {
    /// Listens to the microphone, or to a sound file.
    unsafe fn open(file: Option<&str>) -> Win<Ear> {
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        let rec: ISpRecognizer = CoCreateInstance(&SpInprocRecognizer, None, CLSCTX_ALL)?;
        let (token, plain) = recognizer()?;
        rec.SetRecognizer(&token)?;
        match file {
            Some(f) => {
                let s: ISpStream = CoCreateInstance(&SpStream, None, CLSCTX_ALL)?;
                s.BindToFile(&HSTRING::from(f), SPFM_OPEN_READONLY, None, None, 0)?;
                rec.SetInput(&s, true)?;
            }
            None => {
                let id = category(SPCAT_AUDIOIN)?.GetDefaultTokenId()?;
                let t: ISpObjectToken = CoCreateInstance(&SpObjectToken, None, CLSCTX_ALL)?;
                let set = t.SetId(PCWSTR::null(), PCWSTR(id.0), false);
                CoTaskMemFree(Some(id.0 as *const c_void));
                set?;
                rec.SetInput(&t, true)?;
            }
        }
        let ctx = rec.CreateRecoContext()?;
        ctx.SetNotifyWin32Event()?;
        let flag = |e: SPEVENTENUM| 1u64 << e.0 | 1 << 30 | 1 << 33;
        let wanted = flag(SPEI_RECOGNITION) | flag(SPEI_END_SR_STREAM);
        ctx.SetInterest(wanted, wanted)?;
        let g = ctx.CreateGrammar(1)?;
        let rule = |name: PCWSTR, id: u32, words: &[PCWSTR]| -> Win<()> {
            let mut from = SPSTATEHANDLE::default();
            g.GetRule(name, id, (SPRAF_TopLevel.0 | SPRAF_Active.0) as u32, true, &mut from)?;
            for word in words {
                g.AddWordTransition(from, SPSTATEHANDLE::default(), *word, w!(" "), SPWT_LEXICAL, 1.0, std::ptr::null())?;
            }
            Ok(())
        };
        // An English ear hears the Turkish "Iris" as something else.
        let names = [w!("hey iris"), w!("hey eerees")];
        rule(w!("wake"), WAKE, if plain { &names[..1] } else { &names })?;
        rule(w!("others"), 2, &OTHERS)?;
        g.Commit(0)?;
        g.SetRuleState(PCWSTR::null(), std::ptr::null_mut(), SPRS_ACTIVE)?;
        Ok(Ear { ctx, _rec: rec, _grammar: g })
    }

    /// Waits a moment. Some(true): it was called. None: the sound has ended.
    unsafe fn heard(&self, ms: u32) -> Option<bool> {
        let _ = self.ctx.WaitForNotifyEvent(ms);
        let mut called = false;
        loop {
            let mut e = SPEVENT::default();
            let mut n = 0;
            if self.ctx.GetEvents(1, &mut e, &mut n).is_err() || n == 0 {
                return Some(called);
            }
            let (id, kind) = (e._bitfield & 0xffff, e._bitfield >> 16);
            if id == SPEI_END_SR_STREAM.0 {
                return if called { Some(true) } else { None };
            }
            // 2: the event carries an object, which is now ours.
            if id == SPEI_RECOGNITION.0 && kind == 2 && e.lParam.0 != 0 {
                let r = ISpRecoResult::from_raw(e.lParam.0 as *mut c_void);
                if let Ok(p) = r.GetPhrase() {
                    let rule = &(*p).Base.Rule;
                    #[cfg(test)]
                    println!("rule {} {:.2}", rule.ulId, rule.SREngineConfidence);
                    called |= rule.ulId == WAKE && rule.SREngineConfidence >= SURE;
                    CoTaskMemFree(Some(p as *const c_void));
                }
            }
        }
    }
}

#[tauri::command]
pub fn wake(app: AppHandle, on: bool) -> Res<()> {
    let mine = TURN.fetch_add(1, Ordering::SeqCst) + 1;
    if !on {
        return Ok(());
    }
    std::thread::spawn(move || {
        let current = || TURN.load(Ordering::SeqCst) == mine;
        let mut told = false;
        while current() {
            let start = Instant::now();
            match unsafe { Ear::open(None) } {
                Ok(ear) => {
                    if std::mem::take(&mut told) {
                        let _ = app.emit("wake-state", "");
                    }
                    while current() {
                        match unsafe { ear.heard(400) } {
                            Some(true) if current() => {
                                let _ = app.emit_to("main", "wake", ());
                            }
                            Some(_) => {}
                            None => break,
                        }
                    }
                }
                Err(e) if !told => {
                    told = true;
                    let _ = app.emit("wake-state", e.message());
                }
                Err(_) => {}
            }
            // No microphone, or it was pulled out: look again in a while.
            while current() && start.elapsed() < Duration::from_secs(8) {
                std::thread::sleep(Duration::from_millis(200));
            }
        }
    });
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    /// WAKE_FILES: sound files; those that say it have "yes" in their name.
    #[test]
    #[ignore]
    fn hears_its_name_and_nothing_else() {
        for f in std::env::var("WAKE_FILES").unwrap().split(';') {
            let ear = unsafe { Ear::open(Some(f)) }.unwrap();
            let end = Instant::now() + Duration::from_secs(15);
            let mut called = false;
            while Instant::now() < end {
                match unsafe { ear.heard(300) } {
                    Some(c) => called |= c,
                    None => break,
                }
                if called {
                    break;
                }
            }
            println!("{f} {called}");
            assert_eq!(called, f.contains("yes"), "{f}");
        }
    }
}
