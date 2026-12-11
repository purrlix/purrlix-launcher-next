//! The built-in 1.21.11 Game Menu uses one reviewed archive, never a path,
//! version, checksum or URL supplied by the renderer.
use crate::engine::*;
use futures::TryStreamExt;
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::{io::Cursor, path::PathBuf, sync::atomic::{AtomicU64, AtomicUsize, Ordering}};
use tauri::AppHandle;

const ARCHIVE: &[u8] = include_bytes!("zero-assets/lobby.mrpack");
const ARCHIVE_SHA: &str = include_str!("zero-assets/lobby.sha256");
const MC: &str = "1.21.11";
const FABRIC: &str = "0.19.5";
const EXPECTED_ENTRIES: [&str; 7] = [
    "modrinth.index.json",
    "overrides/config/polyplus-lobby.json",
    "overrides/config/polyplus-mainmenu.json",
    "overrides/config/polyplus.json",
    "overrides/config/themes.json",
    "overrides/mods/Zero-Client-Game-Menu-1.21.11.jar",
    "overrides/polyplus/lobby/scenes.json",
];
const EXPECTED_MODS: [&str; 5] = [
    "mods/polyplus-2.6.4+1.21.11.jar",
    "mods/OneConfig-1.21.11-fabric-1.11.2.jar",
    "mods/fabric-language-kotlin-1.14.4+kotlin.2.5.0.jar",
    "mods/fabric-api-0.141.7+1.21.11.jar",
    "mods/polycompose-1.21.11-fabric-3.1.5.jar",
];

struct PinnedFile { path: String, url: String, sha512: String, bytes: u64 }

fn parse_manifest(manifest: &Value) -> Result<Vec<PinnedFile>, String> {
    let fail = || "The built-in lobby manifest failed verification.".to_owned();
    let deps = manifest["dependencies"].as_object().ok_or_else(fail)?;
    if manifest["formatVersion"].as_u64() != Some(1) || manifest["game"].as_str() != Some("minecraft")
        || deps.len() != 2 || deps.get("minecraft").and_then(Value::as_str) != Some(MC) || deps.get("fabric-loader").and_then(Value::as_str) != Some(FABRIC) {
        return Err(fail());
    }
    let files = manifest["files"].as_array().filter(|f| f.len() == EXPECTED_MODS.len()).ok_or_else(fail)?;
    let mut seen = std::collections::HashSet::new();
    let mut result = Vec::with_capacity(files.len());
    let mut total = 0u64;
    for f in files {
        let path = f["path"].as_str().filter(|p| EXPECTED_MODS.contains(p)).ok_or_else(fail)?;
        if !seen.insert(path) || f["env"]["client"].as_str() != Some("required") { return Err(fail()); }
        let url = f["downloads"].as_array().filter(|list| list.len() == 1)
            .and_then(|list| list.first()).and_then(|u| u.as_str()).ok_or_else(fail)?;
        let parsed = url::Url::parse(url).map_err(|_| fail())?;
        if parsed.scheme() != "https" || parsed.host_str() != Some("cdn.modrinth.com")
            || parsed.port().is_some() || parsed.password().is_some() || !parsed.username().is_empty()
            || parsed.query().is_some() || parsed.fragment().is_some() || !parsed.path().starts_with("/data/")
            || !parsed.path().contains("/versions/") || !parsed.path().ends_with(".jar") {
            return Err(fail());
        }
        let sha512 = f["hashes"]["sha512"].as_str()
            .filter(|s| s.len() == 128 && s.bytes().all(|b| b.is_ascii_hexdigit())).ok_or_else(fail)?;
        let bytes = f["fileSize"].as_u64().filter(|n| (1..=100_000_000).contains(n)).ok_or_else(fail)?;
        total += bytes;
        result.push(PinnedFile { path: path.into(), url: url.into(), sha512: sha512.into(), bytes });
    }
    if total != 133_221_235 { return Err(fail()); }
    Ok(result)
}

fn validate_archive(bytes: &[u8], expected_sha: &str) -> Result<(), String> {
    let fail = || "The built-in lobby archive failed verification.".to_owned();
    if bytes.len() > 262_144 || format!("{:x}", Sha256::digest(bytes)) != expected_sha.trim() {
        return Err(fail());
    }
    let mut archive = zip::ZipArchive::new(Cursor::new(bytes)).map_err(|_| fail())?;
    if archive.len() != EXPECTED_ENTRIES.len() { return Err(fail()); }
    let mut seen = std::collections::HashSet::new();
    for i in 0..archive.len() {
        let item = archive.by_index(i).map_err(|_| fail())?;
        if !EXPECTED_ENTRIES.contains(&item.name()) || item.size() > 524_288 || !seen.insert(item.name().to_owned()) {
            return Err(fail());
        }
    }
    Ok(())
}

