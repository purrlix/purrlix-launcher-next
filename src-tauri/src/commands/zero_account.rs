use reqwest::{redirect::Policy, Client, Response, StatusCode};
use serde::{Deserialize, Serialize};
use std::{
    sync::{LazyLock, Mutex},
    time::{Duration, Instant},
};

const API: &str = "https://zeroclient.bond/v1/account";
const ACTIVATE: &str = "https://zeroclient.bond/activate";
const MAX_JSON: usize = 16_384;
const NETWORK: &str = "Zero account service is unavailable. Try again.";
static HTTP: LazyLock<Result<Client, reqwest::Error>> = LazyLock::new(|| {
    Client::builder()
        .https_only(true)
        .redirect(Policy::none())
        .no_proxy()
        .connect_timeout(Duration::from_secs(5))
        .timeout(Duration::from_secs(12))
        .build()
});
static STATE: LazyLock<Mutex<Account>> = LazyLock::new(|| Mutex::new(Account::default()));

#[derive(Default)]
struct Account {
    generation: u64,
    starting: bool,
    device: Option<Device>,
    session: Option<Session>,
}
struct Device {
    code: String,
    user_code: String,
    end: Instant,
    next: Instant,
    interval: Duration,
    polling: bool,
}
struct Session {
    token: String,
    end: Instant,
    profile: Profile,
}
#[derive(Serialize, Deserialize, Clone)]
pub struct Profile {
    handle: String,
    display_name: Option<String>,
    friend_code: Option<String>,
}
#[derive(Deserialize)]
struct Start {
    device_code: String,
    user_code: String,
    verification_uri: String,
    expires_in: u64,
    interval: u64,
}
#[derive(Deserialize)]
struct Grant {
    access_token: String,
    token_type: String,
    expires_in: u64,
}
#[derive(Deserialize)]
struct Pending {
    error: String,
}
#[derive(Serialize)]
pub struct Prompt {
    generation: u64,
    user_code: String,
    expires_in: u64,
    interval: u64,
}
#[derive(Serialize)]
#[serde(tag = "state", rename_all = "snake_case")]
pub enum Poll {
    Wait { retry_after_ms: u64 },
    Ready { profile: Profile },
    Expired,
}

fn http() -> Result<&'static Client, String> {
    HTTP.as_ref().map_err(|_| NETWORK.to_owned())
}
fn failure() -> String {
    NETWORK.to_owned()
}
fn lock() -> Result<std::sync::MutexGuard<'static, Account>, String> {
    STATE.lock().map_err(|_| failure())
}
fn valid_code(value: &str, min: usize, max: usize) -> bool {
    (min..=max).contains(&value.len())
        && value
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'-' | b'_'))
}
fn valid_user_code(value: &str) -> bool {
    value.len() == 8 && value.bytes().all(|c| b"ABCDEFGHJKLMNPQRSTUVWXYZ23456789".contains(&c))
}

fn activation_link(generation: Option<u64>) -> Result<String, String> {
    let Some(generation) = generation else { return Ok(ACTIVATE.to_owned()); };
    let state = lock()?;
    if state.generation != generation {
        return Err("This sign-in is no longer active.".to_owned());
    }
    let code = state.device.as_ref()
        .filter(|d| d.end > Instant::now() && valid_user_code(&d.user_code))
        .map(|d| d.user_code.as_str())
        .ok_or_else(|| "This sign-in expired.".to_owned())?;
    Ok(format!("{ACTIVATE}#code={code}"))
}

fn retry_ms(next: Instant, now: Instant) -> u64 {
    (next.saturating_duration_since(now).as_millis() as u64).saturating_add(1)
}
async fn body<T: serde::de::DeserializeOwned>(response: Response) -> Result<T, String> {
    bounded_body(response, MAX_JSON).await
}
async fn bounded_body<T: serde::de::DeserializeOwned>(
    mut response: Response,
    limit: usize,
) -> Result<T, String> {
    let mut buffer = Vec::new();
    while let Some(part) = response.chunk().await.map_err(|_| failure())? {
        if part.len() > limit - buffer.len() {
            return Err(failure());
        }
        buffer.extend_from_slice(&part);
    }
    serde_json::from_slice(&buffer).map_err(|_| failure())
}
async fn revoke(token: &str) -> Result<(), String> {
    let response = http()?
        .post(format!("{API}/device/logout"))
        .bearer_auth(token)
        .json(&serde_json::json!({}))
        .send()
        .await
        .map_err(|_| failure())?;
    if response.status().is_success() {
        Ok(())
    } else {
        Err(failure())
    }
}

