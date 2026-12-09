// Install of modpacks from a .mrpack file the player picked. Mods are downloaded by the list in the file (download_pack_entries). Temporary files go to data/tmp.
use crate::engine::*;
use serde_json::Value;
use std::path::Path;
use tauri::AppHandle;

const EMBEDDED_LIST_CAP: usize = 200;
/// Set on an imported build whose archive carried its own jars; the build page asks to check them.
pub const EMBEDDED_JARS_KEY: &str = "embeddedJars";

/// Jars an archive ships as plain files in its overrides instead of naming them
/// in the index: no catalogue vouches for them, so the player is asked to look.
pub(crate) fn embedded_jars(root: &Path, overrides: &[&str]) -> Vec<String> {
    let mut out = vec![];
    for ov in overrides {
        let Ok(dir) = safe_join(root, &format!("{}/mods", ov)) else { continue };
        let Ok(rd) = std::fs::read_dir(&dir) else { continue };
        for e in rd.flatten() {
            let name = e.file_name().to_string_lossy().to_string();
            let low = name.to_ascii_lowercase();
            if e.path().is_file() && (low.ends_with(".jar") || low.ends_with(".jar.disabled")) && !out.contains(&name) {
                out.push(name);
            }
            if out.len() >= EMBEDDED_LIST_CAP {
                return out;
            }
        }
    }
    out.sort();
    out
}

pub(crate) fn note_embedded_jars(profile: &str, jars: Vec<String>) {
    if jars.is_empty() {
        return;
    }
    let mut patch = serde_json::Map::new();
    patch.insert(EMBEDDED_JARS_KEY.into(), serde_json::json!(jars));
    merge_settings(profile, patch);
}

/// The player looked at the list: the build page stops asking.
pub fn dismiss_embedded_jars(profile: &str) {
    let mut patch = serde_json::Map::new();
    patch.insert(EMBEDDED_JARS_KEY.into(), Value::Null);
    merge_settings(profile, patch);
}

fn unique_name(base: &str) -> String {
    unique_profile_name(base)
}

fn commit(prof: Profile) -> Result<Profile, String> {
    let mut all = load_profiles();
    all.retain(|p| p.name != prof.name);
    all.insert(0, prof.clone());
    save_profiles(&all)?;
    Ok(prof)
}

/// Where an import reports. A catalogue install runs as a job: its card shows
/// only the job's own progress and its «Отменить» sets only the job's flag, so
/// an import reporting elsewhere looked frozen for the whole mod download and
/// could not be stopped.
pub(crate) struct ImportJob<'a> {
    pub job: &'a Job,
    pub from: f32,
    pub to: f32,
}

#[derive(Clone, Copy)]
struct Progress<'a> {
    app: &'a AppHandle,
    job: Option<&'a ImportJob<'a>>,
}

impl Progress<'_> {
    fn step(&self, pct: f32, msg: &str) {
        match self.job {
            Some(j) => j.job.emit(self.app, j.from + (j.to - j.from) * pct.clamp(0.0, 100.0) / 100.0, msg),
            None => emit(self.app, "mod", pct, msg),
        }
    }

    fn check(&self) -> Result<(), String> {
        self.job.map_or(Ok(()), |j| j.job.check())
    }

    fn cancel_flag(&self) -> Option<&Halt> {
        self.job.map(|j| j.job.cancel_flag())
    }
}

