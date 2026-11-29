//! Assistant Agent Skill registry facade (ZP-2026-0081).
//!
//! Native owns discovery, persistence and the send-boundary chat snapshot.
//! The default policy keeps every external global skill directory unscanned;
//! imported skills keep their native directories (copy or symlink) and the
//! builtin bundled skills stay available regardless of the external policy.

mod constants;
mod discovery;
mod frontmatter;
pub(crate) mod import;
pub(crate) mod state;

use std::path::{Component, Path, PathBuf};

use serde_json::{json, Map, Value};
use sha2::{Digest, Sha256};
use tauri::{Manager, WebviewWindow};

use super::policy;
use constants::*;
use discovery::{ScannedSkill, SourceScanState, KIND_BUILTIN, KIND_GLOBAL, KIND_IMPORT};
use state::{registry_lock, SkillsState};

const MAX_ARRAY_ITEMS: usize = 128;

#[derive(Clone)]
pub(crate) struct SkillsEnv {
    pub(crate) root: PathBuf,
    pub(crate) builtin_root: Option<PathBuf>,
    pub(crate) global_roots: Vec<(String, PathBuf)>,
}

impl SkillsEnv {
    pub(crate) fn from_app(app_handle: &tauri::AppHandle) -> Result<Self, String> {
        // 用户导入的 Skill 与注册表是用户拥有的 canonical data
        // （`<profile>/data/skills`，ZP-2026-0181）；内置与全局来源仍分别来自
        // 随包资源和用户目录。
        let root = crate::profile::Profile::detect()
            .map_err(|_| "skills-data-dir-unavailable".to_string())?
            .skills_root();
        // Tauri's debug resource mirror is incremental: removing a bundled
        // skill from `resources/skills` does not remove its old copy under
        // `target/debug/skills`. Read the checkout directly in debug builds
        // so deleted entries cannot remain visible until a clean build.
        let builtin_root = if cfg!(debug_assertions) {
            let source_root = Path::new(env!("CARGO_MANIFEST_DIR"))
                .join("resources")
                .join(SKILLS_DIRECTORY);
            if source_root.is_dir() {
                Some(source_root)
            } else {
                app_handle
                    .path()
                    .resource_dir()
                    .ok()
                    .map(|dir| dir.join(SKILLS_DIRECTORY))
            }
        } else {
            app_handle
                .path()
                .resource_dir()
                .ok()
                .map(|dir| dir.join(SKILLS_DIRECTORY))
        };
        let home = app_handle
            .path()
            .home_dir()
            .map_err(|_| "skills-home-dir-unavailable".to_string())?;
        let global_roots = GLOBAL_SOURCE_ECOSYSTEMS
            .iter()
            .map(|eco| (eco.to_string(), home.join(format!(".{}/skills", eco))))
            .collect();
        Ok(Self {
            root,
            builtin_root,
            global_roots,
        })
    }
}

fn builtin_scan(env: &SkillsEnv) -> (Value, Vec<ScannedSkill>) {
    match &env.builtin_root {
        Some(root) => {
            let scan = discovery::scan_source_root(root, "builtin", KIND_BUILTIN, "builtin");
            let status = discovery::source_status(
                "builtin",
                "builtin",
                KIND_BUILTIN,
                "",
                true,
                scan.state.as_str(),
            );
            (status, scan.skills)
        }
        None => (
            discovery::source_status("builtin", "builtin", KIND_BUILTIN, "", true, "empty"),
            Vec::new(),
        ),
    }
}

fn import_scans(state: &SkillsState, env: &SkillsEnv) -> (Vec<Value>, Vec<ScannedSkill>) {
    let mut statuses = Vec::new();
    let mut skills = Vec::new();
    for record in &state.imports {
        let dir = env
            .root
            .join(IMPORT_DIRECTORY)
            .join(import_dir_name(record));
        let (scan_state, skill) = if dir.is_dir() {
            match discovery::scan_skill_directory(&dir, &record.skill_id, KIND_IMPORT, "import") {
                Some(skill) => (SourceScanState::Ready, Some(skill)),
                None => (SourceScanState::Empty, None),
            }
        } else {
            (SourceScanState::Unreadable, None)
        };
        statuses.push(discovery::source_status(
            &format!("import:{}", record.skill_id),
            &record.name,
            KIND_IMPORT,
            &record.origin_path,
            true,
            scan_state.as_str(),
        ));
        if let Some(skill) = skill {
            skills.push(skill);
        }
    }
    (statuses, skills)
}

