//! The built-in 1.21.11 Game Menu uses one reviewed archive, never a path,
//! version, checksum or URL supplied by the renderer.
use crate::engine::*;
use futures::TryStreamExt;
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::{io::Cursor, path::{Path, PathBuf}, sync::atomic::{AtomicU64, AtomicUsize, Ordering}};
use tauri::AppHandle;

const ARCHIVE: &[u8] = include_bytes!("zero-assets/lobby.mrpack");
const ARCHIVE_SHA: &str = include_str!("zero-assets/lobby.sha256");
const LEGACY_R2_SHA: &str = "53c624c707ddd82ebece790b4ca19c0c3bb059a809921f42cb987827cba6c4a7";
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
const EXPECTED_MODS: [&str; 9] = [
    "mods/polyplus-2.6.4+1.21.11.jar",
    "mods/OneConfig-1.21.11-fabric-1.11.2.jar",
    "mods/fabric-language-kotlin-1.14.4+kotlin.2.5.0.jar",
    "mods/fabric-api-0.141.7+1.21.11.jar",
    "mods/polycompose-1.21.11-fabric-3.1.5.jar",
    "mods/sodium-fabric-0.8.14+mc1.21.11.jar",
    "mods/lithium-fabric-0.21.4+mc1.21.11.jar",
    "mods/ferritecore-8.2.0-fabric.jar",
    "mods/ImmediatelyFast-Fabric-1.14.3+1.21.11.jar",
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
    if total != 136_413_694 { return Err(fail()); }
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

#[derive(serde::Serialize)]
#[serde(tag = "kind", content = "profile", rename_all = "camelCase")]
pub enum ZeroLobbyLaunch {
    Unchanged,
    Install,
    Installed(Profile),
}

fn local_settings(dir: &Path) -> Option<Value> {
    let file = dir.join("millida-settings.json");
    let stat = std::fs::symlink_metadata(&file).ok()?;
    if !stat.is_file() || stat.len() > 512 * 1024 { return None; }
    let value: Value = serde_json::from_slice(&std::fs::read(file).ok()?).ok()?;
    value.is_object().then_some(value)
}

fn plain_dir(path: &Path) -> bool {
    std::fs::symlink_metadata(path).is_ok_and(|m| m.is_dir() && !m.file_type().is_symlink())
}

fn stock_profile(profile: &Profile, dir: &Path, settings: &Value) -> bool {
    matches!(profile.name.as_str(), "Zero" | "Zero Client")
        && profile.version == MC && profile.loader_id() == "fabric"
        && plain_dir(dir) && settings.is_object()
        && ["zeroSeasonalLobbySha256", "modpackSlug", "catalogPackSlug", "embeddedJars",
            "packwizUrl", "serverPackUrl", "shareCode", "importSource"].iter().all(|key| settings.get(*key).is_none_or(Value::is_null))
}

// An older launcher-created R2 profile may also offer a separate R3
// setup. Its worlds, configuration and mods are never migrated or edited.
fn older_bundled_lobby(profile: &Profile, dir: &Path, settings: &Value) -> bool {
    profile.version == MC && profile.loader_id() == "fabric"
        && profile.loader_version.as_deref() == Some(FABRIC)
        && plain_dir(dir)
        && settings["zeroSeasonalLobbySha256"].as_str() == Some(LEGACY_R2_SHA)
        && ["modpackSlug", "catalogPackSlug", "embeddedJars", "packwizUrl",
            "serverPackUrl", "shareCode", "importSource"].iter().all(|key| settings.get(*key).is_none_or(Value::is_null))
}

fn installed_lobby(profile: &Profile, dir: &Path, settings: &Value) -> bool {
    let mods = dir.join("mods");
    let exact_mod_count = || {
        std::fs::read_dir(&mods).is_ok_and(|entries| entries.count() == EXPECTED_MODS.len() + 1)
    };
    profile.version == MC && profile.loader_id() == "fabric"
        && profile.loader_version.as_deref() == Some(FABRIC)
        && settings["zeroSeasonalLobbySha256"].as_str() == Some(ARCHIVE_SHA.trim())
        && plain_dir(dir) && plain_dir(&mods) && exact_mod_count()
        && EXPECTED_MODS.iter().chain(std::iter::once(&"mods/Zero-Client-Game-Menu-1.21.11.jar"))
            .all(|p| std::fs::symlink_metadata(dir.join(p)).is_ok_and(|m| m.is_file() && m.len() != 0))
}

pub fn zero_lobby_for_stock_profile(name: &str) -> ZeroLobbyLaunch {
    let profiles = super::store::read_profiles_file();
    let Some(current) = profiles.iter().find(|p| p.name == name) else { return ZeroLobbyLaunch::Unchanged; };
    let dir = profile_dir(name);
    let Some(settings) = local_settings(&dir) else { return ZeroLobbyLaunch::Unchanged; };
    if !stock_profile(current, &dir, &settings) && !older_bundled_lobby(current, &dir, &settings) {
        return ZeroLobbyLaunch::Unchanged;
    }
    for profile in &profiles {
        let dir = profile_dir(&profile.name);
        if local_settings(&dir).is_some_and(|settings| installed_lobby(profile, &dir, &settings)) {
            return ZeroLobbyLaunch::Installed(profile.clone());
        }
    }
    ZeroLobbyLaunch::Install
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
    let name = unique_profile_name("Zero Client 3D Lobby R3");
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

    fn launch_test_profile() -> Profile {
        Profile { name: "Zero".into(), version: MC.into(), fabric: true,
            loader: Some("fabric".into()), loader_version: Some(FABRIC.into()), icon: None }
    }

    fn launch_test_directory() -> (PathBuf, UncommittedDir) {
        static ID: AtomicU64 = AtomicU64::new(0);
        let dir = std::env::temp_dir().join(format!("zero-auto-lobby-test-{}-{}", std::process::id(), ID.fetch_add(1, Ordering::Relaxed)));
        std::fs::create_dir(&dir).unwrap();
        (dir.clone(), UncommittedDir(Some(dir)))
    }

    #[test]
    fn stock_launch_accepts_played_defaults_but_excludes_custom_names_and_import_metadata() {
        let (dir, _guard) = launch_test_directory();
        let mut profile = launch_test_profile();
        let clean = serde_json::json!({});
        assert!(stock_profile(&profile, &dir, &clean));
        assert!(!stock_profile(&profile, &dir, &serde_json::json!({"catalogPackSlug": "custom"})));
        assert!(!stock_profile(&profile, &dir, &serde_json::json!({"zeroSeasonalLobbySha256": ARCHIVE_SHA.trim()})));
        std::fs::create_dir(dir.join("saves")).unwrap();
        std::fs::write(dir.join("saves/World"), b"keep").unwrap();
        std::fs::create_dir(dir.join("mods")).unwrap();
        std::fs::write(dir.join("mods/sodium.jar"), b"existing optimization mod").unwrap();
        assert!(stock_profile(&profile, &dir, &clean));
        assert_eq!(std::fs::read(dir.join("saves/World")).unwrap(), b"keep");
        profile.name = "My build".into();
        assert!(!stock_profile(&profile, &dir, &clean));
        profile.name = "Zero Client".into();
        profile.version = "1.21.4".into();
        assert!(!stock_profile(&profile, &dir, &clean));
    }

    #[test]
    fn only_known_older_bundled_lobby_is_eligible_for_separate_setup() {
        let (dir, _guard) = launch_test_directory();
        let mut profile = launch_test_profile();
        profile.name = "Zero Client (2)".into();
        let r2 = serde_json::json!({"zeroSeasonalLobbySha256": LEGACY_R2_SHA});
        assert!(older_bundled_lobby(&profile, &dir, &r2));
        assert!(!older_bundled_lobby(&profile, &dir, &serde_json::json!({"zeroSeasonalLobbySha256": ARCHIVE_SHA.trim()})));
        assert!(!older_bundled_lobby(&profile, &dir, &serde_json::json!({"zeroSeasonalLobbySha256": LEGACY_R2_SHA, "modpackSlug": "imported"})));
        profile.version = "1.21.4".into();
        assert!(!older_bundled_lobby(&profile, &dir, &r2));
    }

    #[test]
    fn registered_lobby_reuse_requires_current_marker_and_required_mods() {
        let (dir, _guard) = launch_test_directory();
        let profile = launch_test_profile();
        let marker = serde_json::json!({"zeroSeasonalLobbySha256": ARCHIVE_SHA.trim()});
        std::fs::create_dir(dir.join("mods")).unwrap();
        for path in EXPECTED_MODS.iter().chain(std::iter::once(&"mods/Zero-Client-Game-Menu-1.21.11.jar")) {
            std::fs::write(dir.join(path), b"already installed").unwrap();
        }
        assert!(installed_lobby(&profile, &dir, &marker));
        assert!(!installed_lobby(&profile, &dir, &serde_json::json!({})));
        std::fs::write(dir.join("mods/extra.jar"), b"custom").unwrap();
        assert!(!installed_lobby(&profile, &dir, &marker));
        std::fs::remove_file(dir.join("mods/extra.jar")).unwrap();
        std::fs::remove_file(dir.join(EXPECTED_MODS[0])).unwrap();
        assert!(!installed_lobby(&profile, &dir, &marker));
    }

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
