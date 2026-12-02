//! Bounded skill directory discovery. The registry only walks a source root
//! when that source is enabled; with the default policy the external global
//! roots are never touched at all. Each skill directory keeps its native
//! shape: scripts, absolute paths, unknown frontmatter and dependencies are
//! preserved and reported as diagnostics, never rewritten or stripped.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

use serde_json::{json, Map, Value};
use sha2::{Digest, Sha256};

use super::constants::{
    DETAIL_MAX_CHARS, ENTRY_READ_CAP_BYTES, MAX_SKILLS_PER_SOURCE, SCRIPT_EXTENSIONS,
    SKILL_ENTRY_FILE,
};
use super::frontmatter::{parse_skill_frontmatter, valid_skill_name};

pub(crate) const KIND_BUILTIN: &str = "builtin";
pub(crate) const KIND_IMPORT: &str = "import";
pub(crate) const KIND_GLOBAL: &str = "global";

#[derive(Clone, Debug)]
pub(crate) struct ScannedSkill {
    pub(crate) row: Value,
    pub(crate) name: String,
    pub(crate) diagnostic: String,
    pub(crate) detail: Option<String>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum SourceScanState {
    Ready,
    Empty,
    Unreadable,
}

impl SourceScanState {
    pub(crate) fn as_str(self) -> &'static str {
        match self {
            SourceScanState::Ready => "ready",
            SourceScanState::Empty => "empty",
            SourceScanState::Unreadable => "unreadable",
        }
    }
}

pub(crate) fn scan_timestamp() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}

pub(crate) struct SourceScan {
    pub(crate) state: SourceScanState,
    pub(crate) skills: Vec<ScannedSkill>,
}

/// Reads at most `cap` bytes; returns the bytes, the true file length and
/// whether the read was truncated.
pub(crate) fn read_entry_capped(path: &Path, cap: u64) -> std::io::Result<(Vec<u8>, u64, bool)> {
    use std::io::Read;
    let mut options = std::fs::OpenOptions::new();
    options.read(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.custom_flags(libc::O_NONBLOCK);
    }
    let mut file = options.open(path)?;
    let metadata = file.metadata()?;
    if !metadata.is_file() {
        return Err(std::io::Error::new(
            std::io::ErrorKind::InvalidData,
            "skill-entry-not-file",
        ));
    }
    let mut bytes = Vec::new();
    (&mut file).take(cap + 1).read_to_end(&mut bytes)?;
    let total = file.metadata()?.len().max(bytes.len() as u64);
    bytes.truncate(cap as usize);
    Ok((bytes, total, total > cap))
}

/// Top-level (plus one nested level for common `scripts/` layouts) script
/// markers, bounded to 128 entries per directory so hostile skill folders
/// cannot stall discovery. Informational only.
fn has_script_markers(dir: &Path) -> bool {
    fn directory_has_scripts(dir: &Path, budget: &mut usize) -> bool {
        let Ok(entries) = std::fs::read_dir(dir) else {
            return false;
        };
        let mut subdirectories = Vec::new();
        for entry in entries.flatten() {
            if *budget == 0 {
                return false;
            }
            *budget -= 1;
            let Ok(file_type) = entry.file_type() else {
                continue;
            };
            if file_type.is_dir() {
                if subdirectories.len() < 16 {
                    subdirectories.push(entry.path());
                }
                continue;
            }
            if !file_type.is_file() && !entry.path().is_symlink() {
                continue;
            }
            if let Some(extension) = entry.path().extension().and_then(|ext| ext.to_str()) {
                if SCRIPT_EXTENSIONS.contains(&extension.to_ascii_lowercase().as_str()) {
                    return true;
                }
            }
            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                if let Ok(metadata) = std::fs::metadata(entry.path()) {
                    if metadata.permissions().mode() & 0o111 != 0 {
                        return true;
                    }
                }
            }
        }
        subdirectories
            .into_iter()
            .any(|sub| directory_has_scripts(&sub, budget))
    }

    let mut budget = 128usize;
    directory_has_scripts(dir, &mut budget)
}

fn sanitize_fallback_name(dir_name: &str) -> Option<String> {
    let cleaned: String = dir_name
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || matches!(c, '-' | '_') {
                c
            } else {
                '-'
            }
        })
        .collect();
    let trimmed = cleaned.trim_start_matches('-').to_owned();
    if valid_skill_name(&trimmed) {
        Some(trimmed)
    } else {
        None
    }
}

/// Keeps only `[A-Za-z0-9_-]` for id segments; falls back to `skill`.
pub(crate) fn slugify(value: &str) -> String {
    let cleaned: String = value
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_'))
        .collect();
    if cleaned.is_empty() {
        "skill".to_owned()
    } else {
        cleaned
    }
}

/// Checks `requires` frontmatter entries that look like absolute local
/// paths. Missing ones produce a `missing-dependency` diagnostic; the skill
/// stays importable and the field itself stays preserved verbatim.
fn missing_dependency_detail(unknown: &BTreeMap<String, String>) -> Option<String> {
    let requires = unknown.get("requires")?;
    let missing: Vec<&str> = requires
        .split([',', ' ', ';'])
        .map(str::trim)
        .filter(|entry| {
            let bytes = entry.as_bytes();
            let looks_like_path = entry.starts_with('/')
                || entry.starts_with("\\\\")
                || (bytes.len() > 2 && bytes[1] == b':' && (bytes[2] == b'\\' || bytes[2] == b'/'));
            looks_like_path && !Path::new(entry).exists()
        })
        .take(4)
        .collect();
    if missing.is_empty() {
        None
    } else {
        Some(missing.join(","))
    }
}