#[tauri::command]
pub async fn zero_account_start() -> Result<Prompt, String> {
    let generation = {
        let mut state = lock()?;
        if state
            .session
            .as_ref()
            .is_some_and(|s| s.end > Instant::now())
        {
            return Err("Sign out before linking another Zero account.".into());
        }
        if state.starting || state.device.is_some() {
            return Err("A Zero account sign-in is already open.".into());
        }
        state.session = None;
        state.generation += 1;
        state.starting = true;
        state.generation
    };
    let requested = Instant::now();
    let result = async {
        let response = http()?
            .post(format!("{API}/device/start"))
            .json(&serde_json::json!({}))
            .send()
            .await
            .map_err(|_| failure())?;
        if !response.status().is_success() {
            return Err(failure());
        }
        let start: Start = body(response).await?;
        if start.verification_uri != ACTIVATE
            || !valid_code(&start.device_code, 32, 256)
            || !valid_user_code(&start.user_code)
            || !(20..=900).contains(&start.expires_in)
            || !(1..=60).contains(&start.interval)
        {
            return Err(failure());
        }
        Ok(start)
    }
    .await;
    let mut state = lock()?;
    if state.generation != generation {
        return Err("Sign-in cancelled.".into());
    }
    state.starting = false;
    let start = result?;
    let now = Instant::now();
    let interval = Duration::from_secs(start.interval.max(3));
    let end = requested + Duration::from_secs(start.expires_in);
    state.device = Some(Device {
        code: start.device_code,
        user_code: start.user_code.clone(),
        end,
        next: now + interval,
        interval,
        polling: false,
    });
    // Drop abandoned codes even if the frontend no longer polls.
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep_until(tokio::time::Instant::from_std(end)).await;
        if let Ok(mut state) = lock() {
            if state.generation == generation {
                state.device = None;
            }
        }
    });
    Ok(Prompt {
        generation,
        user_code: start.user_code,
        expires_in: end.saturating_duration_since(now).as_secs(),
        interval: interval.as_secs(),
    })
}

#[tauri::command]
pub fn zero_account_open_activation(generation: Option<u64>) -> Result<(), String> {
    crate::engine::open_external(&activation_link(generation)?)
        .map_err(|_| "Could not open your browser. Visit zeroclient.bond/activate.".to_owned())
}

#[tauri::command]
pub fn zero_account_cancel(generation: u64) -> Result<(), String> {
    let mut state = lock()?;
    if generation != state.generation || state.device.is_none() {
        return Ok(());
    }
    state.generation += 1;
    state.device = None;
    Ok(())
}

#[tauri::command]
pub fn zero_account_status() -> Result<Option<Profile>, String> {
    let mut state = lock()?;
    if state
        .session
        .as_ref()
        .is_some_and(|s| s.end <= Instant::now())
    {
        state.session = None;
    }
    Ok(state.session.as_ref().map(|s| s.profile.clone()))
}

enum Exchange {
    Approved(Grant, Profile),
    Pending(bool),
    Expired,
}
async fn exchange(code: String) -> Result<Exchange, String> {
    let response = http()?
        .post(format!("{API}/device/token"))
        .json(&serde_json::json!({"device_code": code}))
        .send()
        .await
        .map_err(|_| failure())?;
    match response.status() {
        StatusCode::OK => {
            let payload: serde_json::Value = body(response).await?;
            if payload.get("error").and_then(|v| v.as_str()) == Some("authorization_pending")
                && payload.get("access_token").is_none() {
                return Ok(Exchange::Pending(false));
            }
            let grant: Grant = serde_json::from_value(payload).map_err(|_| failure())?;
            // Permit a common opaque or JWT bearer token shape, but no whitespace or header control.
            if !grant.token_type.eq_ignore_ascii_case("bearer")
                || !(1..=86_400).contains(&grant.expires_in)
                || !(32..=4096).contains(&grant.access_token.len())
                || !grant
                    .access_token
                    .bytes()
                    .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'-' | b'_' | b'.'))
            {
                return Err(failure());
            }
            let profile = async {
                let response = http()?
                    .get(format!("{API}/me"))
                    .bearer_auth(&grant.access_token)
                    .send()
                    .await
                    .map_err(|_| failure())?;
                if !response.status().is_success() {
                    return Err(failure());
                }
                let profile: Profile = body(response).await?;
                if profile.handle.is_empty() || profile.handle.len() > 128 {
                    return Err(failure());
                }
                Ok(profile)
            }
            .await;
            match profile {
                Ok(profile) => Ok(Exchange::Approved(grant, profile)),
                Err(error) => {
                    let _ = revoke(&grant.access_token).await;
                    Err(error)
                }
            }
        }
        StatusCode::BAD_REQUEST
        | StatusCode::TOO_MANY_REQUESTS
        | StatusCode::GONE
        | StatusCode::FORBIDDEN => {
            let pending: Pending = body(response).await?;
            match pending.error.as_str() {
                "authorization_pending" => Ok(Exchange::Pending(false)),
                "slow_down" => Ok(Exchange::Pending(true)),
                "expired_token" | "access_denied" => Ok(Exchange::Expired),
                _ => Err(failure()),
            }
        }
        _ => Err(failure()),
    }
}

