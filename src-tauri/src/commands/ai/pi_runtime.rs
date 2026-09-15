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

#[derive(Default, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Config {
    #[serde(default)]
    backend: Backend,
    node_path: Option<PathBuf>,
}

#[derive(Default, Deserialize)]
#[serde(rename_all = "lowercase")]
enum Backend {
    Pi,
    Native,
    #[default]
    Auto,
}

pub(crate) fn initialize(app: &tauri::App) {
    if let Ok(path) = app.path().resource_dir() {
        let _ = RESOURCE_DIRECTORY.set(path);
    }
}

pub(crate) fn check_installed_runtime() -> bool {
    let result = if cfg!(target_os = "macos") {
        if let Ok(executable) = std::env::current_exe() {
            if let Some(macos) = executable
                .parent()
                .filter(|path| path.file_name().is_some_and(|name| name == "MacOS"))
            {
                if let Some(contents) = macos.parent() {
                    let _ = RESOURCE_DIRECTORY.set(contents.join("Resources"));
                }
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
            "ok": ok, "backend": "pi", "sdkVersion": "0.85.1",
            "errorKind": result.err().map(|error| error.kind),
        })
    );
    ok
}

fn error(kind: &str) -> AiNativeChatError {
    AiNativeChatError::with_stage(kind, "request-build")
}

fn read_config() -> Result<Config, AiNativeChatError> {
    let Some(home) = std::env::var_os("HOME") else {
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

pub(super) fn enabled() -> bool {
    if !cfg!(target_os = "macos") {
        return false;
    }
    match std::env::var("ZPET_AI_BACKEND") {
        Ok(value) => value == "pi",
        // A malformed local configuration must surface an error, not silently change executor.
        Err(_) => read_config()
            .map(|config| matches!(config.backend, Backend::Pi))
            .unwrap_or(true),
    }
}

/// Ordinary desktop assistant requests may use Pi automatically. An explicit native rollback wins.
pub(super) fn assistant_allowed() -> bool {
    if !cfg!(target_os = "macos") {
        return false;
    }
    match std::env::var("ZPET_AI_BACKEND")
        .ok()
        .filter(|value| !value.is_empty())
    {
        Some(value) => value == "pi",
        None => read_config()
            .map(|config| !matches!(config.backend, Backend::Native))
            .unwrap_or(true),
    }
}

fn node_path(config: Config) -> Result<PathBuf, AiNativeChatError> {
    let explicit = std::env::var_os("ZPET_PI_NODE")
        .filter(|value| !value.is_empty())
        .map(PathBuf::from)
        .or(config.node_path);
    if let Some(path) = explicit {
        return if path.is_absolute() && path.is_file() {
            Ok(path)
        } else {
            Err(error("pi-node-invalid"))
        };
    }
    // Finder does not inherit a shell's PATH. These are public package-manager locations.
    [
        "/opt/homebrew/opt/node@24/bin/node",
        "/usr/local/opt/node@24/bin/node",
        "/opt/homebrew/opt/node@22/bin/node",
        "/usr/local/opt/node@22/bin/node",
        "/opt/homebrew/bin/node",
        "/usr/local/bin/node",
    ]
    .into_iter()
    .map(PathBuf::from)
    .find(|path| path.is_file())
    .ok_or_else(|| error("pi-node-missing"))
}

pub(super) fn clean_command(node: &Path) -> Command {
    let mut command = Command::new(node);
    command.env_clear().kill_on_drop(true);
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

async fn check_node(node: &Path) -> Result<(), AiNativeChatError> {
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
        if !supported_version(std::str::from_utf8(&output).unwrap_or("")) {
            return Err(error("pi-node-version"));
        }
        Ok(())
    })
    .await
    .map_err(|_| error("pi-node-invalid"))?
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Manifest {
    schema_version: u8,
    protocol_version: u8,
    sdk_version: String,
    entrypoint: String,
    files: std::collections::BTreeMap<String, ResourceFile>,
}

#[derive(Deserialize)]
struct ResourceFile {
    sha256: String,
    bytes: u64,
}

fn worker_at(directory: &Path) -> Result<PathBuf, AiNativeChatError> {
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
        || manifest.protocol_version != 4
        || manifest.sdk_version != "0.85.1"
        || manifest.entrypoint != "worker.mjs"
    {
        return Err(invalid());
    }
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
        if !std::env::current_exe().ok().is_some_and(|path| {
            path.components()
                .any(|part| part.as_os_str().to_string_lossy().ends_with(".app"))
        }) {
            return worker_at(&Path::new(env!("CARGO_MANIFEST_DIR")).join("resources/pi"));
        }
    }
    Err(error("pi-runtime-invalid"))
}

pub(super) async fn resolve() -> Result<(PathBuf, PathBuf), AiNativeChatError> {
    let node = node_path(read_config()?)?;
    check_node(&node).await?;
    Ok((node, worker_path()?))
}

#[cfg(test)]
pub(super) fn use_test_resources(directory: PathBuf) {
    RESOURCE_DIRECTORY
        .set(directory)
        .expect("test resource directory already configured");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn assistant_defaults_to_auto_and_preserves_explicit_native_rollback() {
        assert!(matches!(Config::default().backend, Backend::Auto));
        assert!(matches!(
            serde_json::from_str::<Config>(r#"{"backend":"native"}"#)
                .unwrap()
                .backend,
            Backend::Native
        ));
        assert!(matches!(
            serde_json::from_str::<Config>(r#"{"backend":"pi"}"#)
                .unwrap()
                .backend,
            Backend::Pi
        ));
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
    fn config_is_strict_and_bounded() {
        assert!(serde_json::from_str::<Config>(
            r#"{"backend":"pi","nodePath":"/usr/local/bin/node"}"#
        )
        .is_ok());
        for input in [
            r#"{"backend":"other"}"#,
            r#"{"apiKey":"secret"}"#,
            r#"{"nodePath":1}"#,
        ] {
            assert!(serde_json::from_str::<Config>(input).is_err());
        }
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
}
