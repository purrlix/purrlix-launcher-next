use serde_json::Value;
use std::{fs::{self, File}, io::Read, path::Path};
use zip::ZipArchive;

const JSON_LIMIT: u64 = 128 * 1024;
const JAR_LIMIT: u64 = 128 * 1024 * 1024;

fn small_json(z: &mut ZipArchive<File>, name: &str) -> Option<Value> {
    let item = z.by_name(name).ok()?;
    if item.size() > JSON_LIMIT { return None; }
    let mut bytes = Vec::new();
    item.take(JSON_LIMIT + 1).read_to_end(&mut bytes).ok()?;
    if bytes.len() as u64 > JSON_LIMIT { return None; }
    serde_json::from_slice(&bytes).ok()
}

fn purrlix_client(meta: &Value) -> bool {
    let name = meta["name"].as_str().unwrap_or("");
    let id = meta["id"].as_str().unwrap_or("");
    matches!(name, "Purrlix Launcher" | "Purrlix Client" | "Purrlix HUD")
        && matches!(id, "millida" | "purrlix" | "purrlix-client" | "purrlix-hud" | "purrlix_client" | "purrlix_hud")
}

fn required_minecraft(meta: &Value) -> Option<&str> {
    let raw = meta["depends"]["minecraft"].as_str()?;
    if raw == ">=1.21.11 <26.1" && meta["id"] == "millida" && meta["version"] == "0.2.55" {
        // This private client is distributed and tested for the 1.21.11 baseline.
        return Some("1.21.11");
    }
    let version = raw.strip_prefix('=').unwrap_or(raw);
    release_version(version).then_some(version)
}

fn release_version(s: &str) -> bool {
    let n = s.split('.').count();
    (2..=3).contains(&n) && s.len() <= 18
        && s.split('.').all(|p| !p.is_empty() && p.bytes().all(|c| c.is_ascii_digit()))
}

fn missing_mixins(z: &mut ZipArchive<File>, meta: &Value) -> usize {
    let Some(configs) = meta["mixins"].as_array() else { return 0 };
    let mut missing = 0;
    for item in configs.iter().take(32) {
        let name = item.as_str().or_else(|| {
            if item["environment"] == "server" { None } else { item["config"].as_str() }
        });
        let Some(name) = name else { continue };
        let Some(config) = small_json(z, name) else { continue };
        // The Splash Fix build declares optional injection configs, but still ships all listed classes.
        if config["required"].as_bool() == Some(false)
            && !(meta["id"] == "millida" && meta["version"] == "0.2.55") { continue; }
        let Some(pkg) = config["package"].as_str() else { continue };
        let pkg = pkg.replace('.', "/");
        for key in ["mixins", "client"] {
            let Some(names) = config[key].as_array() else { continue };
            for name in names.iter().take(1024).filter_map(Value::as_str) {
                let class = format!("{pkg}/{}.class", name.replace('.', "/"));
                if z.by_name(&class).is_err() { missing += 1; }
            }
        }
    }
    missing
}

// Read-only. Never rename, remove, install or execute a mod while checking.
pub(super) fn check(game_dir: &Path, loader: &str, minecraft: &str) -> Result<(), String> {
    let Ok(entries) = fs::read_dir(game_dir.join("mods")) else { return Ok(()) };
    let mut locals = Vec::new();
    let mut active = Vec::new();
    for entry in entries.flatten().filter(|e| {
        e.path().extension().and_then(|s| s.to_str()).is_some_and(|s| s.eq_ignore_ascii_case("jar"))
            && e.file_type().is_ok_and(|t| t.is_file())
    }).take(256) {
        let Ok(info) = entry.metadata() else { continue };
        if info.len() > JAR_LIMIT { continue; }
        let Ok(file) = File::open(entry.path()) else { continue };
        let Ok(mut jar) = ZipArchive::new(file) else { continue };
        let Some(meta) = small_json(&mut jar, "fabric.mod.json") else { continue };
        let Some(id) = meta["id"].as_str() else { continue };
        let file: String = entry.file_name().to_string_lossy().chars().filter(|c| !c.is_control()).take(100).collect();
        if purrlix_client(&meta) {
            locals.push((id.to_owned(), file.clone(), required_minecraft(&meta).map(str::to_owned), missing_mixins(&mut jar, &meta)));
        }
        active.push((id.to_owned(), file));
    }
    locals.sort();
    active.sort();
    for (id, file, version, missing) in locals {
        let copies: Vec<_> = active.iter().filter(|(other, _)| *other == id).map(|(_, name)| name.as_str()).collect();
        if copies.len() > 1 {
            return Err(format!("Multiple copies of the same client in mods: {}. Move the extra JAR out of this build's mods folder, then press Play again.", copies.join(", ")));
        }
        if !matches!(loader, "fabric" | "quilt") {
            return Err(format!("{file} is a Fabric client mod. Pick a Fabric build, or move this JAR out of this build's mods folder."));
        }
        if let Some(expected) = version {
            if release_version(minecraft) && expected != minecraft {
                return Err(format!("{file} is for Minecraft {expected}, but this build uses {minecraft}. Choose the matching Fabric build."));
            }
        }
        if missing != 0 {
            return Err(format!("{file} is incomplete: {missing} declared client classes are missing. Replace it with a complete Purrlix client JAR before pressing Play."));
        }
    }
    Ok(())
}

