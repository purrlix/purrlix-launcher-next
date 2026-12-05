// The local HUD is shipped inside the launcher. Play copies it only to a compatible,
// mutable Fabric profile; it never downloads a mod or overwrites somebody else's JAR.
use sha2::{Digest, Sha256};
use std::fs::{self, File, OpenOptions};
use std::io::{self, Cursor, Read, Seek, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use zip::{result::ZipError, ZipArchive};

// UI metadata is in src/lib/purrlixFabricBundles.json. The test below
// requires one explicit, exact manifest entry per embedded and verified JAR.
pub(super) struct Bundle {
    minecraft: &'static str,
    fabric_loader: &'static str,
    java: u32,
    filename: &'static str,
    bytes: &'static [u8],
}

macro_rules! bundle {
    ($minecraft:literal, $loader:literal, $java:literal) => {
        Bundle {
            minecraft: $minecraft,
            fabric_loader: $loader,
            java: $java,
            filename: concat!("Purrlix-Client-Fabric-", $minecraft, ".jar"),
            bytes: include_bytes!(concat!("../../../resources/Purrlix-Client-Fabric-", $minecraft, ".jar")),
        }
    };
}

const BUNDLES: &[Bundle] = &[
    bundle!("1.21.11", "0.18.4", 21),
    bundle!("1.21.10", "0.18.4", 21),
    bundle!("1.21.9", "0.18.4", 21),
    bundle!("1.21.8", "0.18.4", 21),
    bundle!("1.21.7", "0.18.4", 21),
    bundle!("1.21.6", "0.18.4", 21),
    bundle!("1.21.5", "0.18.4", 21),
    bundle!("1.21.4", "0.18.4", 21),
    bundle!("1.21.3", "0.18.4", 21),
    bundle!("1.21.2", "0.18.4", 21),
    bundle!("1.21.1", "0.18.4", 21),
    bundle!("1.21", "0.18.4", 21),
];

fn bundle_for(minecraft: &str) -> Option<&'static Bundle> {
    BUNDLES.iter().find(|bundle| bundle.minecraft == minecraft)
}

pub(super) fn has_bundle(minecraft: &str) -> bool {
    bundle_for(minecraft).is_some()
}

const OLD_NAME: &str = "Purrlix-Splash-Fabric-1.21.11.jar";
const ID: &str = "purrlix_splash";
const OLD_LEN: u64 = 316080;
const OLD_HASH: &str = "080b48bf7d5d863078e30930f9a389b640ae19377002fd051d455fb54a386a6f";
// Known previous Windows bundles, including the separately shared logo update.
const PREVIOUS_CLIENTS: [(u64, &str); 3] = [
    (328381, "3c9b2849b0e46a429aeadecb432bb29c33fb25ca095534ccb58658a465ecad37"),
    (331595, "0920a831660e5dbd657fa295e845e09b20bf98b147773745a8b4637ad0be095c"),
    (361117, "e416af77f146b15e51e743db002282161c46b35c95393ba2759825cce0234191"), // Dashboard v1.3.0

];
pub(super) fn wardrobe_cape_arg(cape: Option<&str>) -> Option<&'static str> {
    match cape {
        Some("PURRLIX_PINK") => Some("-Dpurrlix.wardrobe.cape=PURRLIX_PINK"),
        Some("OFF") => Some("-Dpurrlix.wardrobe.cape=OFF"),
        _ => None,
    }
}
const METADATA_LIMIT: u64 = 1024 * 1024;
const NESTED_LIMIT: u64 = 32 * 1024 * 1024;
const MAX_NESTED_DEPTH: u8 = 6;

#[derive(Debug, PartialEq, Eq)]
pub(super) enum Setup {
    Installed,
    Upgraded,
    AlreadyPresent,
    Disabled,
    Conflict { reason: &'static str, file: String },
}

pub(super) fn compatible_bundle(
    game_version: &str,
    loader: &str,
    main_class: &str,
    classpath: &[PathBuf],
    java: Option<u32>,
) -> Option<&'static Bundle> {
    let bundle = bundle_for(game_version)?;
    if loader != "fabric"
        || java.is_none_or(|v| v < bundle.java)
        || main_class != "net.fabricmc.loader.impl.launch.knot.KnotClient"
    {
        return None;
    }
    let minimum = semver::Version::parse(bundle.fabric_loader).ok()?;
    let mut actual = classpath.iter().filter_map(|p| {
        let version = p.parent()?.file_name()?.to_str()?;
        (p.file_name().and_then(|f| f.to_str())
            == Some(format!("fabric-loader-{version}.jar").as_str())
            && p.parent().is_some_and(|q| {
                q.ends_with(Path::new("net/fabricmc/fabric-loader").join(version))
            }))
        .then_some(version)
    });
    let actual_version = semver::Version::parse(actual.next()?).ok()?;
    // The JVM uses the first matching classpath entry. Do not guess which
    // loader is active when a profile unexpectedly supplied more than one.
    (actual.next().is_none() && actual_version >= minimum && actual_version.pre.is_empty())
        .then_some(bundle)
}

