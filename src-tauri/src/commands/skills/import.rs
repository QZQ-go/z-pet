//! Native skill import: copy or symlink semantics (ZP-2026-0082 Phase 2).
//!
//! Copy takes an independent bounded snapshot of the source directory;
//! symlink keeps following the origin so later edits flow in on the next
//! scan. Both keep the native directory shape — scripts, absolute paths,
//! unknown frontmatter and dependencies are preserved verbatim, never
//! rewritten, stripped or rejected for being executable.

use std::path::Path;

use serde_json::{json, Value};

use super::constants::IMPORT_DIRECTORY;
use super::discovery::slugify;
use super::frontmatter::parse_skill_frontmatter;
use super::state::{ImportRecord, SkillsState};

const IMPORT_MAX_TOTAL_BYTES: u64 = 512 * 1024 * 1024;
const IMPORT_MAX_FILES: usize = 4096;
const IMPORT_MAX_DEPTH: usize = 24;

fn now_ms() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}

/// Recursively copies a directory into `destination` with hard bounds on
/// total bytes, file count and depth. Symlinked files resolve to their
/// content (a copy is a snapshot); symlinked directories recurse the same
/// way with the depth cap guarding loops.
fn copy_directory_bounded(source: &Path, destination: &Path) -> Result<(), String> {
    struct Budget {
        bytes: u64,
        files: usize,
    }
    fn walk(
        source: &Path,
        destination: &Path,
        depth: usize,
        budget: &mut Budget,
    ) -> Result<(), String> {
        if depth > IMPORT_MAX_DEPTH {
            return Err("import-too-deep".to_owned());
        }
        std::fs::create_dir_all(destination).map_err(|_| "import-copy-failed".to_owned())?;
        let entries = std::fs::read_dir(source).map_err(|_| "import-copy-failed".to_owned())?;
        for entry in entries.flatten() {
            let from = entry.path();
            let to = destination.join(entry.file_name());
            // Symlinks resolve through `metadata`/`File::open`; the walker
            // follows them intentionally (snapshot semantics) with the depth
            // cap guarding against link cycles.
            let metadata = std::fs::metadata(&from).map_err(|_| "import-copy-failed".to_owned())?;
            if metadata.is_dir() {
                walk(&from, &to, depth + 1, budget)?;
                continue;
            }
            if !metadata.is_file() {
                continue;
            }
            if budget.files >= IMPORT_MAX_FILES {
                return Err("import-too-many-files".to_owned());
            }
            if budget.bytes + metadata.len() > IMPORT_MAX_TOTAL_BYTES {
                return Err("import-too-large".to_owned());
            }
            std::fs::copy(&from, &to).map_err(|_| "import-copy-failed".to_owned())?;
            budget.files += 1;
            budget.bytes += metadata.len();
        }
        Ok(())
    }

    let mut budget = Budget { bytes: 0, files: 0 };
    walk(source, destination, 0, &mut budget)
}

fn create_directory_symlink(origin: &Path, link: &Path) -> Result<(), String> {
    #[cfg(unix)]
    {
        std::os::unix::fs::symlink(origin, link).map_err(|_| "symlink-unavailable".to_owned())
    }
    #[cfg(windows)]
    {
        std::os::windows::fs::symlink_dir(origin, link)
            .map_err(|_| "symlink-unavailable".to_owned())
    }
}

fn is_within_base(path: &Path, base: &Path) -> bool {
    path.strip_prefix(base).is_ok()
}

