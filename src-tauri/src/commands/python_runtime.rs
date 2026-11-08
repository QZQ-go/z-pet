//! Managed Python runtime resolution (ZP-2026-0158 B, ADR 0011).
//!
//! The app ships one pinned python-build-standalone tree as an app resource
//! (`authoring/python/`), prepared by `npm run build:python`. Resolution is
//! read-only and absolute: a build-time manifest, a regular executable inside
//! that directory, and never a system interpreter or PATH lookup.

use serde::Deserialize;
use std::path::{Path, PathBuf};

const RESOURCE_DIRECTORY: &str = "authoring/python";
const MANIFEST_FILE: &str = "python-runtime.json";
const MANIFEST_FORMAT: &str = "z-pet-managed-python";
const MANIFEST_BYTES: u64 = 256 * 1024;
/// The pinned Python line for this app version. Another line is a version
/// mismatch, not a silently accepted runtime.
const PYTHON_VERSION_PREFIX: &str = "3.12.";

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Manifest {
    format: String,
    schema_version: u32,
    version: String,
    target: String,
    executable: String,
}

fn bundled_target() -> Option<&'static str> {
    if cfg!(all(target_os = "macos", target_arch = "aarch64")) {
        Some("aarch64-apple-darwin")
    } else if cfg!(all(target_os = "windows", target_arch = "x86_64")) {
        Some("x86_64-pc-windows-msvc")
    } else {
        None
    }
}

/// Development builds read the checkout so a rebuilt runtime is visible before
/// the Tauri resource mirror catches up; installed builds read the resource
/// directory the shell registered for Pi.
fn runtime_root() -> Option<PathBuf> {
    if cfg!(debug_assertions) {
        let checkout = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("resources")
            .join(RESOURCE_DIRECTORY);
        if checkout.is_dir() {
            return Some(checkout);
        }
    }
    crate::commands::ai::pi_resource_directory().map(|directory| directory.join(RESOURCE_DIRECTORY))
}

fn valid_relative(relative: &str) -> bool {
    !relative.is_empty()
        && relative.len() <= 256
        && !relative.contains('\\')
        && !relative.contains(':')
        && !relative.starts_with('/')
        && !relative.chars().any(|c| c.is_control())
        && relative
            .split('/')
            .all(|part| !part.is_empty() && part != "." && part != "..")
}

/// Parses the build-time manifest. Anything unexpected is invalid rather than
/// best-effort: a half-written or foreign manifest must not authorize a spawn.
fn manifest_in(root: &Path, target: &str) -> Option<Manifest> {
    let path = root.join(MANIFEST_FILE);
    let metadata = std::fs::symlink_metadata(&path).ok()?;
    if metadata.file_type().is_symlink() || !metadata.is_file() || metadata.len() > MANIFEST_BYTES {
        return None;
    }
    let manifest: Manifest = serde_json::from_slice(&std::fs::read(&path).ok()?).ok()?;
    if manifest.format != MANIFEST_FORMAT
        || manifest.schema_version != 1
        || manifest.target != target
        || !valid_relative(&manifest.executable)
    {
        return None;
    }
    Some(manifest)
}

fn locate_in(root: &Path, target: &str) -> Result<(PathBuf, String), &'static str> {
    if !root.is_dir() {
        return Err("managed-python-missing");
    }
    let Some(manifest) = manifest_in(root, target) else {
        // A directory without our manifest is simply not delivered; a
        // manifest that exists but does not validate is a broken component.
        return if root.join(MANIFEST_FILE).exists() {
            Err("managed-python-invalid")
        } else {
            Err("managed-python-missing")
        };
    };
    if !manifest.version.starts_with(PYTHON_VERSION_PREFIX) {
        return Err("managed-python-version-mismatch");
    }
    let executable = root.join(&manifest.executable);
    let metadata = std::fs::symlink_metadata(&executable).map_err(|_| "managed-python-missing")?;
    if metadata.file_type().is_symlink() || !metadata.is_file() {
        return Err("managed-python-invalid");
    }
    Ok((executable, manifest.version))
}

fn fact_in(root: Option<&Path>, target: Option<&str>) -> (&'static str, Option<String>) {
    let (Some(root), Some(target)) = (root, target) else {
        // Unsupported platform: readiness is unknown, never a guessed ready.
        return ("unknown", None);
    };
    if !root.join(MANIFEST_FILE).exists() {
        return ("missing", None);
    }
    let Some(manifest) = manifest_in(root, target) else {
        return ("unknown", None);
    };
    if !manifest.version.starts_with(PYTHON_VERSION_PREFIX) {
        return ("version-mismatch", Some(manifest.version));
    }
    let located = std::fs::symlink_metadata(root.join(&manifest.executable))
        .map(|metadata| metadata.is_file() && !metadata.file_type().is_symlink())
        .unwrap_or(false);
    if located {
        ("ready", Some(manifest.version))
    } else {
        ("missing", Some(manifest.version))
    }
}

/// Resolves the app-managed Python executable for `skill_run`. The error codes
/// are the honest reason the runtime is unusable; none of them falls back to a
/// system interpreter.
pub(crate) fn executable() -> Result<PathBuf, &'static str> {
    let Some(target) = bundled_target() else {
        return Err("managed-python-unsupported");
    };
    let Some(root) = runtime_root() else {
        return Err("managed-python-missing");
    };
    locate_in(&root, target).map(|(path, _)| path)
}