#[derive(Default)]
struct Identity {
    purrlix: bool,
    millida: bool,
    blocks_purrlix: bool,
}

impl Identity {
    fn add(&mut self, id: &str) {
        self.purrlix |= id.eq_ignore_ascii_case(ID);
        self.millida |= id.eq_ignore_ascii_case("millida");
    }
}

fn identity_of(path: &Path) -> Result<Identity, String> {
    let mut identity = Identity::default();
    let file = File::open(path).map_err(|e| e.to_string())?;
    let mut budget = NESTED_LIMIT;
    inspect(file, &mut identity, &mut budget, MAX_NESTED_DEPTH)?;
    Ok(identity)
}

fn inspect<R: Read + Seek>(
    source: R,
    out: &mut Identity,
    nested_budget: &mut u64,
    depth: u8,
) -> Result<(), String> {
    let mut archive = ZipArchive::new(source).map_err(|e| e.to_string())?;
    let mut manifest = Vec::new();
    match archive.by_name("fabric.mod.json") {
        Ok(mut file) => {
            (&mut file)
                .take(METADATA_LIMIT + 1)
                .read_to_end(&mut manifest)
                .map_err(|e| e.to_string())?;
        }
        Err(ZipError::FileNotFound) => return Ok(()),
        Err(e) => return Err(e.to_string()),
    }
    if manifest.len() as u64 > METADATA_LIMIT {
        return Err("Fabric manifest is too large".into());
    }
    // Accept a UTF-8 BOM just as Java's readers do.
    let bytes = manifest
        .strip_prefix(&[0xef, 0xbb, 0xbf])
        .unwrap_or(&manifest);
    let meta: serde_json::Value = serde_json::from_slice(bytes).map_err(|e| e.to_string())?;
    out.add(meta["id"].as_str().unwrap_or_default());
    if let Some(provides) = meta["provides"].as_array() {
        for id in provides.iter().filter_map(serde_json::Value::as_str) {
            out.add(id);
        }
    }
    out.blocks_purrlix |= meta["breaks"]
        .as_object()
        .is_some_and(|o| o.contains_key(ID));
    if let Some(jars) = meta["jars"].as_array() {
        for file in jars.iter().filter_map(|j| j["file"].as_str()) {
            if depth == 0 || *nested_budget == 0 {
                return Err("nested Fabric JAR inspection limit reached".into());
            }
            let mut member = archive.by_name(file).map_err(|e| e.to_string())?;
            if member.size() > *nested_budget {
                return Err("nested Fabric JAR inspection limit reached".into());
            }
            let mut bytes = Vec::new();
            (&mut member)
                .take(*nested_budget + 1)
                .read_to_end(&mut bytes)
                .map_err(|e| e.to_string())?;
            let len = bytes.len() as u64;
            if len > *nested_budget {
                return Err("nested Fabric JAR inspection limit reached".into());
            }
            *nested_budget -= len;
            inspect(Cursor::new(bytes), out, nested_budget, depth - 1)?;
        }
    }
    Ok(())
}

fn matches_bytes(path: &Path, len: u64, hash: &str) -> io::Result<bool> {
    let info = fs::symlink_metadata(path)?;
    if !info.file_type().is_file() || info.len() != len {
        return Ok(false);
    }
    let mut data = Vec::new();
    File::open(path)?.take(len + 1).read_to_end(&mut data)?;
    Ok(data.len() as u64 == len && format!("{:x}", Sha256::digest(data)) == hash)
}