fn import_dir_name(record: &state::ImportRecord) -> String {
    record
        .skill_id
        .strip_prefix("import/")
        .unwrap_or(&record.skill_id)
        .to_owned()
}

/// Snapshot never rescans external global roots. It reads the persisted
/// discovery cache for them; builtin and import sources are bounded live
/// reads so symlinked imports keep following their origin.
fn assemble_snapshot(env: &SkillsEnv, state: &SkillsState, suite_id: Option<&str>) -> Value {
    let (builtin_status, mut skills) = builtin_scan(env);
    let (import_status_rows, import_skills) = import_scans(state, env);
    skills.extend(import_skills);

    let mut sources = vec![builtin_status];
    sources.extend(import_status_rows);
    if state.policy.external_discovery {
        sources.extend(state.discovery.global_sources.iter().cloned());
        skills.extend(
            state
                .discovery
                .global_rows
                .iter()
                .filter_map(cached_global_skill),
        );
    } else {
        for (eco, root) in &env.global_roots {
            sources.push(discovery::source_status(
                &format!("global:{}", eco),
                eco,
                KIND_GLOBAL,
                &root.to_string_lossy(),
                false,
                // Disabled sources are never scanned; the paused state is
                // reported without rewriting the persisted cache.
                "disabled",
            ));
        }
    }

    // Precedence for name conflicts: builtin first, imports next, cached
    // global rows last.
    skills.sort_by_key(|skill| match skill.row["sourceKind"].as_str() {
        Some(KIND_BUILTIN) => 0,
        Some(KIND_IMPORT) => 1,
        _ => 2,
    });
    discovery::apply_name_conflicts(&mut skills);

    let _ = suite_id;

    let skill_rows: Vec<Value> = skills
        .iter()
        .map(|skill| {
            let mut row = Map::new();
            row.insert("descriptor".to_owned(), skill.row.clone());
            row.insert(
                "diagnostic".to_owned(),
                Value::String(skill.diagnostic.clone()),
            );
            if let Some(detail) = &skill.detail {
                row.insert(
                    "detail".to_owned(),
                    Value::String(detail.chars().take(DETAIL_MAX_CHARS).collect::<String>()),
                );
            }
            Value::Object(row)
        })
        .collect();

    json!({
        "format": REGISTRY_FORMAT,
        "version": REGISTRY_VERSION,
        "policy": { "externalDiscovery": state.policy.external_discovery },
        "sources": sources,
        "skills": skill_rows,
        "imports": state.imports.iter().map(import::import_record_value).collect::<Vec<_>>(),
        "scannedAt": state.discovery.scanned_at,
        "storageDiagnostic": state.storage_diagnostic,
    })
}

fn cached_global_skill(row: &Value) -> Option<ScannedSkill> {
    let descriptor = row.get("descriptor")?;
    let name = descriptor["name"].as_str()?.to_owned();
    Some(ScannedSkill {
        row: descriptor.clone(),
        name,
        diagnostic: row["diagnostic"].as_str().unwrap_or("ready").to_owned(),
        detail: row["detail"].as_str().map(str::to_owned),
    })
}

/// Rescans builtin, imports and — when the policy is on — every known
/// external global root, then persists the cache. Rescanning never touches
/// global roots while the policy is off.
pub(crate) fn refresh_locked(env: &SkillsEnv, state: &mut SkillsState) {
    state.discovery.scanned_at = discovery::scan_timestamp();
    if state.policy.external_discovery {
        let mut rows = Vec::new();
        let mut sources = Vec::new();
        for (eco, root) in &env.global_roots {
            let scan =
                discovery::scan_source_root(root, &format!("global:{}", eco), KIND_GLOBAL, eco);
            sources.push(discovery::source_status(
                &format!("global:{}", eco),
                eco,
                KIND_GLOBAL,
                &root.to_string_lossy(),
                true,
                scan.state.as_str(),
            ));
            rows.extend(scan.skills.into_iter().map(|skill| {
                json!({
                    "descriptor": skill.row,
                    "diagnostic": skill.diagnostic,
                    "detail": skill.detail,
                })
            }));
        }
        state.discovery.global_rows = rows;
        state.discovery.global_sources = sources;
    } else {
        state.discovery.global_rows = Vec::new();
        state.discovery.global_sources = Vec::new();
    }
}