pub(crate) fn scan_skill_directory(
    dir: &Path,
    skill_id: &str,
    source_kind: &str,
    source_label: &str,
) -> Option<ScannedSkill> {
    let entry_path = dir.join(SKILL_ENTRY_FILE);
    if !entry_path.is_file() {
        return None;
    }
    let (bytes, total_len, _truncated) =
        read_entry_capped(&entry_path, ENTRY_READ_CAP_BYTES).ok()?;
    let markdown = String::from_utf8_lossy(&bytes).into_owned();
    let parsed = parse_skill_frontmatter(&markdown);
    let dir_name = dir.file_name()?.to_string_lossy().into_owned();
    let name = parsed
        .name
        .clone()
        .or_else(|| sanitize_fallback_name(&dir_name))?;
    let has_scripts = has_script_markers(dir);
    let updated_at = entry_path
        .metadata()
        .and_then(|metadata| metadata.modified())
        .ok()
        .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
        .map(|duration| duration.as_millis() as u64)
        .unwrap_or_default();

    let mut diagnostic = "ready".to_owned();
    let mut detail: Option<String> = None;
    if parsed.name.is_none() || parsed.description.is_none() {
        diagnostic = "invalid-format".to_owned();
        detail = Some("missing-valid-frontmatter".to_owned());
    } else if let Some(missing) = missing_dependency_detail(&parsed.unknown) {
        diagnostic = "missing-dependency".to_owned();
        detail = Some(missing.chars().take(DETAIL_MAX_CHARS).collect());
    }

    let mut hasher = Sha256::new();
    hasher.update(&bytes);
    let fingerprint = format!("{:x}", hasher.finalize());

    let mut unknown_frontmatter = Map::new();
    for (key, value) in &parsed.unknown {
        unknown_frontmatter.insert(key.clone(), Value::String(value.clone()));
    }

    let row = json!({
        "skillId": skill_id,
        "name": name,
        "description": parsed.description.clone().unwrap_or_default(),
        "sourceKind": source_kind,
        "sourceLabel": source_label,
        "directoryPath": dir.to_string_lossy(),
        "fingerprint": fingerprint,
        "entryBytes": total_len,
        "updatedAt": updated_at,
        "hasScripts": has_scripts,
        "unknownFrontmatter": unknown_frontmatter,
    });

    Some(ScannedSkill {
        row,
        name,
        diagnostic,
        detail,
    })
}

/// Scans one source root for immediate subdirectories carrying a SKILL.md.
pub(crate) fn scan_source_root(
    root: &Path,
    id_prefix: &str,
    source_kind: &str,
    source_label: &str,
) -> SourceScan {
    let entries = match std::fs::read_dir(root) {
        Ok(entries) => entries,
        Err(_) => {
            return SourceScan {
                state: SourceScanState::Unreadable,
                skills: Vec::new(),
            };
        }
    };

    let mut candidates: Vec<PathBuf> = entries
        .flatten()
        .filter(|entry| entry.file_type().is_ok_and(|kind| kind.is_dir()))
        .map(|entry| entry.path())
        .collect();
    candidates.sort();
    if candidates.is_empty() {
        return SourceScan {
            state: SourceScanState::Empty,
            skills: Vec::new(),
        };
    }

    let mut skills = Vec::new();
    let mut seen_names: std::collections::HashMap<String, String> =
        std::collections::HashMap::new();
    for dir in candidates.iter().take(MAX_SKILLS_PER_SOURCE) {
        let dir_name = dir
            .file_name()
            .map(|name| name.to_string_lossy().into_owned())
            .unwrap_or_default();
        let skill_id = format!("{}/{}", id_prefix, slugify(&dir_name));
        let Some(mut scanned) = scan_skill_directory(dir, &skill_id, source_kind, source_label)
        else {
            continue;
        };
        // Same-name skills inside one source: the first (sorted) wins, later
        // ones are listed with a name-conflict diagnostic and stay inert.
        match seen_names.get(&scanned.name) {
            Some(winner_id) => {
                if winner_id != &skill_id {
                    scanned.diagnostic = "name-conflict".to_owned();
                    scanned.detail = Some(winner_id.clone());
                }
            }
            None => {
                seen_names.insert(scanned.name.clone(), skill_id);
            }
        }
        skills.push(scanned);
    }

    let state = if skills.is_empty() {
        SourceScanState::Empty
    } else {
        SourceScanState::Ready
    };
    SourceScan { state, skills }
}

pub(crate) fn source_status(
    source_id: &str,
    label: &str,
    kind: &str,
    path: &str,
    enabled: bool,
    state: &str,
) -> Value {
    json!({
        "sourceId": source_id,
        "label": label,
        "kind": kind,
        "path": path,
        "enabled": enabled,
        "state": state,
    })
}

/// Cross-source name conflict resolution over rows already ordered by
/// precedence (builtin first, then import, then global): the first row per
/// name keeps `ready`; later same-name rows degrade to `name-conflict`.
pub(crate) fn apply_name_conflicts(skills: &mut [ScannedSkill]) {
    let mut winners: std::collections::HashMap<String, String> = std::collections::HashMap::new();
    for scanned in skills.iter_mut() {
        if scanned.diagnostic != "ready" {
            continue;
        }
        let skill_id = scanned.row["skillId"]
            .as_str()
            .unwrap_or_default()
            .to_owned();
        match winners.get(&scanned.name) {
            Some(winner) => {
                if *winner != skill_id {
                    scanned.diagnostic = "name-conflict".to_owned();
                    scanned.detail = Some(winner.clone());
                }
            }
            None => {
                winners.insert(scanned.name.clone(), skill_id);
            }
        }
    }
}