// Creates a complete JAR under an ignored name, then link-publishes it with
// no overwrite even if something moved into the final path during preparation.
struct Staged(PathBuf);
impl Staged {
    fn new(dir: &Path) -> io::Result<(Self, File)> {
        static SERIAL: AtomicU64 = AtomicU64::new(0);
        for _ in 0..32 {
            let seq = SERIAL.fetch_add(1, Ordering::Relaxed);
            let path = dir.join(format!(".purrlix-client-{}-{seq}.part", std::process::id()));
            match OpenOptions::new().write(true).create_new(true).open(&path) {
                Ok(file) => return Ok((Self(path), file)),
                Err(e) if e.kind() == io::ErrorKind::AlreadyExists => continue,
                Err(e) => return Err(e),
            }
        }
        Err(io::Error::new(
            io::ErrorKind::AlreadyExists,
            "temporary mod path is occupied",
        ))
    }
}
impl Drop for Staged {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.0);
    }
}

fn owned_clients() -> impl Iterator<Item = (u64, &'static str)> {
    static EMBEDDED: std::sync::OnceLock<Vec<(u64, String)>> = std::sync::OnceLock::new();
    let hashes = EMBEDDED.get_or_init(|| BUNDLES.iter().map(|bundle| {
        (bundle.bytes.len() as u64, format!("{:x}", Sha256::digest(bundle.bytes)))
    }).collect());
    PREVIOUS_CLIENTS.into_iter().chain(hashes.iter().map(|(len, hash)| (*len, hash.as_str())))
}

fn reserved_filename(name: &str) -> bool {
    BUNDLES.iter().any(|known| name.eq_ignore_ascii_case(known.filename))
        || name.eq_ignore_ascii_case(OLD_NAME)
}

/// No user-selected JAR or symlink can be removed by a best-effort migration:
/// the exact owned bytes must still match both the source and its hard-link
/// backup immediately before removal. The existing backup must agree too.
fn backup_known(path: &Path, len: u64, hash: &str, versioned: bool) -> Result<PathBuf, String> {
    let fs_error = |e: io::Error| e.to_string();
    if !matches_bytes(path, len, hash).map_err(fs_error)? {
        return Err("the old Purrlix JAR changed during setup; it was left where it was".into());
    }
    let name = path.file_name().ok_or("Purrlix JAR has no filename")?.to_string_lossy();
    let backup = if versioned {
        path.with_file_name(format!("{name}.{}.purrlix-backup", &hash[..12]))
    } else {
        path.with_file_name(format!("{name}.purrlix-backup"))
    };
    match fs::hard_link(path, &backup) {
        Ok(()) => {}
        Err(e) if e.kind() == io::ErrorKind::AlreadyExists
            && matches_bytes(&backup, len, hash).map_err(fs_error)? => {}
        Err(e) => return Err(fs_error(e)),
    }
    if !matches_bytes(&backup, len, hash).map_err(fs_error)?
        || !matches_bytes(path, len, hash).map_err(fs_error)?
    {
        return Err("the old Purrlix JAR changed during setup; it was not removed".into());
    }
    fs::remove_file(path).map_err(fs_error)?;
    Ok(backup)
}

#[derive(Default)]
pub(super) struct Quarantine {
    pub(super) removed: usize,
    pub(super) retained: usize,
}

/// The instance moved to a game version/loader with no eligible bundle.
/// Prevent a known stale launcher JAR from crashing Fabric on startup. Never
/// create a mods directory here, follow symlinks, or touch disabled/custom JARs.
pub(super) fn quarantine_incompatible(game_dir: &Path) -> Result<Quarantine, String> {
    let mods = game_dir.join("mods");
    let fs_error = |e: io::Error| e.to_string();
    let mut report = Quarantine::default();
    for dir in [game_dir, &mods] {
        match fs::symlink_metadata(dir) {
            Ok(m) if m.file_type().is_dir() => {}
            Ok(_) => return Err("profile or mods folder is not a regular directory".into()),
            Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(report),
            Err(e) => return Err(fs_error(e)),
        }
    }
    let signatures: Vec<_> = std::iter::once((OLD_LEN, OLD_HASH, false))
        .chain(owned_clients().map(|(len, hash)| (len, hash, true)))
        .collect();
    for entry in fs::read_dir(&mods).map_err(fs_error)? {
        let entry = entry.map_err(fs_error)?;
        let name = entry.file_name().to_string_lossy().into_owned();
        let normalized = name.to_ascii_lowercase();
        if normalized.starts_with('.') || !normalized.ends_with(".jar") {
            continue;
        }
        let path = entry.path();
        let size = match fs::symlink_metadata(&path) {
            Ok(meta) if meta.file_type().is_file() => meta.len(),
            _ => {
                report.retained += usize::from(reserved_filename(&name));
                continue;
            }
        };
        let mut known = None;
        let mut uncertain = reserved_filename(&name);
        for &(len, hash, versioned) in &signatures {
            if len != size {
                continue;
            }
            match matches_bytes(&path, len, hash) {
                Ok(true) => {
                    known = Some((len, hash, versioned));
                    break;
                }
                Ok(false) => {}
                Err(_) => uncertain = true,
            }
        }
        if let Some((len, hash, versioned)) = known {
            if backup_known(&path, len, hash, versioned).is_ok() {
                report.removed += 1;
            } else {
                report.retained += 1;
            }
        } else {
            report.retained += usize::from(uncertain);
        }
    }
    Ok(report)
}