fn valid_suite_id(suite_id: &str) -> bool {
    !suite_id.is_empty()
        && suite_id.len() <= 160
        && suite_id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.'))
}

pub(crate) fn valid_skill_id(skill_id: &str) -> bool {
    !skill_id.is_empty()
        && skill_id.len() <= 192
        && skill_id.starts_with(|c: char| c.is_ascii_alphanumeric())
        && skill_id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '/' | ':' | '-' | '_'))
}

fn load_state(env: &SkillsEnv) -> SkillsState {
    SkillsState::load(&env.root)
}

fn save_state(state: &SkillsState, root: &std::path::Path) -> Result<(), String> {
    state.save(root).map_err(|error| {
        state
            .storage_diagnostic
            .clone()
            .unwrap_or_else(|| format!("skills-state-write-failed:{}", error.kind()))
    })
}

#[tauri::command]
pub(crate) fn skills_registry_snapshot(
    window: WebviewWindow,
    suite_id: Option<String>,
) -> Result<Value, String> {
    policy::require_window_label(
        &window,
        &["pet-console", "pet-chat"],
        "skills_registry_snapshot",
    )?;
    let app_handle = window.app_handle().clone();
    let env = SkillsEnv::from_app(&app_handle)?;
    let suite_id = suite_id.filter(|id| valid_suite_id(id));
    let _guard = registry_lock()
        .lock()
        .map_err(|_| "skills-locked".to_string())?;
    let state = load_state(&env);
    Ok(assemble_snapshot(&env, &state, suite_id.as_deref()))
}

#[tauri::command]
pub(crate) fn skills_refresh(window: WebviewWindow) -> Result<Value, String> {
    policy::require_window_label(&window, &["pet-console", "pet-chat"], "skills_refresh")?;
    let app_handle = window.app_handle().clone();
    let env = SkillsEnv::from_app(&app_handle)?;
    let _guard = registry_lock()
        .lock()
        .map_err(|_| "skills-locked".to_string())?;
    let mut state = load_state(&env);
    state.ensure_writable().map_err(|error| error.to_string())?;
    refresh_locked(&env, &mut state);
    save_state(&state, &env.root)?;
    Ok(assemble_snapshot(&env, &state, None))
}

#[tauri::command]
pub(crate) fn skills_set_external_discovery(
    window: WebviewWindow,
    enabled: bool,
) -> Result<Value, String> {
    policy::require_window_label(
        &window,
        &["pet-console", "pet-chat"],
        "skills_set_external_discovery",
    )?;
    let app_handle = window.app_handle().clone();
    let env = SkillsEnv::from_app(&app_handle)?;
    let _guard = registry_lock()
        .lock()
        .map_err(|_| "skills-locked".to_string())?;
    let mut state = load_state(&env);
    state.ensure_writable().map_err(|error| error.to_string())?;
    state.policy.external_discovery = enabled;
    refresh_locked(&env, &mut state);
    save_state(&state, &env.root)?;
    Ok(json!({ "ok": true, "code": "ok", "externalDiscovery": enabled }))
}

