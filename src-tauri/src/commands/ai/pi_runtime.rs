use super::types::AiNativeChatError;
use serde::Deserialize;
use sha2::{Digest, Sha256};
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::OnceLock;
use std::time::Duration;
use tauri::Manager;
use tokio::io::AsyncReadExt;
use tokio::process::Command;

static RESOURCE_DIRECTORY: OnceLock<PathBuf> = OnceLock::new();
pub(super) const SDK_VERSION: &str = "1.5.2";
pub(super) const OPERATION_PROTOCOL_VERSION: u8 = 7;

fn bundled_target() -> Option<(&'static str, &'static str)> {
    if cfg!(all(target_os = "macos", target_arch = "aarch64")) {
        Some(("aarch64-apple-darwin", "zpet-node"))
    } else if cfg!(all(target_os = "windows", target_arch = "x86_64")) {
        Some(("x86_64-pc-windows-msvc", "zpet-node.exe"))
    } else {
        None
    }
}

pub(crate) fn supported_platform() -> bool {
    bundled_target().is_some()
}

fn installed_resource_directory(executable: &Path) -> Option<PathBuf> {
    let parent = executable.parent()?;
    if cfg!(target_os = "windows") {
        Some(parent.to_owned())
    } else if parent.file_name().is_some_and(|name| name == "MacOS") {
        Some(parent.parent()?.join("Resources"))
    } else {
        None
    }
}

fn checkout_executable(executable: &Path) -> bool {
    // OUT_DIR also follows a custom CARGO_TARGET_DIR. Installed debug builds must
    // never borrow resources or executables from the original developer checkout.
    cfg!(debug_assertions)
        && Path::new(env!("OUT_DIR"))
            .ancestors()
            .nth(3)
            .is_some_and(|profile| executable.starts_with(profile))
}

// ZP-2026-0129 default switch: Pi is the only AI execution layer, so the
// backend rollback switch and its `ZPET_AI_BACKEND` env var are gone. The
// local config keeps the explicit node override only; a legacy `backend`
// field from the migration window is ignored, not rejected.
#[derive(Default, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Config {
    node_path: Option<PathBuf>,
}

pub(crate) fn initialize(app: &tauri::App) {
    if let Ok(path) = app.path().resource_dir() {
        let _ = RESOURCE_DIRECTORY.set(path);
    }
}

/// Read-only access to the registered resource directory. Sibling components
/// (managed Python) resolve through this instead of a second registration.
pub(crate) fn resource_directory() -> Option<PathBuf> {
    RESOURCE_DIRECTORY.get().cloned()
}

pub(crate) fn check_installed_runtime() -> bool {
    let result = if supported_platform() {
        if let Ok(executable) = std::env::current_exe() {
            if let Some(directory) = installed_resource_directory(&executable) {
                let _ = RESOURCE_DIRECTORY.set(directory);
            }
        }
        tauri::async_runtime::block_on(super::pi_transport::verify_runtime())
    } else {
        Err(error("unsupported-capability"))
    };
    let ok = result.is_ok();
    println!(
        "{}",
        serde_json::json!({
            "ok": ok, "backend": "pi", "sdkVersion": SDK_VERSION,
            "errorKind": result.err().map(|error| error.kind),
        })
    );
    ok
}

fn error(kind: &str) -> AiNativeChatError {
    AiNativeChatError::with_stage(kind, "request-build")
}

fn read_config() -> Result<Config, AiNativeChatError> {
    let home = if cfg!(target_os = "windows") {
        std::env::var_os("USERPROFILE").or_else(|| std::env::var_os("HOME"))
    } else {
        std::env::var_os("HOME")
    };
    let Some(home) = home.filter(|value| !value.is_empty()) else {
        return Ok(Config::default());
    };
    read_config_at(&PathBuf::from(home).join(".zpet/pi-runtime.json"))
}

