//! Pinned authoring component resource lookup (ZP-2026-0158 C).
//!
//! Readiness is backed by the generated component manifest and the hashes of
//! the vendored Python source and canonical validator files. This never
//! spawns Python or Node.

use serde_json::Value;
use sha2::{Digest, Sha256};
use std::path::{Path, PathBuf};

const RESOURCE_DIRECTORY: &str = "authoring/components";
const MANIFEST_FILE: &str = "authoring-components.json";
const MAX_MANIFEST_BYTES: u64 = 1024 * 1024;
const MAX_SOURCE_BYTES: u64 = 1024 * 1024;
const COMPONENT_NAME: &str = "zpet-v2-assembler";
const COMPONENT_VERSION: &str = "0.3.4";
const SOURCE_REPOSITORY: &str = "QZQ/z-pet-tool";
const SOURCE_COMMIT: &str = "75c165cd4e3f9dc0cca8a0af12117a233caa9737";
const EXPECTED_FILES: [(&str, &str); 4] = [
    (
        "python/bgremove/__init__.py",
        "ec227b73a115b07f1b4c10c8bcfb73b7c6b0170c52493c0c09d359df54551857",
    ),
    (
        "python/bgremove/zpet.py",
        "cac7161211e5bd4f53cd67fea9026d6dc7dc56087dc86cec55d99973b7280c8f",
    ),
    (
        "python/bgremove/zpet_v2.py",
        "b60eb4a1df980157faeb6022c68a52a337cb2bc5320f08d9bf8e61489cf60110",
    ),
    (
        "python/bgremove/contracts/hatch-interaction-profile.v2.json",
        "42f65dbb4989a4e6d7db0fb0756b9cd73e08c4e589858f950a59ad38838433b2",
    ),
];

pub(crate) struct ComponentFact {
    pub status: &'static str,
    pub version: Option<String>,
}