/// Send-boundary snapshot for the chat responder: ready skill metadata plus a
/// bounded body capture for one-turn `$name` requests. The prompt receives
/// short metadata; the bounded body remains available for explicit selection
/// without granting any permissions.
fn build_chat_snapshot(env: &SkillsEnv, state: &SkillsState, suite_id: Option<&str>) -> Value {
    let snapshot = assemble_snapshot(env, state, suite_id);

    let mut rows = Vec::new();
    let mut total_body = 0usize;
    for skill in snapshot["skills"].as_array().cloned().unwrap_or_default() {
        if rows.len() >= CHAT_SNAPSHOT_MAX_SKILLS {
            break;
        }
        let descriptor = &skill["descriptor"];
        let skill_id = descriptor["skillId"]
            .as_str()
            .unwrap_or_default()
            .to_owned();
        if skill["diagnostic"].as_str() != Some("ready") {
            continue;
        }
        let directory = descriptor["directoryPath"].as_str().unwrap_or_default();
        let entry_path = std::path::Path::new(directory).join(SKILL_ENTRY_FILE);
        let (body, truncated) =
            match discovery::read_entry_capped(&entry_path, CHAT_BODY_MAX_BYTES as u64) {
                Ok((bytes, _total, read_truncated)) => {
                    let markdown = String::from_utf8_lossy(&bytes).into_owned();
                    let stripped = frontmatter::strip_frontmatter_body(&markdown);
                    let budget = CHAT_TOTAL_BODY_BYTES.saturating_sub(total_body);
                    let body = truncate_utf8(stripped, budget);
                    let truncated = read_truncated || body.len() < stripped.len();
                    total_body += body.len();
                    (body, truncated)
                }
                Err(_) => (String::new(), true),
            };
        rows.push(json!({
            "skillId": skill_id,
            "name": descriptor["name"],
            "description": descriptor["description"],
            "sourceKind": descriptor["sourceKind"],
            "fingerprint": descriptor["fingerprint"],
            "body": body,
            "bodyTruncated": truncated,
        }));
    }

    json!({
        "format": "z-pet-skills-chat-snapshot",
        "version": 1,
        "skills": rows,
    })
}

#[tauri::command]
pub(crate) fn skills_chat_snapshot(
    window: WebviewWindow,
    suite_id: Option<String>,
) -> Result<Value, String> {
    policy::require_window_label(
        &window,
        &["pet-chat", "pet-quick-input"],
        "skills_chat_snapshot",
    )?;
    let app_handle = window.app_handle().clone();
    let env = SkillsEnv::from_app(&app_handle)?;
    let suite_id = suite_id.filter(|id| valid_suite_id(id));
    let _guard = registry_lock()
        .lock()
        .map_err(|_| "skills-locked".to_string())?;
    let state = load_state(&env);
    Ok(build_chat_snapshot(&env, &state, suite_id.as_deref()))
}

#[tauri::command]
pub(crate) fn skills_import(
    window: WebviewWindow,
    path: String,
    mode: String,
) -> Result<Value, String> {
    policy::require_window_label(&window, &["pet-console"], "skills_import")?;
    policy::require_selected_path(&window, std::path::Path::new(&path))?;
    let app_handle = window.app_handle().clone();
    if path.trim().is_empty() || path.len() > 1024 || path.contains('\0') {
        return Err("invalid-import-path".to_string());
    }
    let env = SkillsEnv::from_app(&app_handle)?;
    let _guard = registry_lock()
        .lock()
        .map_err(|_| "skills-locked".to_string())?;
    let mut state = load_state(&env);
    state.ensure_writable().map_err(|error| error.to_string())?;
    let record =
        import::import_skill_directory(&mut state, &env.root, std::path::Path::new(&path), &mode)?;
    save_state(&state, &env.root)?;
    Ok(json!({
        "ok": true,
        "code": "ok",
        "skillId": record.skill_id,
        "name": record.name,
        "mode": record.mode,
        "originPath": record.origin_path,
    }))
}

#[tauri::command]
pub(crate) fn skills_remove_import(
    window: WebviewWindow,
    skill_id: String,
) -> Result<Value, String> {
    policy::require_window_label(&window, &["pet-console"], "skills_remove_import")?;
    let app_handle = window.app_handle().clone();
    if skill_id.is_empty() || skill_id.len() > 192 {
        return Err("invalid-skill-id".to_string());
    }
    let env = SkillsEnv::from_app(&app_handle)?;
    let _guard = registry_lock()
        .lock()
        .map_err(|_| "skills-locked".to_string())?;
    let mut state = load_state(&env);
    state.ensure_writable().map_err(|error| error.to_string())?;
    import::remove_import(&mut state, &env.root, &skill_id)?;
    save_state(&state, &env.root)?;
    Ok(json!({ "ok": true, "code": "ok", "skillId": skill_id }))
}

fn truncate_utf8(value: &str, max_bytes: usize) -> String {
    if value.len() <= max_bytes {
        return value.to_owned();
    }
    let mut end = max_bytes;
    while end > 0 && !value.is_char_boundary(end) {
        end -= 1;
    }
    value[..end].to_owned()
}