pub(super) fn ensure(game_dir: &Path, bundle: &'static Bundle) -> Result<Setup, String> {
    ensure_with(game_dir, bundle, OLD_LEN, OLD_HASH)
}

fn ensure_with(game_dir: &Path, bundle: &Bundle, old_len: u64, old_hash: &str) -> Result<Setup, String> {
    let jar = bundle.bytes;
    let mods = game_dir.join("mods");
    let fs_error = |e: io::Error| e.to_string();
    for dir in [game_dir, &mods] {
        match fs::symlink_metadata(dir) {
            Ok(m) if m.file_type().is_dir() => {}
            Ok(_) => return Err("profile or mods folder is not a regular directory".into()),
            Err(e) if e.kind() == io::ErrorKind::NotFound => {
                fs::create_dir_all(dir).map_err(fs_error)?
            }
            Err(e) => return Err(fs_error(e)),
        }
    }

    let jar_hash = format!("{:x}", Sha256::digest(jar));
    let mut current = 0;
    let mut disabled = false;
    let mut old: Option<(PathBuf, u64, &str, bool)> = None;
    for entry in fs::read_dir(&mods).map_err(fs_error)? {
        let entry = entry.map_err(fs_error)?;
        let name = entry.file_name().to_string_lossy().into_owned();
        let normalized = name.to_ascii_lowercase();
        if normalized.starts_with('.') {
            continue;
        }
        let is_disabled = normalized.ends_with(".jar.disabled");
        if !is_disabled && !normalized.ends_with(".jar") {
            continue;
        }
        let bare = normalized.strip_suffix(".disabled").unwrap_or(&normalized);
        let reserved = reserved_filename(bare);
        let conflict = |reason| Setup::Conflict {
            reason,
            file: name.clone(),
        };
        let path = entry.path();
        // Disabled, unrelated archives cannot conflict. Scan regular ones only
        // to recognize a manually renamed but explicitly disabled Purrlix mod.
        if !entry.file_type().map_err(fs_error)?.is_file() {
            if is_disabled && !reserved {
                continue;
            }
            if is_disabled {
                disabled = true;
                continue;
            }
            return Ok(conflict("a mod is a link or is not a regular file"));
        }
        let ids = match identity_of(&path) {
            Ok(ids) => ids,
            Err(_) if is_disabled && !reserved => continue,
            Err(_) if is_disabled => {
                disabled = true;
                continue;
            }
            Err(_) => return Ok(conflict("a mod could not be checked for compatibility")),
        };
        if is_disabled {
            disabled |= reserved || ids.purrlix;
            continue;
        }
        if ids.millida {
            return Ok(conflict(
                "Millida is installed and cannot run with the Purrlix HUD",
            ));
        }
        if ids.blocks_purrlix {
            return Ok(conflict("a mod declares a conflict with the Purrlix HUD"));
        }
        if ids.purrlix && matches_bytes(&path, jar.len() as u64, &jar_hash).map_err(fs_error)? {
            current += 1;
            if current > 1 {
                return Ok(conflict("multiple copies of Purrlix Client are installed"));
            }
        } else if reserved || ids.purrlix {
            let mut previous = None;
            if ids.purrlix {
                if matches_bytes(&path, old_len, old_hash).map_err(fs_error)? {
                    previous = Some((old_len, old_hash, false));
                } else {
                    for (len, hash) in owned_clients() {
                        if matches_bytes(&path, len, hash).map_err(fs_error)? {
                            previous = Some((len, hash, true));
                            break;
                        }
                    }
                }
            }
            let Some((len, hash, versioned)) = previous else {
                return Ok(conflict(
                    "a custom Purrlix mod or a reserved filename is already present",
                ));
            };
            if old.replace((path, len, hash, versioned)).is_some() {
                return Ok(conflict("multiple previous Purrlix mods are installed"));
            }
        }
    }

    if disabled {
        return Ok(Setup::Disabled);
    }
    if current == 1 && old.is_none() {
        return Ok(Setup::AlreadyPresent);
    }
    let target = mods.join(bundle.filename);
    let staged = if current == 0 {
        let (staged, mut file) = Staged::new(&mods).map_err(fs_error)?;
        file.write_all(jar)
            .and_then(|_| file.sync_all())
            .map_err(fs_error)?;
        Some(staged)
    } else {
        None
    };
    // Keep the old bits in a non-loadable backup. If a prior attempt already
    // wrote one, its full hash must match before it can be reused.
    let old_backup = if let Some((old, len, hash, versioned)) = &old {
        Some(backup_known(old, *len, hash, *versioned)?)
    } else {
        None
    };
    if let Some(staged) = staged {
        if let Err(e) = fs::hard_link(&staged.0, &target) {
            // The known splash is backed up even if a second process put another
            // file at the original name and a no-overwrite rollback is refused.
            if let (Some((old, _, _, _)), Some(backup)) = (&old, &old_backup) {
                let _ = fs::hard_link(backup, old);
            }
            return Err(fs_error(e));
        }
    }
    Ok(if old_backup.is_some() {
        Setup::Upgraded
    } else {
        Setup::Installed
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use zip::write::SimpleFileOptions;

    const DEFAULT: &Bundle = &BUNDLES[0];
    const NAME: &str = DEFAULT.filename;
    const JAR: &[u8] = DEFAULT.bytes;

    fn compatible(game: &str, loader: &str, main: &str, classpath: &[PathBuf], java: Option<u32>) -> bool {
        compatible_bundle(game, loader, main, classpath, java).is_some()
    }

    struct Instance(PathBuf);
    impl Instance {
        fn new() -> Self {
            static SEQ: AtomicU64 = AtomicU64::new(0);
            let p = std::env::temp_dir().join(format!(
                "purrlix-hud-test-{}-{}",
                std::process::id(),
                SEQ.fetch_add(1, Ordering::Relaxed),
            ));
            fs::create_dir(&p).unwrap();
            fs::create_dir(p.join("mods")).unwrap();
            Self(p)
        }
        fn file(&self, name: &str) -> PathBuf {
            self.0.join("mods").join(name)
        }
        fn write(&self, name: &str, bytes: &[u8]) {
            fs::write(self.file(name), bytes).unwrap();
        }
        fn read(&self, name: &str) -> Vec<u8> {
            fs::read(self.file(name)).unwrap()
        }
    }
    impl Drop for Instance {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    fn fixture(manifest: &[u8], nested: Option<&[u8]>) -> Vec<u8> {
        let mut zip = zip::ZipWriter::new(Cursor::new(Vec::new()));
        zip.start_file("fabric.mod.json", SimpleFileOptions::default())
            .unwrap();
        zip.write_all(manifest).unwrap();
        if let Some(nested) = nested {
            zip.start_file("META-INF/jars/test.jar", SimpleFileOptions::default())
                .unwrap();
            zip.write_all(nested).unwrap();
        }
        zip.finish().unwrap().into_inner()
    }

    #[test]
    fn previous_dashboard_is_still_recognized_as_a_managed_jar() {
        assert!(owned_clients().any(|known| known == (
            361117, "e416af77f146b15e51e743db002282161c46b35c95393ba2759825cce0234191"
        )));
    }

    #[test]
    fn supports_only_correct_game_runtime_and_resolved_loader() {
        let main = "net.fabricmc.loader.impl.launch.knot.KnotClient";
        let loader = |v: &str| {
            vec![PathBuf::from(format!(
                "game/libraries/net/fabricmc/fabric-loader/{v}/fabric-loader-{v}.jar"
            ))]
        };
        assert!(compatible(
            "1.21.11",
            "fabric",
            main,
            &loader("0.18.4"),
            Some(21)
        ));
        assert!(compatible(
            "1.21.11",
            "fabric",
            main,
            &loader("0.19.0"),
            Some(25)
        ));
        assert!(!compatible(
            "1.21.11",
            "fabric",
            main,
            &loader("0.18.3"),
            Some(21)
        ));
        assert!(!compatible(
            "1.21.11",
            "fabric",
            main,
            &loader("0.18.4-beta"),
            Some(21)
        ));
        assert!(!compatible(
            "1.21.11",
            "fabric",
            main,
            &loader("0.18.4"),
            Some(17)
        ));
        assert!(!compatible(
            "1.21.11",
            "fabric",
            main,
            &loader("0.18.4"),
            None
        ));
        assert!(!compatible(
            "1.21.11-not-verified",
            "fabric",
            main,
            &loader("0.18.4"),
            Some(21)
        ));
        assert!(!compatible(
            "1.21.11",
            "quilt",
            main,
            &loader("0.18.4"),
            Some(21)
        ));
        assert!(!compatible(
            "1.21.11",
            "vanilla",
            main,
            &loader("0.18.4"),
            Some(21)
        ));
        assert!(!compatible(
            "1.21.11",
            "fabric",
            "net.minecraft.client.main.Main",
            &loader("0.18.4"),
            Some(21)
        ));
        assert!(!compatible(
            "1.21.11",
            "fabric",
            main,
            &[PathBuf::from("imposter/0.18.4/fabric-loader-0.18.4.jar")],
            Some(21)
        ));
        let ambiguous = [loader("0.18.3"), loader("0.18.4")].concat();
        assert!(!compatible("1.21.11", "fabric", main, &ambiguous, Some(21)));
    }

    #[test]
    fn every_visible_row_matches_an_exact_embedded_jar_and_runtime() {
        let ui: serde_json::Value = serde_json::from_str(include_str!(
            "../../../../src/lib/purrlixFabricBundles.json"
        )).unwrap();
        let rows = ui.as_array().unwrap();
        assert_eq!(rows.len(), BUNDLES.len());
        assert!(!rows.is_empty());
        let mut seen = std::collections::HashSet::new();
        for (row, bundle) in rows.iter().zip(BUNDLES) {
            assert_eq!(row["minecraft"].as_str(), Some(bundle.minecraft));
            assert_eq!(row["fabricLoader"].as_str(), Some(bundle.fabric_loader));
            assert_eq!(row["java"].as_u64(), Some(u64::from(bundle.java)));
            assert!(seen.insert(bundle.minecraft));
            let mut zip = ZipArchive::new(Cursor::new(bundle.bytes)).unwrap();
            let mut metadata = String::new();
            zip.by_name("fabric.mod.json").unwrap().read_to_string(&mut metadata).unwrap();
            let meta: serde_json::Value = serde_json::from_str(&metadata).unwrap();
            assert_eq!(meta["id"].as_str(), Some(ID));
            assert_eq!(meta["environment"].as_str(), Some("client"));
            assert_eq!(meta["depends"]["minecraft"].as_str(), Some(bundle.minecraft));
            assert_eq!(meta["depends"]["fabricloader"], format!(">={}", bundle.fabric_loader));
            assert_eq!(meta["depends"]["java"], format!(">={}", bundle.java));
        }
        for invalid in ["0.0.0", "", "1.21.11-pre1", "1.21.11+not-this-build"] {
            assert!(!has_bundle(invalid));
        }
    }

    #[test]
    fn every_real_variant_attaches_only_to_its_target_and_can_switch_versions() {
        let main = "net.fabricmc.loader.impl.launch.knot.KnotClient";
        for target in BUNDLES {
            let version = target.fabric_loader;
            let libraries = [PathBuf::from(format!(
                "game/libraries/net/fabricmc/fabric-loader/{version}/fabric-loader-{version}.jar"
            ))];
            let bundle = compatible_bundle(target.minecraft, "fabric", main, &libraries, Some(target.java)).unwrap();
            assert_eq!(bundle.filename, target.filename);
            assert!(compatible_bundle(target.minecraft, "fabric", main, &libraries, Some(target.java - 1)).is_none());
            assert!(compatible_bundle(target.minecraft, "forge", main, &libraries, Some(target.java)).is_none());
            let fresh = Instance::new();
            assert_eq!(ensure(&fresh.0, bundle).unwrap(), Setup::Installed);
            assert_eq!(fresh.read(bundle.filename), bundle.bytes);
            for previous in BUNDLES.iter().filter(|p| p.minecraft != target.minecraft) {
                let instance = Instance::new();
                instance.write(previous.filename, previous.bytes);
                assert_eq!(ensure(&instance.0, bundle).unwrap(), Setup::Upgraded);
                let hash = format!("{:x}", Sha256::digest(previous.bytes));
                assert!(!instance.file(previous.filename).exists());
                assert_eq!(instance.read(bundle.filename), bundle.bytes);
                assert_eq!(instance.read(&format!("{}.{}.purrlix-backup", previous.filename, &hash[..12])), previous.bytes);
            }
        }
    }

    #[test]
    fn unsupported_version_backs_up_only_known_enabled_bytes_and_never_injects() {
        let instance = Instance::new();
        let custom = fixture(br#"{"id":"purrlix_splash","version":"custom"}"#, None);
        instance.write("renamed-release.jar", JAR);
        instance.write("leave-this.jar.disabled", JAR);
        instance.write("my-custom.jar", &custom);
        let unknown = Instance::new();
        unknown.write(NAME, &custom);
        assert!(!has_bundle("1.21.11-not-verified"));
        let report = quarantine_incompatible(&instance.0).unwrap();
        assert_eq!((report.removed, report.retained), (1, 0));
        let hash = format!("{:x}", Sha256::digest(JAR));
        assert_eq!(instance.read(&format!("renamed-release.jar.{}.purrlix-backup", &hash[..12])), JAR);
        assert_eq!(instance.read("leave-this.jar.disabled"), JAR);
        assert_eq!(instance.read("my-custom.jar"), custom);
        assert!(!instance.file(NAME).exists());
        assert!(!instance.file("renamed-release.jar").exists());
        let unsafe_name = quarantine_incompatible(&unknown.0).unwrap();
        assert_eq!((unsafe_name.removed, unsafe_name.retained), (0, 1));
        assert_eq!(unknown.read(NAME), custom);
    }

    #[test]
    fn quarantine_collision_keeps_both_the_original_and_existing_backup() {
        let instance = Instance::new();
        instance.write(NAME, JAR);
        let hash = format!("{:x}", Sha256::digest(JAR));
        let backup = format!("{NAME}.{}.purrlix-backup", &hash[..12]);
        instance.write(&backup, b"user file");
        let report = quarantine_incompatible(&instance.0).unwrap();
        assert_eq!((report.removed, report.retained), (0, 1));
        assert_eq!(instance.read(NAME), JAR);
        assert_eq!(instance.read(&backup), b"user file");
    }

    #[test]
    fn real_bundled_jar_installs_once_without_touching_other_mods() {
        let instance = Instance::new();
        let sodium = fixture(br#"{"id":"sodium"}"#, None);
        instance.write("sodium.jar", &sodium);
        assert_eq!(ensure(&instance.0, DEFAULT).unwrap(), Setup::Installed);
        let actual = instance.read(NAME);
        assert_eq!(actual, JAR);
        assert_eq!(instance.read("sodium.jar"), sodium);
        let ids = identity_of(&instance.file(NAME)).unwrap();
        assert!(ids.purrlix && !ids.millida);
        assert_eq!(ensure(&instance.0, DEFAULT).unwrap(), Setup::AlreadyPresent);
        assert_eq!(fs::read_dir(instance.0.join("mods")).unwrap().count(), 2);
    }

    #[test]
    fn accepts_only_known_wardrobe_cape_values() {
        assert_eq!(wardrobe_cape_arg(Some("PURRLIX_PINK")), Some("-Dpurrlix.wardrobe.cape=PURRLIX_PINK"));
        assert_eq!(wardrobe_cape_arg(Some("OFF")), Some("-Dpurrlix.wardrobe.cape=OFF"));
        assert_eq!(wardrobe_cape_arg(Some("OFF -Xmx8G")), None);
        assert_eq!(wardrobe_cape_arg(None), None);
    }

    #[test]
    fn disabled_purrlix_is_respected_even_if_renamed() {
        let instance = Instance::new();
        let renamed = "my-hud.jar.disabled";
        instance.write(renamed, JAR);
        assert_eq!(ensure(&instance.0, DEFAULT).unwrap(), Setup::Disabled);
        assert_eq!(instance.read(renamed), JAR);
        assert!(!instance.file(NAME).exists());
    }

    #[test]
    fn exact_old_splash_is_backed_up_then_replaced_without_data_loss() {
        let instance = Instance::new();
        let old = fixture(br#"{"id":"purrlix_splash","version":"old"}"#, None);
        let hash = format!("{:x}", Sha256::digest(&old));
        instance.write(OLD_NAME, &old);
        assert_eq!(
            ensure_with(&instance.0, DEFAULT, old.len() as u64, &hash).unwrap(),
            Setup::Upgraded
        );
        assert!(!instance.file(OLD_NAME).exists());
        assert_eq!(instance.read(&format!("{OLD_NAME}.purrlix-backup")), old);
        assert_eq!(instance.read(NAME), JAR);
        assert_eq!(
            ensure_with(&instance.0, DEFAULT, old.len() as u64, &hash).unwrap(),
            Setup::AlreadyPresent
        );
    }

    #[test]
    fn backup_collision_keeps_unknown_file_and_old_splash() {
        let instance = Instance::new();
        let old = fixture(br#"{"id":"purrlix_splash","version":"old"}"#, None);
        let hash = format!("{:x}", Sha256::digest(&old));
        let backup = format!("{OLD_NAME}.purrlix-backup");
        instance.write(OLD_NAME, &old);
        instance.write(&backup, b"not ours");
        assert!(ensure_with(&instance.0, DEFAULT, old.len() as u64, &hash).is_err());
        assert_eq!(instance.read(OLD_NAME), old);
        assert_eq!(instance.read(&backup), b"not ours");
        assert!(!instance.file(NAME).exists());
        assert_eq!(fs::read_dir(instance.0.join("mods")).unwrap().count(), 2);
    }

    #[test]
    fn custom_same_id_and_occupied_filename_are_left_untouched() {
        let foreign = fixture(br#"{"id":"purrlix_splash","version":"1.0.0"}"#, None);
        let other = fixture(br#"{"id":"not-purrlix"}"#, None);
        let bad = b"not a jar";
        for (name, content) in [
            (OLD_NAME, foreign.as_slice()),
            ("renamed.jar", foreign.as_slice()),
            (NAME, other.as_slice()),
            (NAME, bad.as_slice()),
        ] {
            let instance = Instance::new();
            instance.write(name, content);
            assert!(matches!(
                ensure(&instance.0, DEFAULT).unwrap(),
                Setup::Conflict { .. }
            ));
            assert_eq!(instance.read(name), content);
            assert_eq!(fs::read_dir(instance.0.join("mods")).unwrap().count(), 1);
        }
    }

    #[test]
    fn direct_or_bundled_millida_blocks_setup() {
        let millida = fixture(br#"{"id":"millida"}"#, None);
        let wrapped = fixture(
            br#"{"id":"another","jars":[{"file":"META-INF/jars/test.jar"}]}"#,
            Some(&millida),
        );
        for bytes in [&millida, &wrapped] {
            let instance = Instance::new();
            instance.write("different-name.jar", bytes);
            assert!(
                matches!(ensure(&instance.0, DEFAULT).unwrap(), Setup::Conflict { reason, .. } if reason.starts_with("Millida"))
            );
            assert_eq!(instance.read("different-name.jar"), *bytes);
            assert!(!instance.file(NAME).exists());
        }
    }

    #[test]
    fn opted_out_of_a_known_splash_is_not_migrated_or_enabled() {
        let instance = Instance::new();
        let old = fixture(br#"{"id":"purrlix_splash","version":"old"}"#, None);
        let hash = format!("{:x}", Sha256::digest(&old));
        let disabled = format!("{OLD_NAME}.disabled");
        instance.write(&disabled, &old);
        assert_eq!(
            ensure_with(&instance.0, DEFAULT, old.len() as u64, &hash).unwrap(),
            Setup::Disabled
        );
        assert_eq!(instance.read(&disabled), old);
        assert!(!instance.file(NAME).exists());
    }

    #[cfg(unix)]
    #[test]
    fn no_following_symlinked_mod_or_mod_directory() {
        let instance = Instance::new();
        let other = Instance::new();
        other.write(NAME, JAR);
        std::os::unix::fs::symlink(other.file(NAME), instance.file("linked.jar")).unwrap();
        assert!(matches!(
            ensure(&instance.0, DEFAULT).unwrap(),
            Setup::Conflict { .. }
        ));
        assert_eq!(other.read(NAME), JAR);
        assert_eq!(quarantine_incompatible(&instance.0).unwrap().removed, 0);
        assert!(fs::symlink_metadata(instance.file("linked.jar")).unwrap().file_type().is_symlink());
        fs::remove_file(instance.file("linked.jar")).unwrap();
        fs::remove_dir(instance.0.join("mods")).unwrap();
        std::os::unix::fs::symlink(other.0.join("mods"), instance.0.join("mods")).unwrap();
        assert!(ensure(&instance.0, DEFAULT).is_err());
        assert!(quarantine_incompatible(&instance.0).is_err());
        assert_eq!(other.read(NAME), JAR);
    }
}
