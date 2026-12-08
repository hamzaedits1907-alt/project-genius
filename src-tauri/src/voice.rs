//! Ears and mouth. Google only turns sound into text and text into sound; the thinking is done elsewhere.

use crate::{err, key, Res};
use base64::{engine::general_purpose::STANDARD, Engine};
use serde_json::{json, Value};
use std::time::Duration;

async fn gemini(model: &str, body: Value) -> Res<Value> {
    let key = key("gemini").ok_or("no-key")?;
    let client = reqwest::Client::builder().timeout(Duration::from_secs(25)).build().map_err(err)?;
    let url = format!("https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent");
    let resp = client.post(url).header("x-goog-api-key", &key).json(&body).send().await.map_err(err)?;
    let status = resp.status();
    let text = resp.text().await.map_err(err)?;
    if !status.is_success() {
        return Err(format!("HTTP {}: {}", status.as_u16(), text.replace(&key, "***").chars().take(300).collect::<String>()));
    }
    serde_json::from_str(&text).map_err(err)
}

/// What was said, from a wav file.
#[tauri::command]
pub async fn voice_hear(wav: String) -> Res<String> {
    let v = gemini("gemini-3.5-transcribe", json!({ "contents": [{ "parts": [{ "inlineData": { "mimeType": "audio/wav", "data": wav } }] }] })).await?;
    let parts = v["candidates"][0]["content"]["parts"].as_array().cloned().unwrap_or_default();
    Ok(parts.iter().filter_map(|p| p["text"].as_str()).collect::<String>().trim().to_string())
}

/// Text as sound (a wav file). The second model steps in when the first one is busy.
#[tauri::command]
pub async fn voice_say(text: String, voice: String) -> Res<String> {
    let body = json!({
        "contents": [{ "parts": [{ "text": text }] }],
        "generationConfig": { "responseModalities": ["AUDIO"], "speechConfig": { "voiceConfig": { "prebuiltVoiceConfig": { "voiceName": voice } } } }
    });
    let mut last = String::new();
    for model in ["gemini-3.8-flash-lite-tts", "gemini-3.1-flash-tts-preview"] {
        match gemini(model, body.clone()).await {
            Ok(v) => {
                let audio = &v["candidates"][0]["content"]["parts"][0]["inlineData"];
                match (audio["data"].as_str(), audio["mimeType"].as_str()) {
                    (Some(d), Some(m)) => return wav(d, m),
                    _ => last = "no sound came back".into(),
                }
            }
            Err(e) => last = e,
        }
    }
    Err(last)
}

/// Some models send bare 16-bit samples; a player needs the header in front.
fn wav(data: &str, mime: &str) -> Res<String> {
    if !mime.to_lowercase().contains("l16") && !mime.to_lowercase().contains("pcm") {
        return Ok(data.to_string());
    }
    let pcm = STANDARD.decode(data).map_err(err)?;
    let rate: u32 = mime.split("rate=").nth(1).and_then(|r| r.split(';').next()).and_then(|r| r.trim().parse().ok()).unwrap_or(24_000);
    let n = pcm.len() as u32;
    let mut out = Vec::with_capacity(pcm.len() + 44);
    out.extend(b"RIFF");
    out.extend((36 + n).to_le_bytes());
    out.extend(b"WAVEfmt ");
    out.extend(16u32.to_le_bytes());
    out.extend([1, 0, 1, 0]);
    out.extend(rate.to_le_bytes());
    out.extend((rate * 2).to_le_bytes());
    out.extend([2, 0, 16, 0]);
    out.extend(b"data");
    out.extend(n.to_le_bytes());
    out.extend(pcm);
    Ok(STANDARD.encode(out))
}

#[cfg(test)]
mod tests {
    #[test]
    fn bare_samples_get_a_header() {
        let out = super::STANDARD.decode(super::wav("AAABAA==", "audio/l16; rate=24000; channels=1").unwrap()).unwrap();
        use base64::Engine;
        let _ = super::STANDARD.encode(&out);
        assert_eq!((&out[..4], out.len(), &out[24..28]), (&b"RIFF"[..], 48, &24_000u32.to_le_bytes()[..]));
    }
}