fn reference_path(path: &str) -> Result<&Path, &'static str> {
    if path.is_empty()
        || path.len() > 4096
        || path.contains('\0')
        || path.contains('\\')
        || path.contains(':')
        || path.chars().any(char::is_control)
    {
        return Err("invalid-reference-path");
    }
    let relative = Path::new(path);
    if relative.is_absolute() {
        return Err("invalid-reference-path");
    }
    let mut components = relative.components();
    if !matches!(
        components.next(),
        Some(Component::Normal(component)) if component == std::ffi::OsStr::new("references")
    ) {
        return Err("invalid-reference-path");
    }
    if components.clone().next().is_none()
        || components.any(|component| !matches!(component, Component::Normal(_)))
        || path
            .split('/')
            .any(|component| matches!(component, "" | "." | ".."))
    {
        return Err("invalid-reference-path");
    }
    if !matches!(
        relative.extension().and_then(|extension| extension.to_str()),
        Some(extension) if matches!(extension.to_ascii_lowercase().as_str(), "md" | "markdown" | "txt")
    ) {
        return Err("unsupported-file-type");
    }
    Ok(relative)
}

fn reference_error(code: &'static str) -> &'static str {
    match code {
        "not-found" => "reference-not-found",
        "content-too-large" => "reference-too-large",
        "resource-changed" => "reference-changed",
        "symlink-or-invalid-directory" | "hard-link-not-supported" => "reference-out-of-scope",
        "unsupported-file-type" => "unsupported-file-type",
        _ => "reference-unavailable",
    }
}

/// Read one registered Skill reference without exposing a general filesystem
/// path. The source entry fingerprint is checked on every call; the resource
/// hash is checked by continuation calls to prevent mixed revisions.
pub(crate) fn project_skill_read_reference(
    env: &SkillsEnv,
    suite_id: Option<&str>,
    skill_id: &str,
    path: &str,
    offset: usize,
    limit: usize,
    expected_hash: Option<&str>,
) -> Value {
    let fail = |code: &str| json!({ "ok": false, "code": code });
    if offset == 0 || limit == 0 {
        return fail("invalid-arguments");
    }
    if offset > 1 && expected_hash.is_none() {
        return fail("expected-hash-required");
    }
    if let Some(hash) = expected_hash {
        if hash.len() != 64
            || !hash
                .chars()
                .all(|character| character.is_ascii_digit() || matches!(character, 'a'..='f'))
        {
            return fail("invalid-arguments");
        }
    }
    let relative = match reference_path(path) {
        Ok(relative) => relative,
        Err(code) => return fail(code),
    };
    let state = load_state(env);
    let snapshot = assemble_snapshot(env, &state, suite_id);
    let Some(skill) = snapshot["skills"].as_array().and_then(|skills| {
        skills
            .iter()
            .find(|skill| skill["descriptor"]["skillId"].as_str() == Some(skill_id))
    }) else {
        return fail("skill-not-found");
    };
    if skill["diagnostic"] != "ready" {
        return fail("skill-not-ready");
    }
    let descriptor = &skill["descriptor"];
    let directory = descriptor["directoryPath"].as_str().unwrap_or_default();
    let skill_root = match std::fs::canonicalize(directory) {
        Ok(root) if root.is_dir() => root,
        _ => return fail("skill-unavailable"),
    };
    let entry_resource = match super::assistant::PinnedTextResource::prepare(
        &skill_root,
        Path::new(SKILL_ENTRY_FILE),
    ) {
        Ok(resource) => resource,
        Err(_) => return fail("skill-unavailable"),
    };
    let entry_bytes = match entry_resource.read(ENTRY_READ_CAP_BYTES) {
        Ok(bytes) => bytes,
        Err(_) => return fail("skill-unavailable"),
    };
    let entry_fingerprint = format!("{:x}", Sha256::digest(&entry_bytes));
    if descriptor["fingerprint"].as_str() != Some(entry_fingerprint.as_str()) {
        return fail("skill-changed");
    }
    let reference_resource =
        match super::assistant::PinnedTextResource::prepare(&skill_root, relative) {
            Ok(resource) => resource,
            Err(code) => return fail(reference_error(code)),
        };
    let bytes = match reference_resource.read(REFERENCE_READ_CAP_BYTES) {
        Ok(bytes) => bytes,
        Err(code) => return fail(reference_error(code)),
    };
    if std::fs::canonicalize(directory).ok().as_ref() != Some(&skill_root) {
        return fail("skill-changed");
    }
    match entry_resource.read(ENTRY_READ_CAP_BYTES) {
        Ok(bytes) if format!("{:x}", Sha256::digest(&bytes)) == entry_fingerprint => {}
        _ => return fail("skill-changed"),
    };
    let hash = format!("{:x}", Sha256::digest(&bytes));
    if expected_hash.is_some_and(|expected| expected != hash) {
        return fail("reference-changed");
    }
    let text = match String::from_utf8(bytes) {
        Ok(text) if !text.contains('\0') => text,
        _ => return fail("not-utf8-text"),
    };
    if text
        .chars()
        .any(|character| character.is_ascii_control() && !matches!(character, '\t' | '\n' | '\r'))
    {
        return fail("reference-invalid-content");
    }
    let lines: Vec<&str> = text.split_inclusive('\n').collect();
    if offset > lines.len() + 1 {
        return fail("offset-out-of-range");
    }
    if lines
        .iter()
        .skip(offset - 1)
        .take(limit)
        .any(|line| line.len() > APP_TOOL_BODY_MAX_BYTES)
    {
        return fail("line-too-large");
    }
    let mut content = String::new();
    let mut count = 0usize;
    for line in lines.iter().skip(offset - 1).take(limit) {
        if content.len() + line.len() > APP_TOOL_BODY_MAX_BYTES {
            if count == 0 {
                return fail("line-too-large");
            }
            break;
        }
        content.push_str(line);
        count += 1;
    }
    let truncated = offset - 1 + count < lines.len();
    json!({
        "ok": true,
        "code": "ok",
        "skillId": skill_id,
        "path": path,
        "fingerprint": entry_fingerprint,
        "hash": hash,
        "content": content,
        "totalLines": lines.len(),
        "nextOffset": if truncated { json!(offset + count) } else { Value::Null },
        "truncated": truncated,
    })
}

/// Native-only lookup for the managed skill execution tool (ZP-2026-0158 B):
/// resolves a visible, ready skill to its canonical directory and registry
/// fingerprint. The directory stays inside native execution; it never enters
/// a model-facing result.
pub(crate) fn authoring_skill_directory(
    env: &SkillsEnv,
    suite_id: Option<&str>,
    skill_id: &str,
) -> Result<(PathBuf, String), &'static str> {
    let state = load_state(env);
    let snapshot = assemble_snapshot(env, &state, suite_id);
    let row = snapshot["skills"].as_array().and_then(|skills| {
        skills
            .iter()
            .find(|skill| skill["descriptor"]["skillId"].as_str() == Some(skill_id))
    });
    let Some(row) = row else {
        return Err("skill-not-found");
    };
    if row["diagnostic"].as_str() != Some("ready") {
        return Err("skill-not-ready");
    }
    let descriptor = &row["descriptor"];
    let Some(fingerprint) = descriptor["fingerprint"].as_str() else {
        return Err("skill-not-ready");
    };
    let directory = descriptor["directoryPath"].as_str().unwrap_or_default();
    let root = std::fs::canonicalize(directory).map_err(|_| "skill-unavailable")?;
    if !root.is_dir() {
        return Err("skill-unavailable");
    }
    Ok((root, fingerprint.to_owned()))
}