/// Development uses the checkout resource mirror; packaged builds use the
/// resource directory registered alongside the managed runtimes.
pub(crate) fn root() -> Option<PathBuf> {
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

pub(crate) fn fact() -> ComponentFact {
    let Some(root) = root() else {
        return ComponentFact {
            status: "unknown",
            version: None,
        };
    };
    fact_at(&root)
}

fn regular_file(root: &Path, relative: &str, limit: u64) -> Option<Vec<u8>> {
    let mut path = root.to_path_buf();
    let parts = relative.split('/').collect::<Vec<_>>();
    for (index, part) in parts.iter().enumerate() {
        if part.is_empty()
            || *part == "."
            || *part == ".."
            || part.contains('\\')
            || part.contains(':')
        {
            return None;
        }
        path.push(part);
        let metadata = std::fs::symlink_metadata(&path).ok()?;
        if metadata.file_type().is_symlink() {
            return None;
        }
        if index + 1 == parts.len() {
            if !metadata.is_file() || metadata.len() > limit {
                return None;
            }
            return std::fs::read(path).ok();
        }
        if !metadata.is_dir() {
            return None;
        }
    }
    None
}

pub(crate) fn canonical_validator() -> Option<PathBuf> {
    let root = root()?;
    let manifest_bytes = regular_file(&root, MANIFEST_FILE, MAX_MANIFEST_BYTES)?;
    let manifest = serde_json::from_slice::<Value>(&manifest_bytes).ok()?;
    canonical_validator_at(&root, manifest["components"].as_array()?)
}

fn canonical_validator_at(root: &Path, components: &[Value]) -> Option<PathBuf> {
    let entry = components
        .iter()
        .find(|item| item["name"].as_str() == Some("zpet-canonical-validate"))?;
    if entry["contract"].as_str() != Some("zpet-canonical-validation")
        || entry["contractVersion"].as_u64() != Some(1)
    {
        return None;
    }
    let relative = entry["path"].as_str()?;
    if relative != "zpet-canonical-validate.mjs" {
        return None;
    }
    let bytes = regular_file(root, relative, 16 * 1024 * 1024)?;
    let expected_hash = entry["sha256"].as_str()?;
    if entry["bytes"].as_u64() != Some(bytes.len() as u64)
        || format!("{:x}", Sha256::digest(&bytes)) != expected_hash
    {
        return None;
    }
    Some(root.join(relative))
}

fn invalid() -> ComponentFact {
    ComponentFact {
        status: "invalid",
        version: None,
    }
}

fn fact_at(root: &Path) -> ComponentFact {
    let Some(root_metadata) = std::fs::symlink_metadata(root).ok() else {
        return ComponentFact {
            status: "missing",
            version: None,
        };
    };
    if root_metadata.file_type().is_symlink() || !root_metadata.is_dir() {
        return invalid();
    }
    let manifest_path = root.join(MANIFEST_FILE);
    let Some(manifest_metadata) = std::fs::symlink_metadata(&manifest_path).ok() else {
        return ComponentFact {
            status: "missing",
            version: None,
        };
    };
    if manifest_metadata.file_type().is_symlink()
        || !manifest_metadata.is_file()
        || manifest_metadata.len() > MAX_MANIFEST_BYTES
    {
        return invalid();
    }
    let Ok(bytes) = std::fs::read(&manifest_path) else {
        return invalid();
    };
    let Ok(manifest) = serde_json::from_slice::<Value>(&bytes) else {
        return invalid();
    };
    if manifest["format"].as_str() != Some("z-pet-authoring-components")
        || manifest["version"].as_u64() != Some(1)
    {
        return invalid();
    }
    let Some(components) = manifest["components"].as_array() else {
        return invalid();
    };
    if canonical_validator_at(root, components).is_none() {
        return invalid();
    }
    let Some(component) = components
        .iter()
        .find(|item| item["name"].as_str() == Some(COMPONENT_NAME))
    else {
        return ComponentFact {
            status: "missing",
            version: None,
        };
    };
    let version = component["version"].as_str().map(str::to_owned);
    if component["sourceRepository"].as_str() != Some(SOURCE_REPOSITORY)
        || component["sourceCommit"].as_str() != Some(SOURCE_COMMIT)
    {
        return invalid();
    }
    let Some(files) = component["files"].as_array() else {
        return invalid();
    };
    if files.len() != EXPECTED_FILES.len() {
        return invalid();
    }
    for (expected_path, expected_hash) in EXPECTED_FILES {
        let Some(entry) = files
            .iter()
            .find(|entry| entry["path"].as_str() == Some(expected_path))
        else {
            return invalid();
        };
        if entry["sha256"].as_str() != Some(expected_hash) {
            return invalid();
        }
        let Some(actual) = regular_file(root, expected_path, MAX_SOURCE_BYTES) else {
            return invalid();
        };
        if format!("{:x}", Sha256::digest(&actual)) != expected_hash {
            return invalid();
        }
        if entry["bytes"].as_u64() != Some(actual.len() as u64) {
            return invalid();
        }
    }
    if version.as_deref() != Some(COMPONENT_VERSION) {
        return ComponentFact {
            status: "version-mismatch",
            version,
        };
    }
    ComponentFact {
        status: "ready",
        version,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reports_missing_and_rejects_symlinked_manifest() {
        let temp = tempfile::tempdir().unwrap();
        assert_eq!(fact_at(temp.path()).status, "missing");
        let outside = temp.path().join("outside.json");
        std::fs::write(&outside, b"{}").unwrap();
        #[cfg(unix)]
        std::os::unix::fs::symlink(&outside, temp.path().join(MANIFEST_FILE)).unwrap();
        #[cfg(windows)]
        std::os::windows::fs::symlink_file(&outside, temp.path().join(MANIFEST_FILE)).unwrap();
        assert_eq!(fact_at(temp.path()).status, "invalid");
    }

    #[test]
    fn readiness_requires_a_valid_canonical_validator_file() {
        let temp = tempfile::tempdir().unwrap();
        let vendor_files: [(&str, &[u8]); 4] = [
            (
                "python/bgremove/__init__.py",
                include_bytes!("../../../ops/authoring/vendor/zpet-tool-v2/bgremove/__init__.py"),
            ),
            (
                "python/bgremove/zpet.py",
                include_bytes!("../../../ops/authoring/vendor/zpet-tool-v2/bgremove/zpet.py"),
            ),
            (
                "python/bgremove/zpet_v2.py",
                include_bytes!("../../../ops/authoring/vendor/zpet-tool-v2/bgremove/zpet_v2.py"),
            ),
            (
                "python/bgremove/contracts/hatch-interaction-profile.v2.json",
                include_bytes!("../../../ops/authoring/vendor/zpet-tool-v2/bgremove/contracts/hatch-interaction-profile.v2.json"),
            ),
        ];
        let mut files = Vec::new();
        for (relative, bytes) in vendor_files {
            let path = temp.path().join(relative);
            std::fs::create_dir_all(path.parent().unwrap()).unwrap();
            std::fs::write(path, bytes).unwrap();
            files.push(serde_json::json!({
                "path": relative,
                "bytes": bytes.len(),
                "sha256": format!("{:x}", Sha256::digest(bytes)),
            }));
        }

        let validator_bytes = b"canonical validator fixture";
        let components = serde_json::json!([
            {
                "name": COMPONENT_NAME,
                "version": COMPONENT_VERSION,
                "sourceRepository": SOURCE_REPOSITORY,
                "sourceCommit": SOURCE_COMMIT,
                "files": files,
            },
            {
                "name": "zpet-canonical-validate",
                "path": "zpet-canonical-validate.mjs",
                "contract": "zpet-canonical-validation",
                "contractVersion": 1,
                "bytes": validator_bytes.len(),
                "sha256": format!("{:x}", Sha256::digest(validator_bytes)),
            },
        ]);
        let manifest = serde_json::json!({
            "format": "z-pet-authoring-components",
            "version": 1,
            "components": components,
        });
        std::fs::write(
            temp.path().join(MANIFEST_FILE),
            serde_json::to_vec(&manifest).unwrap(),
        )
        .unwrap();
        assert_eq!(fact_at(temp.path()).status, "invalid");

        std::fs::write(
            temp.path().join("zpet-canonical-validate.mjs"),
            validator_bytes,
        )
        .unwrap();
        assert_eq!(fact_at(temp.path()).status, "ready");

        std::fs::write(
            temp.path().join("zpet-canonical-validate.mjs"),
            b"corrupted validator",
        )
        .unwrap();
        assert_eq!(fact_at(temp.path()).status, "invalid");
    }

    #[test]
    fn bundled_component_is_verified_when_the_build_resource_exists() {
        let Some(root) = root() else { return };
        if root.join(MANIFEST_FILE).is_file() {
            let fact = fact_at(&root);
            assert_eq!(fact.status, "ready");
            assert_eq!(fact.version.as_deref(), Some(COMPONENT_VERSION));
        }
    }

    /// The vendored component pin must follow `ops/authoring` lock updates;
    /// stale constants here silently report the component as invalid.
    #[test]
    fn pinned_constants_match_the_authoring_lock_file() {
        let lock: Value = serde_json::from_str(include_str!(
            "../../../ops/authoring/zpet-tool-v2.lock.json"
        ))
        .unwrap();
        assert_eq!(COMPONENT_NAME, lock["name"].as_str().unwrap());
        assert_eq!(
            COMPONENT_VERSION,
            lock["componentVersion"].as_str().unwrap()
        );
        assert_eq!(
            SOURCE_REPOSITORY,
            lock["sourceRepository"].as_str().unwrap()
        );
        assert_eq!(SOURCE_COMMIT, lock["sourceCommit"].as_str().unwrap());
        let locked_files = lock["files"].as_array().unwrap();
        assert_eq!(EXPECTED_FILES.len(), locked_files.len());
        for (relative, expected_hash) in EXPECTED_FILES {
            let entry = locked_files
                .iter()
                .find(|entry| entry["path"].as_str() == Some(relative))
                .unwrap_or_else(|| panic!("{relative} is missing from the lock file"));
            assert_eq!(
                expected_hash,
                entry["sha256"].as_str().unwrap(),
                "{relative} drifted from the lock file"
            );
        }
    }
}