/// mrpack: download every index entry from its mirrors, then apply overrides/.
async fn from_mrpack(progress: Progress<'_>, ex: &Path, name_hint: &str) -> Result<Profile, String> {
    let idx: Value = serde_json::from_slice(&std::fs::read(ex.join("modrinth.index.json")).map_err(|e| e.to_string())?)
        .map_err(|e| e.to_string())?;
    let deps = &idx["dependencies"];
    let mc = deps["minecraft"].as_str().ok_or("В .mrpack нет версии Minecraft")?.to_string();
    check_version_id(&mc)?;
    let (lid, fabric, dep_key) = if deps.get("neoforge").is_some() { ("neoforge", false, "neoforge") }
        else if deps.get("forge").is_some() { ("forge", false, "forge") }
        else if deps.get("quilt-loader").is_some() { ("quilt", true, "quilt-loader") }
        else if deps.get("fabric-loader").is_some() { ("fabric", true, "fabric-loader") }
        else { ("vanilla", false, "") };
    let loader_version = deps[dep_key].as_str().filter(|v| !v.is_empty()).map(String::from);
    if let Some(lv) = &loader_version {
        check_loader_version(lv)?;
    }
    let pname = unique_name(idx["name"].as_str().unwrap_or(name_hint));
    let pdir = profile_dir(&pname);
    std::fs::create_dir_all(pdir.join("mods")).map_err(|e| e.to_string())?;
    let files = idx["files"].as_array().cloned().unwrap_or_default();
    let fetched = match pack_entries(&files, &pdir) {
        Ok(entries) => download_pack_entries(entries, progress.cancel_flag(), &|n, total| {
            progress.step(20.0 + 60.0 * (n as f32 / total.max(1) as f32), &format!("Файлы сборки {}/{}", n, total));
        })
        .await,
        Err(e) => Err(e),
    };
    if let Err(e) = fetched.and_then(|()| progress.check()) {
        // Install failed: remove the half-installed folder of the new modpack.
        let _ = std::fs::remove_dir_all(&pdir);
        return Err(e);
    }
    for ov in ["overrides", "client-overrides"] {
        let src = ex.join(ov);
        if src.exists() { let _ = copy_overrides(&src, &pdir); }
    }
    record_pack_origin_at(&pdir);
    let prof = commit(Profile { name: pname, version: mc, fabric, loader: Some(lid.into()), loader_version, icon: None })?;
    apply_author_meta(&prof.name, read_author_meta(ex));
    note_embedded_jars(&prof.name, embedded_jars(ex, &["overrides", "client-overrides"]));
    Ok(prof)
}

/// CurseForge manifest: mods resolved by projectID/fileID through the CF API.
async fn from_cf_manifest(progress: Progress<'_>, ex: &Path, name_hint: &str) -> Result<Profile, String> {
    let man: Value = serde_json::from_slice(&std::fs::read(ex.join("manifest.json")).map_err(|e| e.to_string())?)
        .map_err(|e| e.to_string())?;
    let mc = man["minecraft"]["version"].as_str().ok_or("В manifest.json нет версии Minecraft")?.to_string();
    check_version_id(&mc)?;
    let loader_full = man["minecraft"]["modLoaders"].as_array()
        .and_then(|a| a.iter().find(|m| m["primary"] == true).or_else(|| a.first()))
        .and_then(|m| m["id"].as_str()).unwrap_or("").to_string();
    let (lid, loader_version) = split_loader_id(&loader_full);
    if let Some(lv) = &loader_version {
        check_loader_version(lv)?;
    }
    let pname = unique_name(man["name"].as_str().unwrap_or(name_hint));
    let pdir = profile_dir(&pname);
    std::fs::create_dir_all(pdir.join("mods")).map_err(|e| e.to_string())?;
    let list = man["files"].as_array().cloned().unwrap_or_default();
    let fetched = cf_fetch_manifest_files(&list, &pdir.join("mods"), progress.cancel_flag(), &|n, total| {
        progress.step(20.0 + 60.0 * (n as f32 / total.max(1) as f32), &format!("Моды {}/{}", n, total));
    })
    .await;
    let verdict = progress.check().and(fetched.map(|_| ()).map_err(|e| {
        if e == CANCELLED { e } else { format!("Не скачались файлы сборки: {}", e) }
    }));
    if let Err(e) = verdict {
        let _ = std::fs::remove_dir_all(&pdir);
        return Err(e);
    }
    for name in [man["overrides"].as_str().filter(|s| !s.is_empty()).unwrap_or("overrides"), "client-overrides"] {
        let ov = safe_join(ex, name)?;
        if ov.exists() { copy_overrides(&ov, &pdir).map_err(|e| e.to_string())?; }
    }
    record_pack_origin_at(&pdir);
    let fabric = matches!(lid.as_str(), "fabric" | "quilt");
    let prof = commit(Profile { name: pname, version: mc, fabric, loader: Some(lid), loader_version, icon: None })?;
    let mut meta = read_author_meta(ex);
    if meta.ram_mb == 0 {
        meta.ram_mb = man["minecraft"]["recommendedRam"].as_u64().unwrap_or(0).min(u32::MAX as u64) as u32;
    }
    apply_author_meta(&prof.name, meta);
    let ov_name = man["overrides"].as_str().filter(|s| !s.is_empty()).unwrap_or("overrides");
    note_embedded_jars(&prof.name, embedded_jars(ex, &[ov_name, "client-overrides"]));
    Ok(prof)
}