/// Read-only readiness row for the assistant `authoring_check` app tool
/// (ZP-2026-0158 A): the authoring skill must be discovered in the current
/// visible snapshot; the fingerprint doubles as the frozen revision handoff.
/// No directory path or body text enters the result.
pub(crate) fn project_authoring_skill_readiness(
    env: &SkillsEnv,
    suite_id: Option<&str>,
    skill_id: &str,
) -> Value {
    let state = load_state(env);
    let snapshot = assemble_snapshot(env, &state, suite_id);
    let skill = snapshot["skills"].as_array().and_then(|skills| {
        skills
            .iter()
            .find(|skill| skill["descriptor"]["skillId"].as_str() == Some(skill_id))
    });
    let fingerprint = skill
        .map(|skill| skill["descriptor"]["fingerprint"].clone())
        .filter(|fingerprint| fingerprint.is_string())
        .unwrap_or(Value::Null);
    let status = match skill {
        None => "missing",
        Some(skill) if skill["diagnostic"] == "ready" && !fingerprint.is_null() => "ready",
        Some(_) => "not-ready",
    };
    // The revision is only pinned for a ready skill; other states never
    // advertise a fingerprint.
    let fingerprint = if status == "ready" {
        fingerprint
    } else {
        Value::Null
    };
    json!({
        "phase": "skill",
        "status": status,
        "skillId": skill_id,
        "fingerprint": fingerprint,
    })
}