/// A directory created by this install and owned exclusively until committed.
struct UncommittedDir(Option<PathBuf>);
impl Drop for UncommittedDir {
    fn drop(&mut self) {
        if let Some(path) = self.0.take() { let _ = std::fs::remove_dir_all(path); }
    }
}

pub async fn install_zero_seasonal_lobby(app: AppHandle) -> Result<Profile, String> {
    static INSTALLING: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
    static STAGING_ID: AtomicU64 = AtomicU64::new(0);
    let _lock = INSTALLING.try_lock().map_err(|_| "The 3D Lobby is already being set up.".to_owned())?;
    validate_archive(ARCHIVE, ARCHIVE_SHA)?;
    let root = data_dir().join("tmp");
    std::fs::create_dir_all(&root).map_err(|e| e.to_string())?;
    let work = root.join(format!("zero-lobby-{}-{}", std::process::id(), STAGING_ID.fetch_add(1, Ordering::Relaxed)));
    std::fs::create_dir(&work).map_err(|e| e.to_string())?;
    let _work = UncommittedDir(Some(work.clone()));
    let archive = work.join("lobby.mrpack");
    let unpacked = work.join("unpacked");
    std::fs::write(&archive, ARCHIVE).map_err(|e| e.to_string())?;
    std::fs::create_dir(&unpacked).map_err(|e| e.to_string())?;
    unzip_to(&archive, &unpacked)?;
    let manifest: Value = serde_json::from_slice(&std::fs::read(unpacked.join("modrinth.index.json")).map_err(|e| e.to_string())?)
        .map_err(|e| e.to_string())?;
    let files = parse_manifest(&manifest)?;
    check_cancel()?;
    game_root_ready()?;
    let name = unique_profile_name("Zero Client");
    let target = profile_dir(&name);
    if let Some(parent) = target.parent() { std::fs::create_dir_all(parent).map_err(|e| e.to_string())?; }
    // Atomic reservation: never use an existing profile's folder, even on name collisions.
    std::fs::create_dir(&target).map_err(|e| e.to_string())?;
    let mut pending = UncommittedDir(Some(target.clone()));
    std::fs::create_dir(target.join("mods")).map_err(|e| e.to_string())?;
    let cancel = launch_cancel_flag();
    let count = AtomicUsize::new(0);
    let total = files.len();
    emit(&app, "mod", 12.0, "Downloading verified 3D Lobby mods…");
    futures::stream::iter(files.into_iter().map(Ok::<_, String>)).try_for_each_concurrent(3, |f| {
        let target = &target;
        let cancel = cancel.as_deref();
        let count = &count;
        let app = &app;
        async move {
            let dest = safe_join(target, &f.path).map_err(|e| e.to_string())?;
            // Strict digest and size only: never adopt a different CDN hash.
            download_checked_cancellable(&f.url, &dest, Some(Sum::Sha512(&f.sha512)), Some(f.bytes), cancel).await?;
            let done = count.fetch_add(1, Ordering::Relaxed) + 1;
            emit(app, "mod", 12.0 + 68.0 * done as f32 / total as f32, &format!("Verified 3D Lobby files {done}/{total}"));
            Ok(())
        }
    }).await?;
    check_cancel()?;
    copy_overrides(&unpacked.join("overrides"), &target).map_err(|e| e.to_string())?;
    check_cancel()?;
    let profile = Profile { name, version: MC.into(), fabric: true, loader: Some("fabric".into()), loader_version: Some(FABRIC.into()), icon: None };
    register_fresh_zero_lobby(&profile, ARCHIVE_SHA.trim())?;
    pending.0 = None;
    emit(&app, "mod", 100.0, "3D Lobby ready");
    Ok(profile)
}

#[cfg(test)]
mod zero_seasonal_lobby_tests {
    use super::*;
    use std::io::Read;

    #[test]
    fn validates_bundled_data_and_refuses_modified_zip() {
        assert!(validate_archive(ARCHIVE, ARCHIVE_SHA).is_ok());
        let mut changed = ARCHIVE.to_vec();
        changed[0] ^= 1;
        assert!(validate_archive(&changed, ARCHIVE_SHA).is_err());
    }

    #[test]
    fn manifest_is_only_the_verified_fabric_kit() {
        let mut zip = zip::ZipArchive::new(Cursor::new(ARCHIVE)).unwrap();
        let mut bytes = Vec::new();
        zip.by_name("modrinth.index.json").unwrap().read_to_end(&mut bytes).unwrap();
        let mut manifest: Value = serde_json::from_slice(&bytes).unwrap();
        assert_eq!(parse_manifest(&manifest).unwrap().len(), EXPECTED_MODS.len());
        let good_manifest = manifest.clone();
        manifest["files"][0]["downloads"][0] = serde_json::json!("https://example.net/changed.jar");
        assert!(parse_manifest(&manifest).is_err());
        manifest = good_manifest;
        manifest["dependencies"]["minecraft"] = serde_json::json!("1.21.4");
        assert!(parse_manifest(&manifest).is_err());
    }
}