#[tauri::command]
pub async fn zero_account_poll(generation: u64) -> Result<Poll, String> {
    let code = {
        let mut state = lock()?;
        if state.generation != generation {
            return Ok(Poll::Expired);
        }
        let Some(device) = &mut state.device else {
            return Ok(Poll::Expired);
        };
        let now = Instant::now();
        if device.end <= now {
            state.device = None;
            return Ok(Poll::Expired);
        }
        if device.polling {
            return Ok(Poll::Wait {
                retry_after_ms: 3000,
            });
        }
        if device.next > now {
            return Ok(Poll::Wait {
                retry_after_ms: retry_ms(device.next, now),
            });
        }
        device.polling = true;
        device.code.clone()
    };
    let requested = Instant::now();
    let exchange = exchange(code).await;
    let token_to_revoke = {
        let mut state = lock()?;
        let now = Instant::now();
        if state.generation != generation || state.device.as_ref().is_none_or(|d| now >= d.end) {
            if state.generation == generation {
                state.device = None;
            }
            match exchange {
                Ok(Exchange::Approved(grant, _)) => Some(grant.access_token),
                _ => return Ok(Poll::Expired),
            }
        } else {
            match exchange {
                Ok(Exchange::Approved(grant, profile)) => {
                    state.device = None;
                    let end = requested + Duration::from_secs(grant.expires_in);
                    state.session = Some(Session {
                        token: grant.access_token,
                        end,
                        profile: profile.clone(),
                    });
                    // The renderer does not own the session lifetime.
                    tauri::async_runtime::spawn(async move {
                        tokio::time::sleep_until(tokio::time::Instant::from_std(end)).await;
                        if let Ok(mut state) = lock() {
                            if state.generation == generation {
                                state.session = None;
                            }
                        }
                    });
                    return Ok(Poll::Ready { profile });
                }
                Ok(Exchange::Pending(slow)) => {
                    let device = state.device.as_mut().ok_or_else(failure)?;
                    if slow {
                        device.interval = (device.interval + Duration::from_secs(5))
                            .min(Duration::from_secs(120));
                    }
                    device.next = now + device.interval;
                    device.polling = false;
                    return Ok(Poll::Wait {
                        retry_after_ms: retry_ms(device.next, now),
                    });
                }
                Ok(Exchange::Expired) => {
                    state.device = None;
                    return Ok(Poll::Expired);
                }
                Err(error) => {
                    state.device = None;
                    return Err(error);
                }
            }
        }
    };
    if let Some(token) = token_to_revoke {
        let _ = revoke(&token).await;
    }
    Ok(Poll::Expired)
}

#[tauri::command]
pub async fn zero_account_logout() -> Result<(), String> {
    let session = {
        let mut state = lock()?;
        state.generation += 1;
        state.starting = false;
        state.device = None;
        state.session.take()
    };
    if let Some(session) = session {
        if session.end > Instant::now() {
            revoke(&session.token).await.map_err(|_| {
                "Signed out here, but server sign-out could not be confirmed.".to_owned()
            })?;
        }
    }
    Ok(())
}

#[derive(Serialize, Deserialize)]
pub struct ChatThread {
    friend_id: String,
    handle: String,
    display_name: Option<String>,
    default_skin: Option<String>,
}
#[derive(Serialize, Deserialize)]
pub struct ChatMessage {
    id: u64,
    text: String,
    sent_at: u64,
    mine: bool,
}

fn chat_friend_id(value: &str) -> Result<&str, String> {
    if value.len() == 32
        && value
            .bytes()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
    {
        Ok(value)
    } else {
        Err("Conversation not available.".into())
    }
}