/// Что известно о сборке заранее, без её файлов: карточка каталога Millida
/// называет версию игры и загрузчик. Готовая сборка каталога — это просто папка
/// игры в zip, и по одним модам версию не всегда видно.
#[derive(Clone, Default)]
pub(crate) struct PackHint {
    pub version: String,
    pub loader: String,
    pub loader_version: Option<String>,
}

/// Plain client folder: version and loader are detected from the game files.
fn from_plain_dir(dir: &Path, name_hint: &str, hint: Option<&PackHint>) -> Result<Profile, String> {
    // a Prism / MultiMC export knows its version and loader from mmc-pack.json
    // and keeps memory and Java arguments in instance.cfg next to the game
    if dir.join("mmc-pack.json").is_file() {
        if let Some(found) = read_instance_dir(dir, "Prism Launcher") {
            vouch(dir);
            return import_instance(dir.to_string_lossy().to_string(), unique_name(name_hint), found.version, found.loader);
        }
    }
    let game = instance_game_dir(dir).unwrap_or(dir.to_path_buf());
    let (mut version, mut loader) = detect_from_game_dir(&game).unwrap_or_else(|| (String::new(), "vanilla".into()));
    // Карточка знает сборку лучше, чем догадка по модам: её версию ставил автор.
    let known = hint.filter(|h| !h.version.is_empty());
    if let Some(h) = known {
        version = h.version.clone();
        if !h.loader.is_empty() { loader = h.loader.clone(); }
    }
    if version.is_empty() {
        return Err("Не удалось определить версию Minecraft — импортируй .mrpack или zip с manifest.json".into());
    }
    let pname = unique_name(name_hint);
    vouch(&game);
    let prof = import_instance(game.to_string_lossy().to_string(), pname, version, loader)?;
    let Some(lv) = known.and_then(|h| h.loader_version.clone()).filter(|v| !v.is_empty()) else { return Ok(prof) };
    commit(Profile { loader_version: Some(lv), ..prof })
}

fn base_name(p: &Path) -> String {
    p.file_stem().map(|s| s.to_string_lossy().to_string()).unwrap_or_else(|| "Сборка".into())
}

const PRIVATE_CLIENT_FILE: &str = "Purrlix-Fabric-1.21.11-0.2.55-Splash-Fix.jar";
const PRIVATE_CLIENT_SHA256: &str = "135cbb3fc313d724726ff121afdb82a2cb3a83b135e3f0541d8fe58c5547faab";
const PRIVATE_CLIENT_BYTES: u64 = 9837949;
const PRIVATE_CLIENT_MC: &str = "1.21.11";
pub(crate) const PRIVATE_CLIENT_LOADER: &str = "0.19.5";
const PRIVATE_API_FILE: &str = "fabric-api-0.141.6+1.21.11.jar";
const PRIVATE_API_BYTES: u64 = 2426039;
const PRIVATE_API_SHA512: &str = "852d3682c4f353fd0ca86546af8578513e8bcf628377fa9d49c556bc59c5024c69ab56c92fc6dfba11fed19e4316a3f5636e7e07fd3d96f7043b531aef59b637";

#[derive(Default, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PurrlixSetupReport {
    pub installed: Vec<String>,
    pub skipped: Vec<String>,
}

#[derive(serde::Serialize)]
pub struct PurrlixProfileSetup {
    #[serde(flatten)]
    pub profile: Profile,
    #[serde(rename = "purrlixSetup")]
    pub setup: PurrlixSetupReport,
}