fn read_config_at(path: &Path) -> Result<Config, AiNativeChatError> {
    let file = match std::fs::File::open(path) {
        Ok(file) => file,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(Config::default()),
        Err(_) => return Err(error("pi-config-invalid")),
    };
    let mut bytes = Vec::new();
    std::io::Read::read_to_end(&mut std::io::Read::take(file, 8193), &mut bytes)
        .map_err(|_| error("pi-config-invalid"))?;
    if bytes.len() > 8192 {
        return Err(error("pi-config-invalid"));
    }
    serde_json::from_slice(&bytes).map_err(|_| error("pi-config-invalid"))
}

/// Pi is the default and only AI execution layer on supported platforms.
/// Unsupported builds (non-bundled targets) report no Pi runtime and fail
/// with their normal capability errors instead of a silent legacy fallback.
/// Also read by the assistant authoring readiness check (ZP-2026-0158 v2)
/// to report the image-input phase without spawning anything.
pub(crate) fn enabled() -> bool {
    supported_platform()
}

fn explicit_node_path(config: Config) -> Result<Option<PathBuf>, AiNativeChatError> {
    let explicit = std::env::var_os("ZPET_PI_NODE")
        .filter(|value| !value.is_empty())
        .map(PathBuf::from)
        .or(config.node_path);
    if let Some(path) = explicit {
        return if path.is_absolute() && path.is_file() {
            Ok(Some(path))
        } else {
            Err(error("pi-node-invalid"))
        };
    }
    Ok(None)
}

pub(super) fn clean_command(node: &Path) -> Command {
    let mut command = Command::new(node);
    command.env_clear().kill_on_drop(true);
    #[cfg(windows)]
    command.creation_flags(0x0800_0000); // CREATE_NO_WINDOW: Node is an invisible sidecar.
    for name in ["PATH", "SystemRoot", "WINDIR", "TEMP", "TMP"] {
        if let Some(value) = std::env::var_os(name) {
            command.env(name, value);
        }
    }
    command
}

pub(super) fn supported_version(version: &str) -> bool {
    let Some(version) = version.trim().strip_prefix('v') else {
        return false;
    };
    let parts = version
        .split('.')
        .map(str::parse::<u32>)
        .collect::<Result<Vec<_>, _>>();
    matches!(parts.as_deref(), Ok([22, minor, _]) if *minor >= 19)
        || matches!(parts.as_deref(), Ok([24, _, _]))
}