#[cfg(test)]
mod private_client_setup_tests_play_guard {
    use super::*;
    use std::{io::Write, path::PathBuf, sync::atomic::{AtomicUsize, Ordering}};
    static SERIAL: AtomicUsize = AtomicUsize::new(0);

    struct Build(PathBuf);
    impl Build {
        fn new() -> Self {
            let root = std::env::temp_dir().join(format!("purrlix-guard-{}-{}", std::process::id(), SERIAL.fetch_add(1, Ordering::Relaxed)));
            fs::create_dir_all(root.join("mods")).unwrap();
            Self(root)
        }
        fn jar(&self, file: &str, name: &str, complete: bool) {
            let out = File::create(self.0.join("mods").join(file)).unwrap();
            let mut zip = zip::ZipWriter::new(out);
            let opts = zip::write::SimpleFileOptions::default();
            zip.start_file("fabric.mod.json", opts).unwrap();
            write!(zip, "{}", serde_json::json!({
                "id": "millida", "name": name, "version": "0.2.55",
                "depends": {"minecraft": ">=1.21.11 <26.1"}, "mixins":["test.mixins.json"]
            })).unwrap();
            zip.start_file("test.mixins.json", opts).unwrap();
            zip.write_all(br#"{"required":true,"package":"org.test","client":["Client"],"server":["Unused"]}"#).unwrap();
            if complete { zip.start_file("org/test/Client.class", opts).unwrap(); }
            zip.finish().unwrap();
        }
    }
    impl Drop for Build {
        fn drop(&mut self) { let _ = fs::remove_dir_all(&self.0); }
    }
    #[test]
    fn catches_duplicate_even_when_old_copy_is_named_differently() {
        let b = Build::new();
        b.jar("1.jar", "Purrlix Launcher", true);
        b.jar("Old copy.jar", "Millida", true);
        let err = check(&b.0, "fabric", "1.21.11").unwrap_err();
        assert!(err.contains("Multiple copies") && err.contains("Old copy.jar"));
        assert_eq!(fs::read_dir(b.0.join("mods")).unwrap().count(), 2);
    }
    #[test]
    fn reports_broken_jar_and_incompatible_profile() {
        let b = Build::new();
        b.jar("broken.jar", "Purrlix Launcher", false);
        assert!(check(&b.0, "fabric", "1.21.11").unwrap_err().contains("1 declared client classes"));
        assert!(check(&b.0, "fabric", "1.21.4").unwrap_err().contains("this build uses 1.21.4"));
        assert!(check(&b.0, "forge", "1.21.11").unwrap_err().contains("Pick a Fabric build"));
    }
    #[test]
    fn allows_complete_client_and_does_not_touch_unrelated_or_disabled_jars() {
        let b = Build::new();
        b.jar("good.JAR", "Purrlix Launcher", true);
        b.jar("disabled.jar.disabled", "Purrlix Launcher", false);
        assert!(check(&b.0, "fabric", "1.21.11").is_ok());
        let other = Build::new();
        other.jar("anything.jar", "Unrelated", false);
        assert!(check(&other.0, "forge", "1.21.4").is_ok());
    }
}