pub(crate) struct PurrlixPrivateKit {
    jar: Vec<u8>,
    api: Vec<u8>,
}

fn private_loader_matches(mc: &str, loader: &str, pinned: Option<&str>) -> bool {
    mc == PRIVATE_CLIENT_MC && loader == "fabric" && pinned.is_none_or(|v| v == PRIVATE_CLIENT_LOADER)
}

fn read_regular_exact(path: &Path, bytes: u64) -> Option<Vec<u8>> {
    use std::io::Read;
    let m = std::fs::symlink_metadata(path).ok()?;
    if !m.is_file() || m.len() != bytes { return None; }
    let mut buf = Vec::with_capacity(bytes as usize);
    std::fs::File::open(path).ok()?.take(bytes + 1).read_to_end(&mut buf).ok()?;
    (buf.len() as u64 == bytes).then_some(buf)
}

/// Only reuse the already imported, enabled client and its known-good API.
/// No browser URL, arbitrary file path, or downloaded substitute is accepted.
pub(crate) fn previous_purrlix_private_kit(mc: &str, loader: &str, pinned: Option<&str>) -> Option<PurrlixPrivateKit> {
    use sha2::{Digest, Sha512};
    if !private_loader_matches(mc, loader, pinned) { return None; }
    load_profiles().into_iter()
        .filter(|p| p.name.starts_with("Purrlix Splash Fix")
            && p.version == PRIVATE_CLIENT_MC && p.loader_id() == "fabric"
            && p.loader_version.as_deref() == Some(PRIVATE_CLIENT_LOADER))
        .find_map(|p| {
            let mods = profile_dir(&p.name).join("mods");
            let jar = read_regular_exact(&mods.join(PRIVATE_CLIENT_FILE), PRIVATE_CLIENT_BYTES)?;
            if !is_private_client(&jar) { return None; }
            let api = read_regular_exact(&mods.join(PRIVATE_API_FILE), PRIVATE_API_BYTES)?;
            if format!("{:x}", Sha512::digest(&api)) != PRIVATE_API_SHA512 { return None; }
            Some(PurrlixPrivateKit { jar, api })
        })
}

fn write_new_file(path: &Path, bytes: &[u8]) -> std::io::Result<()> {
    use std::io::Write;
    let mut out = std::fs::OpenOptions::new().create_new(true).write(true).open(path)?;
    if let Err(e) = out.write_all(bytes) {
        drop(out);
        let _ = std::fs::remove_file(path);
        return Err(e);
    }
    Ok(())
}

const PERF_MODS: &[(&str, &str)] = &[
    ("fabric-api", "Fabric API"),
    ("sodium", "Sodium"),
    ("lithium", "Lithium"),
    ("ferrite-core", "FerriteCore"),
    ("dynamic-fps", "Dynamic FPS"),
    ("immediatelyfast", "ImmediatelyFast"),
];

fn auto_perf_candidates(has_api: bool, bad_driver: bool) -> impl Iterator<Item = (&'static str, &'static str)> {
    PERF_MODS.iter().copied().filter(move |(slug, _)| {
        !(has_api && *slug == "fabric-api")
            && !(bad_driver && matches!(*slug, "sodium" | "immediatelyfast"))
    })
}

// delete_content operates on the enabled name and its disabled sibling.
fn auto_candidate_is_new(prior: &std::collections::HashSet<std::ffi::OsString>, name: &str) -> bool {
    let disabled = format!("{name}.disabled");
    !prior.iter().any(|file| {
        let file = file.to_string_lossy();
        file.eq_ignore_ascii_case(name) || file.eq_ignore_ascii_case(&disabled)
    })
}