async fn chat_request<T: serde::de::DeserializeOwned>(
    path: &'static str,
    payload: Option<serde_json::Value>,
) -> Result<T, String> {
    let (generation, token) = {
        let state = lock()?;
        let session = state
            .session
            .as_ref()
            .filter(|s| s.end > Instant::now())
            .ok_or_else(|| "Connect your Zero account first.".to_owned())?;
        (state.generation, session.token.clone())
    };
    let client = http()?;
    let url = format!("{API}/chat/{path}");
    let request = match payload {
        Some(data) => client.post(url).json(&data),
        None => client.get(url),
    };
    let response = request
        .bearer_auth(&token)
        .send()
        .await
        .map_err(|_| failure())?;
    match response.status() {
        StatusCode::OK => {}
        StatusCode::UNAUTHORIZED => {
            let mut state = lock()?;
            if state.generation == generation {
                state.session = None;
            }
            return Err("Session ended. Connect your Zero account again.".into());
        }
        StatusCode::NOT_FOUND | StatusCode::FORBIDDEN => {
            return Err("Conversation not available.".into())
        }
        StatusCode::TOO_MANY_REQUESTS => return Err("Too many requests. Wait a moment.".into()),
        _ => return Err(failure()),
    }
    // At most 50 messages of 500 characters from the server, plus JSON escaping and metadata.
    let parsed = bounded_body(response, 320_000).await?;
    let state = lock()?;
    if state.generation != generation
        || state
            .session
            .as_ref()
            .is_none_or(|s| s.end <= Instant::now())
    {
        return Err("Session ended. Connect your Zero account again.".into());
    }
    Ok(parsed)
}

#[tauri::command]
pub async fn purrlix_chat_threads() -> Result<Vec<ChatThread>, String> {
    let mut threads: Vec<ChatThread> = chat_request("threads", None).await?;
    threads.truncate(100);
    threads.retain(|entry| chat_friend_id(&entry.friend_id).is_ok() && entry.handle.len() <= 128);
    Ok(threads)
}

#[tauri::command]
pub async fn purrlix_chat_read(friend_id: String) -> Result<Vec<ChatMessage>, String> {
    let mut rows: Vec<ChatMessage> = chat_request(
        "read",
        Some(serde_json::json!({"friend_id": chat_friend_id(&friend_id)?})),
    )
    .await?;
    rows.truncate(50);
    rows.retain(|row| row.text.chars().count() <= 500);
    Ok(rows)
}

#[tauri::command]
pub async fn purrlix_chat_send(friend_id: String, text: String) -> Result<(), String> {
    let text = text.trim();
    if text.is_empty() || text.chars().count() > 500 || text.chars().any(|c| c.is_ascii_control()) {
        return Err("Write 1–500 characters of plain text.".into());
    }
    #[derive(Deserialize)]
    struct Ack {
        ok: bool,
    }
    let ack: Ack = chat_request(
        "send",
        Some(serde_json::json!({
            "friend_id": chat_friend_id(&friend_id)?, "text": text
        })),
    )
    .await?;
    if ack.ok {
        Ok(())
    } else {
        Err(failure())
    }
}

// Website wardrobe selections use the existing device bearer, never the game account.
// Only this fixed first-party API receives the token; the renderer gets a generation
// guard and display handle, never the bearer itself.
const WARDROBE_SESSION: &str = "wardrobe_session_ended";
const WARDROBE_CONFLICT: &str = "wardrobe_conflict";
const WARDROBE_SLOTS: [&str; 9] = ["cape", "head", "face", "body", "back", "pet", "hand", "aura", "emote"];
const MAX_JS_INT: u64 = (1 << 53) - 1;

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct WardrobeState {
    schema_version: u8,
    equipped: std::collections::BTreeMap<String, String>,
    revision: u64,
}

#[derive(Serialize)]
pub struct WardrobeSnapshot {
    #[serde(flatten)]
    state: WardrobeState,
    generation: u64,
    handle: String,
}

fn wardrobe_id(value: &str) -> bool {
    value.strip_prefix("zero-").is_some_and(|part| {
        (1..=70).contains(&part.len()) && part.bytes().all(|b| {
            b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-'
        })
    })
}