async fn check_node(node: &Path) -> Result<String, AiNativeChatError> {
    tokio::time::timeout(Duration::from_secs(3), async {
        let mut child = clean_command(node)
            .arg("--version")
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
            .map_err(|_| error("pi-node-invalid"))?;
        let mut output = Vec::new();
        child
            .stdout
            .take()
            .ok_or_else(|| error("pi-node-invalid"))?
            .take(129)
            .read_to_end(&mut output)
            .await
            .map_err(|_| error("pi-node-invalid"))?;
        if output.len() > 128 {
            return Err(error("pi-node-invalid"));
        }
        if !child
            .wait()
            .await
            .map_err(|_| error("pi-node-invalid"))?
            .success()
        {
            return Err(error("pi-node-invalid"));
        }
        let version = std::str::from_utf8(&output).unwrap_or("").trim();
        if !supported_version(version) {
            return Err(error("pi-node-version"));
        }
        Ok(version.to_owned())
    })
    .await
    .map_err(|_| error("pi-node-invalid"))?
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Manifest {
    schema_version: u8,
    protocol_version: u8,
    #[serde(default)]
    catalog_protocol_version: Option<u8>,
    #[serde(default)]
    operation_protocol_version: Option<u8>,
    sdk_version: String,
    entrypoint: String,
    files: std::collections::BTreeMap<String, ResourceFile>,
    node: NodeManifest,
}

#[derive(Deserialize)]
struct NodeManifest {
    bundled: bool,
    version: Option<String>,
    target: Option<String>,
    executable: Option<String>,
}

#[derive(Deserialize)]
struct ResourceFile {
    sha256: String,
    bytes: u64,
}

fn read_manifest(directory: &Path) -> Result<Manifest, AiNativeChatError> {
    let invalid = || error("pi-runtime-invalid");
    let manifest_path = directory.join("runtime-manifest.json");
    if std::fs::metadata(&manifest_path)
        .map_err(|_| invalid())?
        .len()
        > 256 * 1024
    {
        return Err(invalid());
    }
    let manifest: Manifest =
        serde_json::from_slice(&std::fs::read(manifest_path).map_err(|_| invalid())?)
            .map_err(|_| invalid())?;
    if manifest.schema_version != 1
        || manifest.protocol_version != super::pi_transport::WORKER_PROTOCOL_VERSION
        || manifest.sdk_version != SDK_VERSION
        || manifest.entrypoint != "worker.mjs"
    {
        return Err(invalid());
    }
    Ok(manifest)
}

fn worker_at(directory: &Path) -> Result<PathBuf, AiNativeChatError> {
    let invalid = || error("pi-runtime-invalid");
    let manifest = read_manifest(directory)?;
    let file = manifest.files.get("worker.mjs").ok_or_else(invalid)?;
    let worker = directory.join("worker.mjs");
    if file.bytes > 8 * 1024 * 1024
        || std::fs::metadata(&worker).map_err(|_| invalid())?.len() != file.bytes
    {
        return Err(invalid());
    }
    let bytes = std::fs::read(&worker).map_err(|_| invalid())?;
    if format!("{:x}", Sha256::digest(bytes)) != file.sha256 {
        return Err(invalid());
    }
    Ok(worker)
}

fn catalog_worker_at(directory: &Path) -> Result<PathBuf, AiNativeChatError> {
    let invalid = || error("pi-runtime-invalid");
    let manifest = read_manifest(directory)?;
    if manifest.catalog_protocol_version != Some(7) {
        return Err(invalid());
    }
    let file = manifest
        .files
        .get("model-catalog-worker.mjs")
        .ok_or_else(invalid)?;
    let worker = directory.join("model-catalog-worker.mjs");
    if file.bytes > 8 * 1024 * 1024
        || std::fs::metadata(&worker).map_err(|_| invalid())?.len() != file.bytes
    {
        return Err(invalid());
    }
    let bytes = std::fs::read(&worker).map_err(|_| invalid())?;
    if format!("{:x}", Sha256::digest(bytes)) != file.sha256 {
        return Err(invalid());
    }
    Ok(worker)
}

pub(super) fn operation_worker_at(
    directory: &Path,
    filename: &str,
) -> Result<PathBuf, AiNativeChatError> {
    let invalid = || error("pi-runtime-invalid");
    // Keep the operation surface explicit. This function receives a resource
    // name, so arbitrary path components must never become a file lookup.
    if !matches!(filename, "auth-status-worker.mjs" | "probe-worker.mjs") {
        return Err(invalid());
    }
    let manifest = read_manifest(directory)?;
    if manifest.operation_protocol_version != Some(OPERATION_PROTOCOL_VERSION) {
        return Err(invalid());
    }
    verified_worker_at(directory, filename, &manifest, 8 * 1024 * 1024)
}

// ZP-2026-0195.4: hosted chat turns run on the session worker, the only
// bundle that carries Pi's session store. It shares the chat protocol version.
pub(super) const SESSION_WORKER: &str = "session-worker.mjs";

pub(super) fn session_worker_at(directory: &Path) -> Result<PathBuf, AiNativeChatError> {
    let manifest = read_manifest(directory)?;
    verified_worker_at(directory, SESSION_WORKER, &manifest, 16 * 1024 * 1024)
}

fn verified_worker_at(
    directory: &Path,
    filename: &str,
    manifest: &Manifest,
    max_bytes: u64,
) -> Result<PathBuf, AiNativeChatError> {
    let invalid = || error("pi-runtime-invalid");
    let file = manifest.files.get(filename).ok_or_else(invalid)?;
    let worker = directory.join(filename);
    if file.bytes > max_bytes
        || std::fs::metadata(&worker).map_err(|_| invalid())?.len() != file.bytes
    {
        return Err(invalid());
    }
    let bytes = std::fs::read(&worker).map_err(|_| invalid())?;
    if format!("{:x}", Sha256::digest(bytes)) != file.sha256 {
        return Err(invalid());
    }
    Ok(worker)
}

fn bundled_node_at(
    worker: &Path,
    executable: &Path,
    allow_checkout: bool,
) -> Result<(PathBuf, String), AiNativeChatError> {
    let invalid = || error("pi-runtime-invalid");
    let directory = worker.parent().ok_or_else(invalid)?;
    let node = read_manifest(directory)?.node;
    let (target, binary_name) = bundled_target().ok_or_else(invalid)?;
    let version = node.version.ok_or_else(invalid)?;
    if !node.bundled
        || node.executable.as_deref() != Some(binary_name)
        || node.target.as_deref() != Some(target)
        || !version.starts_with("24.")
        || !supported_version(&format!("v{version}"))
    {
        return Err(invalid());
    }
    // Tauri copies externalBin next to the host executable and signs it during bundling.
    // Do not hash the final Mach-O against upstream bytes: signing legitimately changes them.
    let sibling = executable.parent().ok_or_else(invalid)?.join(binary_name);
    let path = if sibling.is_file() {
        sibling
    } else if allow_checkout && checkout_executable(executable) {
        Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("binaries")
            .join(format!(
                "zpet-node-{target}{}",
                if cfg!(windows) { ".exe" } else { "" }
            ))
    } else {
        return Err(invalid());
    };
    if !path.is_file() {
        return Err(invalid());
    }
    Ok((path, format!("v{version}")))
}

fn worker_path() -> Result<PathBuf, AiNativeChatError> {
    if let Some(directory) = RESOURCE_DIRECTORY.get() {
        let packaged = directory.join("pi");
        if packaged.exists() || !cfg!(debug_assertions) {
            return worker_at(&packaged);
        }
    }
    #[cfg(debug_assertions)]
    {
        // A development checkout is the only allowed source-tree fallback.
        if std::env::current_exe()
            .ok()
            .is_some_and(|path| checkout_executable(&path))
        {
            return worker_at(&Path::new(env!("CARGO_MANIFEST_DIR")).join("resources/pi"));
        }
    }
    Err(error("pi-runtime-invalid"))
}

pub(super) async fn resolve() -> Result<(PathBuf, PathBuf), AiNativeChatError> {
    if let Some(node) = explicit_node_path(read_config()?)? {
        check_node(&node).await?;
        return Ok((node, worker_path()?));
    }
    let worker = worker_path()?;
    let executable = std::env::current_exe().map_err(|_| error("pi-runtime-invalid"))?;
    let (node, expected) = bundled_node_at(&worker, &executable, cfg!(debug_assertions))?;
    let actual = check_node(&node)
        .await
        .map_err(|_| error("pi-runtime-invalid"))?;
    if actual != expected {
        return Err(error("pi-runtime-invalid"));
    }
    Ok((node, worker))
}

pub(super) async fn resolve_catalog() -> Result<(PathBuf, PathBuf), AiNativeChatError> {
    let (node, worker) = resolve().await?;
    let catalog = catalog_worker_at(worker.parent().ok_or_else(|| error("pi-runtime-invalid"))?)?;
    Ok((node, catalog))
}

pub(super) async fn resolve_operation_worker(
    filename: &str,
) -> Result<(PathBuf, PathBuf), AiNativeChatError> {
    let (node, worker) = resolve().await?;
    let operation = operation_worker_at(
        worker.parent().ok_or_else(|| error("pi-runtime-invalid"))?,
        filename,
    )?;
    Ok((node, operation))
}

pub(super) async fn resolve_session_worker() -> Result<(PathBuf, PathBuf), AiNativeChatError> {
    let (node, worker) = resolve().await?;
    let session = session_worker_at(worker.parent().ok_or_else(|| error("pi-runtime-invalid"))?)?;
    Ok((node, session))
}

/// Read-only authoring readiness probe of the private Node runtime
/// (ZP-2026-0158 A). The runtime manifest pins the version, so no process is
/// spawned. Returns (status, version, source):
/// - `ready` (version, `bundled`|`explicit`) when a manifest-pinned or
///   explicitly configured runtime file exists;
/// - `version-mismatch` when the manifest declares an unsupported Node line;
/// - `missing` when declared but the binary is absent;
/// - `unknown` when the manifest or executable context cannot be read.
pub(super) fn authoring_node_fact() -> (&'static str, Option<String>, Option<&'static str>) {
    match explicit_node_path(read_config().unwrap_or_default()) {
        // An explicit override is verified read-only; its real version would
        // require a spawn, so it stays unknown rather than guessed.
        Ok(Some(_path)) => ("ready", None, Some("explicit")),
        Ok(None) => match (worker_path(), std::env::current_exe()) {
            (Ok(worker), Ok(executable)) => {
                authoring_bundled_node_fact(&worker, &executable, cfg!(debug_assertions))
            }
            _ => ("unknown", None, None),
        },
        Err(_) => ("missing", None, None),
    }
}

fn authoring_bundled_node_fact(
    worker: &Path,
    executable: &Path,
    allow_checkout: bool,
) -> (&'static str, Option<String>, Option<&'static str>) {
    let Some(directory) = worker.parent() else {
        return ("unknown", None, None);
    };
    let Ok(manifest) = read_manifest(directory) else {
        return ("unknown", None, None);
    };
    let Some(version) = manifest.node.version.clone() else {
        return ("unknown", None, None);
    };
    let version = format!("v{version}");
    if !supported_version(&version) {
        return ("version-mismatch", Some(version), None);
    }
    let Some((target, binary_name)) = bundled_target() else {
        return ("unknown", None, None);
    };
    // Mirrors bundled_node_at's read-only location rules: the app sibling
    // first, then the checkout mirror for development executables only.
    let sibling = executable.parent().map(|parent| parent.join(binary_name));
    let checkout = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("binaries")
        .join(format!(
            "zpet-node-{target}{}",
            if cfg!(windows) { ".exe" } else { "" }
        ));
    let located = sibling.is_some_and(|path| path.is_file())
        || (allow_checkout && checkout_executable(executable) && checkout.is_file());
    if located {
        ("ready", Some(version), Some("bundled"))
    } else {
        ("missing", Some(version), None)
    }
}

#[cfg(test)]
pub(super) fn use_test_resources(directory: PathBuf) {
    let configured = RESOURCE_DIRECTORY.get_or_init(|| directory.clone());
    assert_eq!(
        configured, &directory,
        "test resource directory already configured differently"
    );
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn legacy_backend_switch_is_ignored_and_node_path_stays_typed() {
        let config: Config =
            serde_json::from_str(r#"{"backend":"native","nodePath":"/usr/local/bin/node"}"#)
                .unwrap();
        assert_eq!(config.node_path, Some(PathBuf::from("/usr/local/bin/node")));
        // The rollback switch no longer exists; unknown fields are ignored so a
        // migration-window config keeps parsing instead of breaking the runtime.
        assert!(serde_json::from_str::<Config>(r#"{"backend":"other"}"#).is_ok());
        for input in [r#"{"nodePath":1}"#] {
            assert!(serde_json::from_str::<Config>(input).is_err());
        }
    }

    #[test]
    fn supports_only_declared_node_versions() {
        for version in ["v22.19.0\n", "v22.20.1", "v24.0.0", "v24.9.1"] {
            assert!(supported_version(version), "{version}");
        }
        for version in [
            "v22.15.0",
            "v20.20.0",
            "v23.0.0",
            "v25.0.0",
            "v24.0.0-rc.1",
            "24.0.0",
            "v24.0",
        ] {
            assert!(!supported_version(version), "{version}");
        }
    }

    #[test]
    fn setup_errors_keep_the_native_source_and_fixed_diagnostics() {
        for kind in [
            "pi-node-missing",
            "pi-node-invalid",
            "pi-node-version",
            "pi-runtime-invalid",
            "pi-config-invalid",
        ] {
            let result = super::super::routing::create_ai_chat_command_error(
                "openai-compatible",
                "kimi-k3",
                "openai-chat-completions",
                None,
                error(kind),
            );
            let value = serde_json::to_value(result).unwrap();
            assert_eq!(value["source"], "native-runner");
            assert_eq!(value["kind"], kind);
            assert_eq!(value["diagnosticSummary"]["failureStage"], "request-build");
            assert!(value["diagnosticSummary"]["statusCode"].is_null());
        }
    }

    #[test]
    fn config_is_bounded_and_rejects_malformed_files() {
        assert!(serde_json::from_str::<Config>(r#"{"nodePath":"/usr/local/bin/node"}"#).is_ok());
        let path = std::env::temp_dir().join(format!("zpet-pi-config-{}", std::process::id()));
        std::fs::write(&path, vec![b' '; 8193]).unwrap();
        assert_eq!(
            read_config_at(&path).err().unwrap().kind,
            "pi-config-invalid"
        );
        std::fs::remove_file(path).unwrap();
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn node_preflight_reports_invalid_version_and_bounded_probe() {
        use std::os::unix::fs::PermissionsExt;
        let path = std::env::temp_dir().join(format!("zpet-node-probe-{}", std::process::id()));
        for (script, expected) in [
            ("#!/bin/sh\nprintf 'v22.15.0\\n'\n", "pi-node-version"),
            ("#!/bin/sh\nexit 1\n", "pi-node-invalid"),
            (
                "#!/bin/sh\nwhile :; do printf 'xxxxxxxxxxxxxxxx'; done\n",
                "pi-node-invalid",
            ),
        ] {
            std::fs::write(&path, script).unwrap();
            std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o700)).unwrap();
            let result = tokio::time::timeout(Duration::from_secs(4), check_node(&path))
                .await
                .unwrap();
            assert_eq!(result.err().unwrap().kind, expected);
        }
        std::fs::remove_file(&path).unwrap();
        assert_eq!(
            check_node(&path).await.err().unwrap().kind,
            "pi-node-invalid"
        );
    }

    #[test]
    fn verifies_packaged_worker_and_rejects_corruption() {
        let source = Path::new(env!("CARGO_MANIFEST_DIR")).join("resources/pi");
        assert!(worker_at(&source).is_ok(), "run npm run build:pi first");
        assert!(operation_worker_at(&source, "probe-worker.mjs").is_ok());
        let directory =
            std::env::temp_dir().join(format!("zpet-pi-resource-{}", std::process::id()));
        std::fs::create_dir_all(&directory).unwrap();
        std::fs::copy(
            source.join("runtime-manifest.json"),
            directory.join("runtime-manifest.json"),
        )
        .unwrap();
        std::fs::write(directory.join("worker.mjs"), "corrupted").unwrap();
        assert_eq!(
            worker_at(&directory).err().unwrap().kind,
            "pi-runtime-invalid"
        );
        std::fs::remove_dir_all(directory).unwrap();
    }

    #[test]
    fn operation_worker_requires_manifest_protocol_and_known_filename() {
        let directory =
            std::env::temp_dir().join(format!("zpet-pi-operation-resource-{}", std::process::id()));
        std::fs::create_dir_all(&directory).unwrap();
        let bytes = b"operation fixture";
        std::fs::write(directory.join("auth-status-worker.mjs"), bytes).unwrap();
        let hash = format!("{:x}", Sha256::digest(bytes));
        let manifest = serde_json::json!({
            "schemaVersion": 1,
            "protocolVersion": super::super::pi_transport::WORKER_PROTOCOL_VERSION,
            "catalogProtocolVersion": 7,
            "operationProtocolVersion": OPERATION_PROTOCOL_VERSION,
            "sdkVersion": SDK_VERSION,
            "entrypoint": "worker.mjs",
            "files": { "auth-status-worker.mjs": { "sha256": hash, "bytes": bytes.len() } },
            "node": { "bundled": false }
        });
        std::fs::write(
            directory.join("runtime-manifest.json"),
            manifest.to_string(),
        )
        .unwrap();
        assert!(operation_worker_at(&directory, "auth-status-worker.mjs").is_ok());
        assert_eq!(
            operation_worker_at(&directory, "../worker.mjs")
                .err()
                .unwrap()
                .kind,
            "pi-runtime-invalid"
        );
        std::fs::remove_dir_all(directory).unwrap();
    }

    #[test]
    fn rejects_manifests_with_a_different_sdk_version() {
        let directory =
            std::env::temp_dir().join(format!("zpet-pi-sdk-manifest-{}", std::process::id()));
        std::fs::create_dir_all(&directory).unwrap();
        let path = directory.join("runtime-manifest.json");
        let mut manifest = serde_json::json!({
            "schemaVersion": 1, "protocolVersion": super::super::pi_transport::WORKER_PROTOCOL_VERSION, "sdkVersion": SDK_VERSION,
            "entrypoint": "worker.mjs", "files": {}, "node": { "bundled": false }
        });
        std::fs::write(&path, manifest.to_string()).unwrap();
        assert!(read_manifest(&directory).is_ok());
        for sdk_version in ["0.85.1", "1.3.1"] {
            manifest["sdkVersion"] = serde_json::json!(sdk_version);
            std::fs::write(&path, manifest.to_string()).unwrap();
            assert_eq!(
                read_manifest(&directory).err().unwrap().kind,
                "pi-runtime-invalid",
                "{sdk_version}"
            );
        }
        std::fs::remove_dir_all(directory).unwrap();
    }

    #[tokio::test]
    async fn generated_private_node_matches_the_manifest_without_a_system_runtime() {
        if !supported_platform() {
            return;
        }
        let worker = Path::new(env!("CARGO_MANIFEST_DIR")).join("resources/pi/worker.mjs");
        let executable = std::env::current_exe().unwrap();
        let (node, expected) = bundled_node_at(&worker, &executable, true)
            .expect("run npm run build:pi to prepare the private runtime");
        assert_eq!(check_node(&node).await.unwrap(), expected);
        assert!(node
            .file_name()
            .unwrap()
            .to_string_lossy()
            .starts_with("zpet-node"));
    }

    #[test]
    fn bundled_node_is_an_app_sibling_with_no_packaged_checkout_fallback() {
        let Some((target, binary_name)) = bundled_target() else {
            return;
        };
        let root = std::env::temp_dir().join(format!("zpet-node-location-{}", std::process::id()));
        let (resources, executable) = if cfg!(windows) {
            (root.join("installed/pi"), root.join("installed/z-pet.exe"))
        } else {
            (
                root.join("z-pet.app/Contents/Resources/pi"),
                root.join("z-pet.app/Contents/MacOS/z-pet"),
            )
        };
        let node = executable.with_file_name(binary_name);
        std::fs::create_dir_all(&resources).unwrap();
        std::fs::create_dir_all(node.parent().unwrap()).unwrap();
        let manifest = serde_json::json!({
            "schemaVersion": 1, "protocolVersion": super::super::pi_transport::WORKER_PROTOCOL_VERSION, "sdkVersion": SDK_VERSION,
            "entrypoint": "worker.mjs", "files": {},
            "node": { "bundled": true, "version": "24.21.0", "target": target, "executable": binary_name }
        });
        let manifest_path = resources.join("runtime-manifest.json");
        std::fs::write(&manifest_path, manifest.to_string()).unwrap();
        let worker = resources.join("worker.mjs");
        // Installed debug builds on either OS may never borrow checkout binaries.
        assert_eq!(
            bundled_node_at(&worker, &executable, true)
                .unwrap_err()
                .kind,
            "pi-runtime-invalid"
        );
        std::fs::write(&node, b"fixture; not executed").unwrap();
        assert_eq!(
            bundled_node_at(&worker, &executable, false).unwrap(),
            (node.clone(), "v24.21.0".into())
        );
        for (field, value) in [
            ("target", serde_json::json!("wrong-target")),
            ("executable", serde_json::json!("../../other-node")),
            ("bundled", serde_json::json!(false)),
            ("version", serde_json::json!("22.19.0")),
        ] {
            let mut changed = manifest.clone();
            changed["node"][field] = value;
            std::fs::write(&manifest_path, changed.to_string()).unwrap();
            assert_eq!(
                bundled_node_at(&worker, &executable, false)
                    .unwrap_err()
                    .kind,
                "pi-runtime-invalid"
            );
        }
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn authoring_node_fact_separates_ready_missing_and_version_mismatch() {
        let Some((target, binary_name)) = bundled_target() else {
            return;
        };
        let root = std::env::temp_dir().join(format!(
            "zpet-authoring-node-{}-{:x}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        let (resources, executable) = if cfg!(windows) {
            (root.join("installed/pi"), root.join("installed/z-pet.exe"))
        } else {
            (
                root.join("z-pet.app/Contents/Resources/pi"),
                root.join("z-pet.app/Contents/MacOS/z-pet"),
            )
        };
        let node = executable.with_file_name(binary_name);
        std::fs::create_dir_all(&resources).unwrap();
        std::fs::create_dir_all(node.parent().unwrap()).unwrap();
        let manifest = serde_json::json!({
            "schemaVersion": 1, "protocolVersion": super::super::pi_transport::WORKER_PROTOCOL_VERSION, "sdkVersion": SDK_VERSION,
            "entrypoint": "worker.mjs", "files": {},
            "node": { "bundled": true, "version": "24.21.0", "target": target, "executable": binary_name }
        });
        let manifest_path = resources.join("runtime-manifest.json");
        std::fs::write(&manifest_path, manifest.to_string()).unwrap();
        let worker = resources.join("worker.mjs");

        // Declared but absent binary: missing with the pinned version.
        assert_eq!(
            authoring_bundled_node_fact(&worker, &executable, false),
            ("missing", Some("v24.21.0".to_owned()), None)
        );
        std::fs::write(&node, b"fixture; not executed").unwrap();
        assert_eq!(
            authoring_bundled_node_fact(&worker, &executable, false),
            ("ready", Some("v24.21.0".to_owned()), Some("bundled"))
        );
        // A manifest Node line outside the supported range is a mismatch.
        let mut changed = manifest.clone();
        changed["node"]["version"] = serde_json::json!("25.0.0");
        std::fs::write(&manifest_path, changed.to_string()).unwrap();
        assert_eq!(
            authoring_bundled_node_fact(&worker, &executable, false),
            ("version-mismatch", Some("v25.0.0".to_owned()), None)
        );
        // An unreadable manifest is unknown, never a guess.
        std::fs::remove_file(&manifest_path).unwrap();
        assert_eq!(
            authoring_bundled_node_fact(&worker, &executable, false),
            ("unknown", None, None)
        );
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn installed_resources_and_development_fallback_follow_the_host_layout() {
        if cfg!(windows) {
            let executable = Path::new(r"C:\Program Files\z-pet\z-pet.exe");
            assert_eq!(
                installed_resource_directory(executable),
                Some(PathBuf::from(r"C:\Program Files\z-pet"))
            );
            assert!(!checkout_executable(executable));
            assert_eq!(
                bundled_target(),
                Some(("x86_64-pc-windows-msvc", "zpet-node.exe"))
            );
        } else if cfg!(target_os = "macos") {
            let executable = Path::new("/Applications/z-pet.app/Contents/MacOS/z-pet");
            assert_eq!(
                installed_resource_directory(executable),
                Some(PathBuf::from("/Applications/z-pet.app/Contents/Resources"))
            );
            assert!(!checkout_executable(executable));
        }
        if cfg!(debug_assertions) {
            assert!(checkout_executable(&std::env::current_exe().unwrap()));
        }
    }
}