/// For new launcher-created Fabric builds only. Imported third-party packs,
/// existing profiles, JVM flags, worlds and graphics settings stay unchanged.
pub(crate) async fn setup_new_purrlix_fabric(
    app: &AppHandle, profile: &Profile, performance: bool, kit: Option<PurrlixPrivateKit>, imported_client: bool,
) -> PurrlixSetupReport {
    let mut result = PurrlixSetupReport::default();
    if profile.loader_id() != "fabric" { return result; }
    let mut has_api = imported_client;
    if imported_client {
        result.installed.extend(["Splash Fix".into(), "Fabric API".into()]);
    } else if let Some(kit) = kit {
        let mods = profile_dir(&profile.name).join("mods");
        if std::fs::create_dir_all(&mods).is_ok() && write_new_file(&mods.join(PRIVATE_API_FILE), &kit.api).is_ok() {
            has_api = true;
            result.installed.push("Fabric API".into());
            if write_new_file(&mods.join(PRIVATE_CLIENT_FILE), &kit.jar).is_ok() {
                result.installed.push("Splash Fix".into());
            } else {
                result.skipped.push("Splash Fix (could not copy the JAR)".into());
            }
        } else {
            result.skipped.push("Splash Fix (could not copy the matching Fabric API)".into());
        }
    }
    if !performance { return result; }
    let bad_driver = driver_issue().is_some();
    if bad_driver {
        result.skipped.extend([
            "Sodium (incompatible graphics driver)".into(),
            "ImmediatelyFast (graphics-driver safety check)".into(),
        ]);
    }
    let mods = profile_dir(&profile.name).join("mods");
    for (slug, title) in auto_perf_candidates(has_api, bad_driver) {
        if refuse_author_locked(&profile.name, "mod").is_err() {
            result.skipped.push(title.into());
            continue;
        }
        // Snapshot actual filenames immediately before each candidate so a
        // failed automatic check can never remove an earlier/manual JAR.
        let prior = match std::fs::read_dir(&mods) {
            Ok(entries) => entries
                .map(|entry| entry.map(|entry| entry.file_name()))
                .collect::<std::io::Result<std::collections::HashSet<_>>>(),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(Default::default()),
            Err(e) => Err(e),
        };
        let Ok(prior) = prior else {
            result.skipped.push(format!("{title} (mods folder could not be checked)"));
            continue;
        };
        // install_mod deliberately has allow_mismatch=false (exact game and loader).
        match install_mod(app.clone(), slug.into(), profile.version.clone(), profile.name.clone()).await {
            Ok(out) if !out.file.is_empty() => {
                let blockers = settle_installed_jar(&profile.name, &out.file).await;
                // The earlier catalog warning can be stale after settlement;
                // only verified loader/dependency blockers justify rollback.
                if blockers.is_clear() {
                    result.installed.push(title.into());
                } else if !auto_candidate_is_new(&prior, &out.file) {
                    result.skipped.push(format!("{title} (incompatible; existing file was left untouched)"));
                } else if delete_content(&profile.name, "mod", &out.file).is_ok() {
                    result.skipped.push(format!("{title} (incompatible or missing dependencies)"));
                } else {
                    result.skipped.push(format!("{title} (could not remove a new incompatible file; check Mods before Play)"));
                }
            }
            _ => result.skipped.push(format!("{title} (no compatible download or unavailable)")),
        }
    }
    result
}


/// Approve exactly the user's selected byte-verified client, never the older
/// built-in mod. There is no URL/hash upload for this private file.
fn is_private_client(bytes: &[u8]) -> bool {
    use sha2::{Digest, Sha256};
    bytes.len() as u64 == PRIVATE_CLIENT_BYTES
        && format!("{:x}", Sha256::digest(bytes)) == PRIVATE_CLIENT_SHA256
}

struct LocalPackStaging(std::path::PathBuf);
impl Drop for LocalPackStaging {
    fn drop(&mut self) { let _ = std::fs::remove_dir_all(&self.0); }
}

