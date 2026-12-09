use std::time::Duration;

const URL: &str = "https://zeroclient.bond/v1/account/wardrobe/catalog";
const MAX_BYTES: usize = 262_144;

// Fixed public origin, read-only; no caller-provided URL, credentials, or redirects.
#[tauri::command]
pub async fn zero_cosmetics_catalog() -> Result<serde_json::Value, String> {
    let client = reqwest::Client::builder()
        .https_only(true).no_proxy().redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(8))
        .build()
        .map_err(|_| "Could not initialize Zero catalog connection".to_string())?;
    let mut response = client.get(URL)
        .header(reqwest::header::ACCEPT, "application/json")
        .send().await
        .map_err(|_| "Zero catalog is unavailable".to_string())?;
    if !response.status().is_success() {
        return Err("Zero catalog returned an error".to_string());
    }
    if response.content_length().is_some_and(|size| size > MAX_BYTES as u64) {
        return Err("Zero catalog is too large".to_string());
    }
    let mut bytes: Vec<u8> = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|_| "Could not read Zero catalog".to_string())? {
        if chunk.len() > MAX_BYTES.saturating_sub(bytes.len()) {
            return Err("Zero catalog is too large".to_string());
        }
        bytes.extend_from_slice(&chunk);
    }
    serde_json::from_slice(&bytes).map_err(|_| "Zero catalog returned invalid JSON".to_string())
}

#[tauri::command]
pub async fn zero_cosmetics_model(model: String, sha256: String) -> Result<tauri::ipc::Response, String> {
    use sha2::{Digest, Sha256};
    let valid_file = model.strip_suffix(".glb").is_some_and(|stem| {
        !stem.is_empty() && stem.len() <= 75
            && stem.as_bytes()[0].is_ascii_alphanumeric()
            && stem.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
    });
    if !valid_file || sha256.len() != 64 ||
        !sha256.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b)) {
        return Err("Invalid Zero asset reference".into());
    }
    const LIMIT: usize = 4_194_304;
    let url = format!("https://api.zeroclient.bond/v1/cosmetics/assets/{model}");
    let client = reqwest::Client::builder().https_only(true).no_proxy().redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(12)).build().map_err(|_| "Zero connection failed".to_string())?;
    let mut res = client.get(url).send().await.map_err(|_| "Zero model unavailable".to_string())?;
    if !res.status().is_success() || res.content_length().is_some_and(|s| s > LIMIT as u64) {
        return Err("Zero model unavailable or too large".into());
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = res.chunk().await.map_err(|_| "Zero model unavailable".to_string())? {
        if chunk.len() > LIMIT.saturating_sub(bytes.len()) { return Err("Zero model too large".into()); }
        bytes.extend_from_slice(&chunk);
    }
    if format!("{:x}", Sha256::digest(&bytes)) != sha256 { return Err("Zero model hash mismatch".into()); }
    Ok(tauri::ipc::Response::new(bytes))
}