/// Imports a native skill directory. `origin` must be an absolute existing
/// directory carrying a `SKILL.md`; scripts, unknown fields and absolute
/// paths inside are preserved as-is. Returns the import record.
pub(crate) fn import_skill_directory(
    state: &mut SkillsState,
    registry_root: &Path,
    origin: &Path,
    mode: &str,
) -> Result<ImportRecord, String> {
    state.ensure_writable().map_err(|error| error.to_string())?;
    if !matches!(mode, "copy" | "symlink") {
        return Err("invalid-import-mode".to_owned());
    }
    let origin_text = origin.to_string_lossy();
    if origin_text.is_empty()
        || origin_text.len() > 1024
        || origin_text.contains('\0')
        || !origin.is_absolute()
    {
        return Err("invalid-import-path".to_owned());
    }
    if !origin.is_dir() {
        return Err("import-source-not-found".to_owned());
    }
    if !origin.join("SKILL.md").is_file() {
        return Err("not-a-skill-directory".to_owned());
    }
    if is_within_base(origin, &registry_root.join(IMPORT_DIRECTORY)) {
        return Err("import-source-already-managed".to_owned());
    }

    let slug = slugify(
        &origin
            .file_name()
            .map(|name| name.to_string_lossy().into_owned())
            .unwrap_or_default(),
    );
    // Deduplicate slugs: importing another copy of the same directory name
    // appends a counter instead of overwriting the existing snapshot.
    let mut unique_slug = slug.clone();
    let mut attempt = 2;
    let import_root = registry_root.join(IMPORT_DIRECTORY);
    while state
        .imports
        .iter()
        .any(|record| record.skill_id == format!("import/{unique_slug}"))
    {
        unique_slug = format!("{}-{}", slug, attempt);
        attempt += 1;
        if attempt > 99 {
            return Err("import-slug-exhausted".to_owned());
        }
    }
    let skill_id = format!("import/{unique_slug}");
    let destination = import_root.join(&unique_slug);

    let mut directory = std::fs::DirBuilder::new();
    directory.recursive(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::DirBuilderExt;
        directory.mode(0o700);
    }
    directory
        .create(&import_root)
        .map_err(|_| "import-copy-failed".to_owned())?;
    if destination.exists() {
        // Orphaned directory without a record: replace it.
        remove_import_path(&destination).map_err(|_| "import-copy-failed".to_owned())?;
    }
    match mode {
        "copy" => copy_directory_bounded(origin, &destination)?,
        _ => create_directory_symlink(origin, &destination)?,
    }

    let name = read_skill_name(origin).unwrap_or_else(|| unique_slug.clone());
    let record = ImportRecord {
        skill_id,
        name,
        origin_path: origin_text.into_owned(),
        mode: mode.to_owned(),
        imported_at: now_ms(),
    };
    state.imports.push(record.clone());
    Ok(record)
}

fn read_skill_name(origin: &Path) -> Option<String> {
    let bytes = std::fs::read(origin.join("SKILL.md")).ok()?;
    let markdown = String::from_utf8_lossy(&bytes);
    let parsed = parse_skill_frontmatter(&markdown);
    parsed.name
}

/// Removes an imported skill. For copies this deletes the snapshot; for
/// symlinks only the link is removed — the origin directory is never
/// touched.
pub(crate) fn remove_import(
    state: &mut SkillsState,
    registry_root: &Path,
    skill_id: &str,
) -> Result<(), String> {
    state.ensure_writable().map_err(|error| error.to_string())?;
    let Some(record) = state
        .imports
        .iter()
        .find(|record| record.skill_id == skill_id)
        .cloned()
    else {
        return Err("skill-not-found".to_owned());
    };
    let import_root = registry_root.join(IMPORT_DIRECTORY);
    let destination = import_root.join(
        record
            .skill_id
            .strip_prefix("import/")
            .unwrap_or(&record.skill_id),
    );
    if !is_within_base(&destination, &import_root) || destination == import_root {
        return Err("invalid-skill-id".to_owned());
    }
    remove_import_path(&destination)?;
    state.imports.retain(|record| record.skill_id != skill_id);
    // Bindings for a removed import no longer resolve; drop them everywhere.
    for entries in state.bindings.values_mut() {
        entries.retain(|entry| entry.skill_id != skill_id);
    }
    state.bindings.retain(|_suite, entries| !entries.is_empty());
    Ok(())
}

fn remove_import_path(destination: &Path) -> Result<(), String> {
    if destination.is_symlink() {
        // Remove the link only. On Windows a directory symlink needs
        // remove_dir; on Unix unlink handles both file and directory links.
        #[cfg(unix)]
        {
            std::fs::remove_file(destination).map_err(|_| "import-remove-failed".to_owned())
        }
        #[cfg(windows)]
        {
            if destination.is_dir() {
                std::fs::remove_dir(destination).map_err(|_| "import-remove-failed".to_owned())
            } else {
                std::fs::remove_file(destination).map_err(|_| "import-remove-failed".to_owned())
            }
        }
    } else if destination.is_dir() {
        std::fs::remove_dir_all(destination).map_err(|_| "import-remove-failed".to_owned())
    } else {
        Ok(())
    }
}

pub(crate) fn import_record_value(record: &ImportRecord) -> Value {
    json!({
        "skillId": record.skill_id,
        "name": record.name,
        "originPath": record.origin_path,
        "mode": record.mode,
        "importedAt": record.imported_at,
    })
}