pub async fn import_private_client_jar(app: AppHandle) -> Result<Profile, String> {
    use std::io::Read;
    use std::sync::atomic::{AtomicU64, Ordering};
    static SEQ: AtomicU64 = AtomicU64::new(0);
    let Some(picked) = pick_file(dialog().add_filter("Zero Client JAR", &["jar"])
        .set_title("Choose the 0.2.55 Splash Fix JAR")).await else {
        return Err("Cancelled".into());
    };
    let file = std::fs::File::open(&picked).map_err(|e| e.to_string())?;
    if !file.metadata().map_err(|e| e.to_string())?.is_file() {
        return Err("Choose the Splash Fix JAR file.".into());
    }
    let mut bytes = Vec::new();
    file.take(PRIVATE_CLIENT_BYTES + 1).read_to_end(&mut bytes).map_err(|e| e.to_string())?;
    if !is_private_client(&bytes) {
        return Err("This is not the verified Purrlix 0.2.55 Splash Fix JAR for Minecraft 1.21.11.".into());
    }
    let root = data_dir().join("tmp");
    std::fs::create_dir_all(&root).map_err(|e| e.to_string())?;
    let seq = SEQ.fetch_add(1, Ordering::Relaxed);
    let work = root.join(format!("purrlix-client-import-{}-{seq}", std::process::id()));
    // Do not reuse or erase a pre-existing temporary directory.
    std::fs::create_dir(&work).map_err(|e| e.to_string())?;
    let staging = LocalPackStaging(work);
    let mods = staging.0.join("overrides").join("mods");
    std::fs::create_dir_all(&mods).map_err(|e| e.to_string())?;
    std::fs::write(mods.join(PRIVATE_CLIENT_FILE), &bytes).map_err(|e| e.to_string())?;
    let index = serde_json::json!({
        "formatVersion": 1, "game": "minecraft", "versionId": "splash-fix-0.2.55",
        "name": "Purrlix Splash Fix 1.21.11",
        "dependencies": {"minecraft": PRIVATE_CLIENT_MC, "fabric-loader": PRIVATE_CLIENT_LOADER},
        "files": [{
            "path": format!("mods/{PRIVATE_API_FILE}"),
            "downloads": ["https://cdn.modrinth.com/data/P7dR8mSH/versions/6qAuTtLR/fabric-api-0.141.6%2B1.21.11.jar"],
            "hashes": {"sha1": "c98467cbbaf4d197377266795ae015f4130d65b6", "sha512": PRIVATE_API_SHA512},
            "fileSize": PRIVATE_API_BYTES, "env": {"client":"required", "server":"unsupported"}
        }]
    });
    std::fs::write(staging.0.join("modrinth.index.json"), index.to_string()).map_err(|e| e.to_string())?;
    let profile = from_mrpack(Progress { app: &app, job: None }, &staging.0, "Purrlix Splash Fix").await?;
    let installed = std::fs::read(profile_dir(&profile.name).join("mods").join(PRIVATE_CLIENT_FILE))
        .map_err(|_| "The selected JAR could not be copied into the new build.")?;
    if !is_private_client(&installed) { return Err("The installed JAR failed verification.".into()); }
    Ok(profile)
}

#[cfg(test)]
mod private_client_setup_tests {
    #[test]
    fn private_kit_is_only_for_the_exact_supported_target() {
        use super::private_loader_matches as ok;
        assert!(ok("1.21.11", "fabric", None));
        assert!(ok("1.21.11", "fabric", Some("0.19.5")));
        assert!(!ok("1.21.11", "fabric", Some("0.18.4")));
        assert!(!ok("1.21.11", "quilt", None));
        assert!(!ok("1.21.10", "fabric", None));
    }

    #[test]
    fn curated_set_skips_pinned_api_duplicates_and_known_bad_drivers() {
        use super::auto_perf_candidates as candidates;
        let slugs = |api, bad| candidates(api, bad).map(|(slug, _)| slug).collect::<Vec<_>>();
        assert_eq!(slugs(false, false), ["fabric-api", "sodium", "lithium", "ferrite-core", "dynamic-fps", "immediatelyfast"]);
        assert_eq!(slugs(true, false), ["sodium", "lithium", "ferrite-core", "dynamic-fps", "immediatelyfast"]);
        assert_eq!(slugs(true, true), ["lithium", "ferrite-core", "dynamic-fps"]);
        assert_eq!(slugs(false, true), ["fabric-api", "lithium", "ferrite-core", "dynamic-fps"]);
    }