async fn wardrobe_request(
    update: Option<(u64, &str, Option<&str>, u64)>,
) -> Result<WardrobeSnapshot, String> {
    let (generation, token) = {
        let account = lock()?;
        let session = account.session.as_ref()
            .filter(|s| s.end > Instant::now())
            .ok_or_else(|| WARDROBE_SESSION.to_owned())?;
        if update.is_some_and(|(expected, _, _, _)| expected != account.generation) {
            return Err(WARDROBE_SESSION.to_owned());
        }
        (account.generation, session.token.clone())
    };
    let client = http()?;
    let request = match update {
        Some((_, slot, id, revision)) => client.post(format!("{API}/wardrobe/equip"))
            .json(&serde_json::json!({ "slot": slot, "id": id, "revision": revision })),
        None => client.get(format!("{API}/wardrobe/me")),
    };
    let response = request
        .bearer_auth(token)
        .send()
        .await
        .map_err(|_| failure())?;
    match response.status() {
        StatusCode::OK => {},
        StatusCode::CONFLICT if update.is_some() => return Err(WARDROBE_CONFLICT.to_owned()),
        StatusCode::UNAUTHORIZED => {
            let mut account = lock()?;
            if account.generation == generation { account.session = None; }
            return Err(WARDROBE_SESSION.to_owned());
        }
        _ => return Err(failure()),
    }
    let state: WardrobeState = body(response).await?;
    if state.schema_version != 1 || state.revision > MAX_JS_INT
        || state.equipped.len() > WARDROBE_SLOTS.len()
        || state.equipped.iter().any(|(slot, id)| {
            !WARDROBE_SLOTS.contains(&slot.as_str()) || !wardrobe_id(id)
        }) {
        return Err(failure());
    }
    if let Some((_, slot, id, revision)) = update {
        if state.revision < revision || state.equipped.get(slot).map(String::as_str) != id {
            return Err(failure());
        }
    }
    let account = lock()?;
    let session = account.session.as_ref()
        .filter(|s| s.end > Instant::now() && account.generation == generation)
        .ok_or_else(|| WARDROBE_SESSION.to_owned())?;
    Ok(WardrobeSnapshot { state, generation, handle: session.profile.handle.clone() })
}

#[tauri::command]
pub async fn zero_wardrobe_me() -> Result<WardrobeSnapshot, String> {
    wardrobe_request(None).await
}

#[tauri::command]
pub async fn zero_wardrobe_equip(
    generation: u64,
    slot: String,
    id: Option<String>,
    revision: u64,
) -> Result<WardrobeSnapshot, String> {
    if !WARDROBE_SLOTS.contains(&slot.as_str())
        || id.as_deref().is_some_and(|s| !wardrobe_id(s))
        || revision > MAX_JS_INT || generation > MAX_JS_INT
    {
        return Err("Invalid wardrobe selection.".into());
    }
    wardrobe_request(Some((generation, &slot, id.as_deref(), revision))).await
}

#[cfg(test)]
mod wardrobe_tests {
    use super::*;

    #[test]
    fn rejects_non_catalog_identifiers() {
        assert!(wardrobe_id("zero-orchard-moth"));
        for item in ["zero-", "zero-../cape", "vendor-cape", "zero-Bad", "zero/a"] {
            assert!(!wardrobe_id(item));
        }
    }

    #[test]
    fn serializes_only_public_snapshot_and_generation() {
        let snap: WardrobeState = serde_json::from_value(
            serde_json::json!({"schemaVersion":1,"equipped":{"cape":"zero-orchard-moth"},"revision":2})
        ).unwrap();
        let out = serde_json::to_value(WardrobeSnapshot {
            state:snap, generation:4, handle:"sample".into(),
        }).unwrap();
        assert_eq!(out, serde_json::json!({
            "schemaVersion":1,"equipped":{"cape":"zero-orchard-moth"},"revision":2,
            "generation":4,"handle":"sample"
        }));
    }
}

/// Export only the authenticated user's existing Zero cape. The game never receives a bearer.
pub(crate) async fn cape_for_game() -> Option<String> {
    #[derive(Deserialize)]
    struct Cape { id: String, png: String }
    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct Export { schema_version: u8, cape: Option<Cape> }
    let (generation, token) = {
        let state = lock().ok()?;
        let session = state.session.as_ref().filter(|s| s.end > Instant::now())?;
        (state.generation, session.token.clone())
    };
    let response = http().ok()?.get(format!("{API}/wardrobe/game-cape"))
        .timeout(Duration::from_millis(2400))
        .bearer_auth(token).send().await.ok()?;
    if !response.status().is_success() { return None; }
    let result: Export = bounded_body(response, 6144).await.ok()?;
    let cape = result.cape?;
    if result.schema_version != 1 || !wardrobe_id(&cape.id) || !(40..=5464).contains(&cape.png.len())
        || !cape.png.starts_with("iVBORw0KGgo") || !cape.png.bytes().all(|b| {
            b.is_ascii_alphanumeric() || [b'+',b'/',b'='].contains(&b)
        }) { return None; }
    let state = lock().ok()?;
    state.session.as_ref().filter(|s| s.end > Instant::now() && state.generation == generation)?;
    Some(cape.png)
}