/// Read-only projection for the assistant `skills_list` app tool: the
/// registry snapshot minus bulky fields (paths stay out of model results;
/// the console UI remains the place that shows them).
pub(crate) fn project_skill_list(env: &SkillsEnv, suite_id: Option<&str>) -> Value {
    let state = load_state(env);
    let snapshot = assemble_snapshot(env, &state, suite_id);
    let skills: Vec<Value> = snapshot["skills"]
        .as_array()
        .map(|skills| {
            skills
                .iter()
                .take(MAX_ARRAY_ITEMS)
                .map(|skill| {
                    let descriptor = &skill["descriptor"];
                    let skill_id = descriptor["skillId"].as_str().unwrap_or_default();
                    json!({
                        "skillId": skill_id,
                        "name": descriptor["name"],
                        "description": descriptor["description"],
                        "sourceKind": descriptor["sourceKind"],
                        "diagnostic": skill["diagnostic"],
                        "hasScripts": descriptor["hasScripts"],
                    })
                })
                .collect()
        })
        .unwrap_or_default();
    json!({
        "ok": true,
        "code": "ok",
        "externalDiscovery": state.policy.external_discovery,
        "skills": skills,
        "sources": snapshot["sources"],
    })
}

/// Read-only projection for the assistant `skills_load` app tool. The tool
/// resolves only skills present in the current visible snapshot, then checks
/// registry readiness before reading the bounded, frontmatter-stripped
/// SKILL.md body. Directory-path fields, extra files and unknown frontmatter
/// stay out of this result.
pub(crate) fn project_skill_load(env: &SkillsEnv, suite_id: Option<&str>, skill_id: &str) -> Value {
    let fail = |code: &str| json!({ "ok": false, "code": code });
    let state = load_state(env);
    let snapshot = assemble_snapshot(env, &state, suite_id);
    let Some(skill) = snapshot["skills"].as_array().and_then(|skills| {
        skills
            .iter()
            .find(|skill| skill["descriptor"]["skillId"].as_str() == Some(skill_id))
    }) else {
        return fail("skill-not-found");
    };

    let diagnostic = skill["diagnostic"].as_str().unwrap_or_default();
    if diagnostic != "ready" {
        return fail("skill-not-ready");
    }
    let descriptor = &skill["descriptor"];
    let directory = descriptor["directoryPath"].as_str().unwrap_or_default();
    let entry_path = std::path::Path::new(directory).join(SKILL_ENTRY_FILE);
    if !std::fs::metadata(&entry_path).is_ok_and(|metadata| metadata.is_file()) {
        return fail("skill-unavailable");
    }
    let (body, body_truncated) =
        match discovery::read_entry_capped(&entry_path, ENTRY_READ_CAP_BYTES) {
            Ok((bytes, _total, read_truncated)) => {
                let fingerprint = format!("{:x}", Sha256::digest(&bytes));
                if descriptor["fingerprint"].as_str() != Some(fingerprint.as_str()) {
                    return fail("skill-changed");
                }
                let markdown = String::from_utf8_lossy(&bytes).into_owned();
                let stripped = frontmatter::strip_frontmatter_body(&markdown);
                let body = truncate_utf8(stripped, APP_TOOL_BODY_MAX_BYTES);
                let truncated = read_truncated || body.len() < stripped.len();
                (body, truncated)
            }
            Err(_) => return fail("skill-unavailable"),
        };
    if body
        .chars()
        .any(|c| c.is_ascii_control() && !matches!(c, '\t' | '\n' | '\r'))
    {
        return fail("skill-invalid-content");
    }

    json!({
        "ok": true,
        "code": "ok",
        "skillId": skill_id,
        "name": descriptor["name"],
        "description": truncate_utf8(descriptor["description"].as_str().unwrap_or_default(), 1024),
        "sourceKind": descriptor["sourceKind"],
        "diagnostic": diagnostic,
        "fingerprint": descriptor["fingerprint"],
        "body": body,
        "bodyTruncated": body_truncated,
    })
}

#[cfg(test)]
mod tests;