    #[test]
    fn rollback_never_targets_an_existing_enabled_or_disabled_jar() {
        let before = ["Unrelated.jar", "SODIUM.JAR.DISABLED", "Fabric-API.jar"]
            .into_iter().map(std::ffi::OsString::from).collect();
        assert!(super::auto_candidate_is_new(&before, "dynamic-fps.jar"));
        assert!(!super::auto_candidate_is_new(&before, "sodium.jar"));
        assert!(!super::auto_candidate_is_new(&before, "fabric-api.jar"));
    }

    #[test]
    fn local_install_never_overwrites_an_existing_mod() {
        let work = std::env::temp_dir().join(format!("purrlix-auto-mod-test-{}", std::process::id()));
        std::fs::create_dir(&work).unwrap();
        let temp = super::LocalPackStaging(work);
        let jar = temp.0.join("client.jar");
        super::write_new_file(&jar, b"original").unwrap();
        assert!(super::write_new_file(&jar, b"other").is_err());
        assert_eq!(super::read_regular_exact(&jar, 8).unwrap().as_slice(), b"original");
        assert!(super::read_regular_exact(&jar, 5).is_none());
    }

    #[test]
    fn does_not_accept_a_renamed_jar() {
        assert!(!super::is_private_client(b"PK fake version"));
        assert!(!super::is_private_client(&vec![0; super::PRIVATE_CLIENT_BYTES as usize]));
    }
}

pub async fn import_pack_file(app: AppHandle, path: Option<String>) -> Result<Profile, String> {
    // The path from the webview is ignored: only a native pick or a drop the OS
    // itself handed to the window may name a file, so a compromised webview
    // cannot aim the import at arbitrary files.
    let _ = path;
    let picked = pick_file(
        dialog()
            .add_filter(crate::engine::ui("Сборка Minecraft"), &["mrpack", "zip"])
            .set_title(crate::engine::ui("Файл сборки (.mrpack или .zip)")),
    )
    .await
    .ok_or("Отменено")?;
    import_pack_path(app, picked).await
}

pub async fn import_pack_path(app: AppHandle, picked: std::path::PathBuf) -> Result<Profile, String> {
    if picked.is_dir() { return from_plain_dir(&picked, &base_name(&picked), None); }
    if !picked.exists() { return Err("Файл не найден".into()) }
    let hint = base_name(&picked);
    import_pack_archive(&app, None, &picked, &hint, None, "packfile").await
}

/// Архив сборки, уже лежащий на диске: выбранный в проводнике или скачанный
/// лаунчером из каталога Millida. `work` — имя папки распаковки: две установки
/// разных сборок не должны делить одну.
pub(crate) async fn import_pack_archive(
    app: &AppHandle,
    job: Option<&ImportJob<'_>>,
    archive: &Path,
    name_hint: &str,
    hint: Option<&PackHint>,
    work: &str,
) -> Result<Profile, String> {
    let progress = Progress { app, job };
    progress.step(10.0, "Распаковываем сборку…");
    let ex = data_dir().join("tmp").join(work);
    let _ = std::fs::remove_dir_all(&ex);
    std::fs::create_dir_all(&ex).map_err(|e| e.to_string())?;
    unzip_to(archive, &ex).map_err(|e| format!("Не удалось распаковать: {}", e))?;
    // the archive may be wrapped in a single top-level folder
    let root = {
        let mut r = ex.clone();
        for _ in 0..2 {
            if r.join("modrinth.index.json").exists() || r.join("manifest.json").exists() || r.join("mmc-pack.json").exists() { break }
            let mut dirs = std::fs::read_dir(&r).map_err(|e| e.to_string())?
                .flatten()
                .filter(|e| e.path().is_dir())
                .map(|e| e.path())
                .collect::<Vec<_>>();
            if dirs.len() == 1 { r = dirs.pop().unwrap() } else { break }
        }
        r
    };
    let res = if root.join("modrinth.index.json").exists() {
        from_mrpack(progress, &root, name_hint).await
    } else if root.join("manifest.json").exists() {
        from_cf_manifest(progress, &root, name_hint).await
    } else {
        from_plain_dir(&root, name_hint, hint)
    };
    let _ = std::fs::remove_dir_all(&ex);
    if res.is_ok() { progress.step(100.0, "Сборка импортирована") }
    res
}