/// Read-only readiness facts `(status, version)` for the authoring check.
pub(crate) fn fact() -> (&'static str, Option<String>) {
    fact_in(runtime_root().as_deref(), bundled_target())
}

#[cfg(test)]
mod tests {
    use super::*;

    const TARGET: &str = "aarch64-apple-darwin";

    fn fixture(manifest: serde_json::Value) -> tempfile::TempDir {
        let temp = tempfile::tempdir_in(std::env::temp_dir()).expect("tempdir");
        if !manifest.is_null() {
            std::fs::write(
                temp.path().join(MANIFEST_FILE),
                serde_json::to_vec(&manifest).unwrap(),
            )
            .unwrap();
        }
        temp
    }

    fn manifest(version: &str, executable: &str) -> serde_json::Value {
        serde_json::json!({
            "format": MANIFEST_FORMAT, "schemaVersion": 1, "version": version,
            "target": TARGET, "executable": executable,
        })
    }

    #[test]
    fn separates_missing_delivery_from_a_broken_component() {
        let absent = fixture(serde_json::Value::Null);
        assert_eq!(
            locate_in(absent.path(), TARGET).unwrap_err(),
            "managed-python-missing"
        );
        assert_eq!(
            fact_in(Some(absent.path()), Some(TARGET)),
            ("missing", None)
        );

        let broken = fixture(serde_json::json!({
            "format": "not-ours", "schemaVersion": 1, "version": "3.12.16",
            "target": TARGET, "executable": "bin/python3.12",
        }));
        assert_eq!(
            locate_in(broken.path(), TARGET).unwrap_err(),
            "managed-python-invalid"
        );
        assert_eq!(
            fact_in(Some(broken.path()), Some(TARGET)),
            ("unknown", None)
        );

        // A different platform's tree is not this build's runtime.
        let foreign = fixture(manifest("3.12.16", "bin/python3.12"));
        assert_eq!(
            locate_in(foreign.path(), "x86_64-pc-windows-msvc").unwrap_err(),
            "managed-python-invalid"
        );
    }

    #[test]
    fn locates_the_declared_executable_and_reports_version_facts() {
        let temp = fixture(manifest("3.12.16", "bin/python3.12"));
        std::fs::create_dir_all(temp.path().join("bin")).unwrap();
        std::fs::write(temp.path().join("bin/python3.12"), b"fixture").unwrap();
        let (path, version) = locate_in(temp.path(), TARGET).unwrap();
        assert_eq!(path, temp.path().join("bin/python3.12"));
        assert_eq!(version, "3.12.16");
        assert_eq!(
            fact_in(Some(temp.path()), Some(TARGET)),
            ("ready", Some("3.12.16".to_owned()))
        );

        // Declared but absent: readiness stays missing with the pinned version.
        std::fs::remove_file(temp.path().join("bin/python3.12")).unwrap();
        assert_eq!(
            fact_in(Some(temp.path()), Some(TARGET)),
            ("missing", Some("3.12.16".to_owned()))
        );
    }

    #[test]
    fn rejects_version_lines_outside_the_pinned_range() {
        let temp = fixture(manifest("3.11.9", "bin/python3.12"));
        std::fs::create_dir_all(temp.path().join("bin")).unwrap();
        std::fs::write(temp.path().join("bin/python3.12"), b"fixture").unwrap();
        assert_eq!(
            locate_in(temp.path(), TARGET).unwrap_err(),
            "managed-python-version-mismatch"
        );
        assert_eq!(
            fact_in(Some(temp.path()), Some(TARGET)),
            ("version-mismatch", Some("3.11.9".to_owned()))
        );
    }

    #[test]
    fn rejects_manifest_paths_that_leave_the_runtime_root() {
        for executable in [
            "../python3.12",
            "/usr/bin/python3",
            "C:/python.exe",
            "bin\\python.exe",
            "",
        ] {
            let temp = fixture(manifest("3.12.16", executable));
            std::fs::create_dir_all(temp.path().join("bin")).unwrap();
            std::fs::write(temp.path().join("bin/python3.12"), b"fixture").unwrap();
            assert_eq!(
                locate_in(temp.path(), TARGET).unwrap_err(),
                "managed-python-invalid",
                "{executable}"
            );
        }
    }

    #[cfg(unix)]
    #[test]
    fn rejects_a_symlinked_executable() {
        let temp = fixture(manifest("3.12.16", "bin/python3.12"));
        std::fs::create_dir_all(temp.path().join("bin")).unwrap();
        std::fs::write(temp.path().join("outside"), b"fixture").unwrap();
        std::os::unix::fs::symlink(
            temp.path().join("outside"),
            temp.path().join("bin/python3.12"),
        )
        .unwrap();
        assert_eq!(
            locate_in(temp.path(), TARGET).unwrap_err(),
            "managed-python-invalid"
        );
    }

    #[test]
    fn reports_unknown_on_platforms_without_a_pinned_runtime() {
        assert_eq!(fact_in(None, Some(TARGET)), ("unknown", None));
        assert_eq!(
            fact_in(Some(Path::new("/missing")), None),
            ("unknown", None)
        );
    }
}
