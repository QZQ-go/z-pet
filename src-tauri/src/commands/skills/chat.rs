//! One discovery snapshot per user turn. A first read may recover once from a
//! changed entry. Continuations always require the revision they started on.

use std::collections::{HashMap, VecDeque};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};

use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use ring::rand::{SecureRandom, SystemRandom};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};

use super::constants::*;
use super::{
    assemble_sources, discovery, frontmatter, registry_lock, valid_skill_id, SkillsEnv, SkillsState,
};

const PENDING_TTL: Duration = Duration::from_secs(5 * 60);
const MAX_PENDING: usize = 32;
const LIST_MAX_SKILLS: usize = 512;
const LIST_MAX_SOURCES: usize = 32;
static EXTERNAL_GENERATION: AtomicU64 = AtomicU64::new(0);

#[derive(Debug)]
pub(crate) struct ChatSkillSnapshot {
    root: PathBuf,
    external_generation: u64,
    registry: Value,
    recovery: OnceLock<Value>,
    entry_reads: Mutex<HashMap<String, EntryRead>>,
}

#[derive(Debug)]
enum EntryRead {
    Loaded(Value),
    Restart,
    Failed(EntryFailure),
}

struct PendingSnapshot {
    id: String,
    window_label: String,
    suite_id: Option<String>,
    captured_at: Instant,
    snapshot: Arc<ChatSkillSnapshot>,
}

fn pending_snapshots() -> &'static Mutex<VecDeque<PendingSnapshot>> {
    static PENDING: OnceLock<Mutex<VecDeque<PendingSnapshot>>> = OnceLock::new();
    PENDING.get_or_init(|| Mutex::new(VecDeque::new()))
}

pub(crate) fn revoke_external_snapshots() {
    EXTERNAL_GENERATION.fetch_add(1, Ordering::Relaxed);
}

impl ChatSkillSnapshot {
    pub(super) fn discover(env: &SkillsEnv, state: &SkillsState) -> Self {
        Self {
            root: env.root.clone(),
            external_generation: EXTERNAL_GENERATION.load(Ordering::Relaxed),
            registry: assemble_sources(env, state, Some(true)),
            recovery: OnceLock::new(),
            entry_reads: Mutex::new(HashMap::new()),
        }
    }

    fn allows_external(&self, state: &SkillsState) -> bool {
        state.policy.external_discovery
            && self.registry["policy"]["externalDiscovery"] == true
            && self.external_generation == EXTERNAL_GENERATION.load(Ordering::Relaxed)
    }

    fn check_access(&self, state: &SkillsState, skill_id: &str) -> Result<(), &'static str> {
        if skill_id.starts_with("global:") && !self.allows_external(state) {
            return Err(if find_skill(&self.registry, skill_id).is_some() {
                "external-discovery-disabled"
            } else {
                "skill-not-found"
            });
        }
        if skill_id.starts_with("import/")
            && !state
                .imports
                .iter()
                .any(|record| record.skill_id == skill_id)
        {
            return Err("skill-not-found");
        }
        Ok(())
    }

    pub(super) fn explicit_snapshot(
        &self,
        env: &SkillsEnv,
        state: &SkillsState,
        query: Option<&str>,
    ) -> Value {
        let rows = self.registry["skills"]
            .as_array()
            .map(Vec::as_slice)
            .unwrap_or_default();
        let selected = query.and_then(|query| select_invocation(query, rows));
        let mut visible = Vec::new();
        for skill in rows.iter().filter(|skill| chat_visible(skill)) {
            let original = &skill["descriptor"];
            let skill_id = original["skillId"].as_str().unwrap_or_default();
            let mut body_result = None;
            let mut descriptor = original;
            if selected.is_some_and(|(_, row)| std::ptr::eq(row, skill)) {
                body_result = Some(self.read_entry(env, state, skill_id, None));
                if let Some(Ok((recovered, _))) = &body_result {
                    descriptor = recovered;
                }
            }
            let mut row = json!({
                "skillId": skill_id,
                "name": descriptor["name"],
                "description": descriptor["description"],
                "sourceKind": descriptor["sourceKind"],
                "fingerprint": descriptor["fingerprint"],
            });
            match body_result {
                Some(Ok((_, body))) => {
                    // Match the frontend's UTF-16 character accounting. Keep
                    // a whole scalar at the cap and preserve the original prefix.
                    let mut utf16_length = 0;
                    let end = body
                        .char_indices()
                        .find_map(|(index, character)| {
                            utf16_length += character.len_utf16();
                            (utf16_length > CHAT_BODY_MAX_CHARS).then_some(index)
                        })
                        .unwrap_or(body.len());
                    row["body"] = json!(&body[..end]);
                    row["bodyTruncated"] = json!(end < body.len());
                }
                Some(Err(failure)) => {
                    row["bodyError"] = json!(failure.code);
                    row["bodyTruncated"] = json!(true);
                    if let Some(bytes) = failure.entry_bytes {
                        row["entryBytes"] = json!(bytes);
                        row["maxEntryBytes"] = json!(ENTRY_READ_CAP_BYTES);
                    }
                }
                None => {}
            }
            visible.push(row);
        }
        let mut result = json!({
            "format": "z-pet-skills-chat-snapshot",
            "version": 1,
            "skills": visible,
        });
        if let Some((token, row)) = selected {
            result["selectedToken"] = json!(token);
            result["selectedSkillId"] = row["descriptor"]["skillId"].clone();
        }
        result
    }

    fn read_entry(
        &self,
        env: &SkillsEnv,
        state: &SkillsState,
        skill_id: &str,
        expected_fingerprint: Option<&str>,
    ) -> Result<(Value, String), EntryFailure> {
        self.check_access(state, skill_id)?;
        let mut entry_reads = self.entry_reads.lock().map_err(|_| "skills-locked")?;
        let original = ready_descriptor(&self.registry, skill_id)?;
        let previous = entry_reads.get(skill_id);
        let descriptor = match previous {
            Some(EntryRead::Loaded(descriptor)) => descriptor,
            Some(EntryRead::Failed(failure)) => return Err(*failure),
            Some(EntryRead::Restart) if expected_fingerprint.is_some() => {
                return Err("skill-changed".into());
            }
            _ => original,
        };

        if expected_fingerprint
            .is_some_and(|expected| descriptor["fingerprint"].as_str() != Some(expected))
        {
            return Err("skill-changed".into());
        }

        let mut result = read_entry_body(descriptor).map(|body| (descriptor.clone(), body));
        let change_detected = result.as_ref().is_err_and(|error| error.may_recover());
        if change_detected && expected_fingerprint.is_some() {
            // A changed continuation only marks the previous page stale. A
            // fresh first-page call may consume the turn's one recovery scan.
            let state = if self.recovery.get().is_none() {
                EntryRead::Restart
            } else {
                EntryRead::Failed("skill-changed".into())
            };
            entry_reads.insert(skill_id.to_owned(), state);
            return Err("skill-changed".into());
        }

        if change_detected && matches!(previous, None | Some(EntryRead::Restart)) {
            // A changed entry must stay visible at the same ID and source
            // path. Reuse the recovery directory for further first reads.
            let refreshed = self
                .recovery
                .get_or_init(|| assemble_sources(env, state, Some(self.allows_external(state))));
            result = ready_descriptor(refreshed, skill_id)
                .map_err(EntryFailure::from)
                .and_then(|updated| {
                    if updated["directoryPath"] != original["directoryPath"] {
                        return Err("skill-changed".into());
                    }
                    read_entry_body(updated).map(|body| (updated.clone(), body))
                });
        }

        let resolution = match &result {
            Ok((descriptor, _)) => EntryRead::Loaded(descriptor.clone()),
            Err(failure) => EntryRead::Failed(*failure),
        };
        entry_reads.insert(skill_id.to_owned(), resolution);
        result
    }

    fn pinned_descriptor(
        &self,
        state: &SkillsState,
        skill_id: &str,
    ) -> Result<Value, &'static str> {
        self.check_access(state, skill_id)?;
        let entry_reads = self.entry_reads.lock().map_err(|_| "skills-locked")?;
        match entry_reads.get(skill_id) {
            Some(EntryRead::Loaded(descriptor)) => Ok(descriptor.clone()),
            Some(EntryRead::Restart) => Err("skill-changed"),
            Some(EntryRead::Failed(failure)) => Err(failure.code),
            None => ready_descriptor(&self.registry, skill_id).cloned(),
        }
    }
}

pub(super) fn capture_chat_snapshot(
    env: &SkillsEnv,
    window_label: String,
    suite_id: Option<String>,
    query: Option<&str>,
) -> Result<Value, String> {
    let captured_at = Instant::now();
    let guard = registry_lock().lock().map_err(|_| "skills-locked")?;
    let state = SkillsState::load_read_only(&env.root);
    let snapshot = Arc::new(ChatSkillSnapshot::discover(env, &state));
    let mut result = snapshot.explicit_snapshot(env, &state, query);
    drop(guard);

    let mut nonce = [0u8; 24];
    SystemRandom::new()
        .fill(&mut nonce)
        .map_err(|_| "skills-unavailable")?;
    let id = URL_SAFE_NO_PAD.encode(nonce);
    let mut pending = pending_snapshots().lock().map_err(|_| "skills-locked")?;
    pending.retain(|entry| entry.captured_at.elapsed() < PENDING_TTL);
    if pending.len() >= MAX_PENDING {
        pending.pop_front();
    }
    result["snapshotId"] = json!(&id);
    pending.push_back(PendingSnapshot {
        id,
        window_label,
        suite_id,
        captured_at,
        snapshot,
    });
    Ok(result)
}

pub(crate) fn take_chat_skill_snapshot(
    snapshot_id: &str,
    window_label: &str,
    suite_id: Option<&str>,
) -> Option<Arc<ChatSkillSnapshot>> {
    let mut pending = pending_snapshots().lock().ok()?;
    pending.retain(|entry| entry.captured_at.elapsed() < PENDING_TTL);
    let index = pending.iter().position(|entry| {
        entry.id == snapshot_id
            && entry.window_label == window_label
            && entry.suite_id.as_deref() == suite_id
    })?;
    pending.remove(index).map(|entry| entry.snapshot)
}

/// Entry point for assistant requests from clients that do not send a captured ID.
pub(crate) fn create_chat_skill_snapshot(
    env: &SkillsEnv,
    _suite_id: Option<&str>,
) -> Option<Arc<ChatSkillSnapshot>> {
    let _guard = registry_lock().lock().ok()?;
    let state = SkillsState::load_read_only(&env.root);
    Some(Arc::new(ChatSkillSnapshot::discover(env, &state)))
}

fn chat_visible(skill: &Value) -> bool {
    skill["diagnostic"] == "ready"
        && skill["descriptor"]["skillId"]
            .as_str()
            .is_some_and(valid_skill_id)
}

fn select_invocation<'a>(query: &'a str, rows: &'a [Value]) -> Option<(&'a str, &'a Value)> {
    for tail in query.split('$').skip(1) {
        let token_end = tail
            .bytes()
            .take(96)
            .enumerate()
            .take_while(|(index, byte)| {
                byte.is_ascii_alphanumeric() || (*index > 0 && matches!(*byte, b'-' | b'_'))
            })
            .count();
        if token_end == 0 {
            continue;
        }
        let token = &tail[..token_end];
        if let Some(row) = rows
            .iter()
            .find(|row| chat_visible(row) && row["descriptor"]["name"] == token)
        {
            return Some((token, row));
        }
        let alias = match token {
            "chat-history" => "builtin/zpet-guide",
            "character-context" => "builtin/zpet-character-production",
            _ => continue,
        };
        if let Some(row) = rows
            .iter()
            .find(|row| chat_visible(row) && row["descriptor"]["skillId"] == alias)
        {
            return Some((token, row));
        }
    }
    None
}

fn find_skill<'a>(registry: &'a Value, skill_id: &str) -> Option<&'a Value> {
    registry["skills"]
        .as_array()?
        .iter()
        .find(|skill| skill["descriptor"]["skillId"] == skill_id)
}

fn ready_descriptor<'a>(registry: &'a Value, skill_id: &str) -> Result<&'a Value, &'static str> {
    let skill = find_skill(registry, skill_id).ok_or("skill-not-found")?;
    if skill["diagnostic"] == "ready" {
        Ok(&skill["descriptor"])
    } else {
        Err("skill-not-ready")
    }
}

#[derive(Clone, Copy, Debug)]
struct EntryFailure {
    code: &'static str,
    entry_bytes: Option<u64>,
}

impl From<&'static str> for EntryFailure {
    fn from(code: &'static str) -> Self {
        Self {
            code,
            entry_bytes: None,
        }
    }
}

impl EntryFailure {
    fn may_recover(self) -> bool {
        matches!(self.code, "skill-changed" | "skill-unavailable")
    }

    fn into_value(self) -> Value {
        let mut result = json!({"ok": false, "code": self.code});
        if let Some(bytes) = self.entry_bytes {
            result["entryBytes"] = json!(bytes);
            result["maxEntryBytes"] = json!(ENTRY_READ_CAP_BYTES);
        }
        result
    }
}

fn read_entry_body(descriptor: &Value) -> Result<String, EntryFailure> {
    let directory = descriptor["directoryPath"]
        .as_str()
        .ok_or("skill-unavailable")?;
    let entry = Path::new(directory).join(SKILL_ENTRY_FILE);
    let (bytes, total, truncated) = discovery::read_entry_capped(&entry, ENTRY_READ_CAP_BYTES)
        .map_err(|_| "skill-unavailable")?;
    let fingerprint = format!("{:x}", Sha256::digest(&bytes));
    if descriptor["fingerprint"].as_str() != Some(fingerprint.as_str())
        || descriptor["entryBytes"].as_u64() != Some(total)
    {
        return Err("skill-changed".into());
    }
    if truncated {
        return Err(EntryFailure {
            code: "skill-too-large",
            entry_bytes: Some(total),
        });
    }
    let markdown = std::str::from_utf8(&bytes).map_err(|_| "skill-invalid-content")?;
    let body = frontmatter::strip_frontmatter_body(markdown);
    if body
        .chars()
        .any(|c| c.is_ascii_control() && !matches!(c, '\t' | '\n' | '\r'))
    {
        return Err("skill-invalid-content".into());
    }
    Ok(body.to_owned())
}

fn json_character_bytes(character: char) -> usize {
    // Matches serde_json and JSON.stringify escaping for valid UTF-8 strings.
    match character {
        '"' | '\\' | '\u{0008}' | '\u{000c}' | '\t' | '\n' | '\r' => 2,
        '\u{0000}'..='\u{001f}' => 6,
        _ => character.len_utf8(),
    }
}

fn entry_page(
    skill_id: &str,
    descriptor: &Value,
    body: &str,
    offset: usize,
) -> Result<Value, EntryFailure> {
    let remaining = body.get(offset..).ok_or("offset-out-of-range")?;
    let mut result = json!({
        "ok": true,
        "code": "ok",
        "skillId": skill_id,
        "name": descriptor["name"],
        "description": super::truncate_utf8(descriptor["description"].as_str().unwrap_or_default(), 1024),
        "sourceKind": descriptor["sourceKind"],
        "diagnostic": "ready",
        "fingerprint": descriptor["fingerprint"],
        "body": "",
        // Reserve metadata for the widest valid continuation before sizing the body.
        "nextOffset": ENTRY_READ_CAP_BYTES,
        "bodyTruncated": false,
    });
    let metadata_bytes = serde_json::to_vec(&result)
        .map_err(|_| "skill-unavailable")?
        .len();
    let mut escaped_bytes = 0;
    let end = remaining
        .char_indices()
        .find_map(|(index, character)| {
            escaped_bytes += json_character_bytes(character);
            (index + character.len_utf8() > ENTRY_PAGE_MAX_BYTES
                || metadata_bytes + escaped_bytes > APP_TOOL_RESULT_MAX_BYTES)
                .then_some(index)
        })
        .unwrap_or(remaining.len());
    let next_offset = offset + end;
    result["body"] = json!(&remaining[..end]);
    result["bodyTruncated"] = json!(next_offset < body.len());
    result["nextOffset"] = if next_offset < body.len() {
        json!(next_offset)
    } else {
        Value::Null
    };
    Ok(result)
}

pub(crate) fn project_turn_skill_load(
    env: &SkillsEnv,
    _suite_id: Option<&str>,
    snapshot: Option<&ChatSkillSnapshot>,
    skill_id: &str,
    offset: Option<usize>,
    expected_fingerprint: Option<&str>,
) -> Value {
    if offset.is_some() != expected_fingerprint.is_some() || !valid_skill_id(skill_id) {
        return EntryFailure::from("invalid-arguments").into_value();
    }
    let Ok(_guard) = registry_lock().lock() else {
        return EntryFailure::from("skills-locked").into_value();
    };
    let state = SkillsState::load_read_only(&env.root);
    let owned;
    let snapshot = match snapshot {
        Some(snapshot) if snapshot.root == env.root => snapshot,
        Some(_) => return EntryFailure::from("skills-unavailable").into_value(),
        None => {
            owned = ChatSkillSnapshot::discover(env, &state);
            &owned
        }
    };
    snapshot
        .read_entry(env, &state, skill_id, expected_fingerprint)
        .and_then(|(descriptor, body)| {
            entry_page(skill_id, &descriptor, &body, offset.unwrap_or(0))
        })
        .unwrap_or_else(EntryFailure::into_value)
}

pub(crate) fn project_turn_skill_list(
    env: &SkillsEnv,
    _suite_id: Option<&str>,
    snapshot: Option<&ChatSkillSnapshot>,
) -> Value {
    let Ok(_guard) = registry_lock().lock() else {
        return EntryFailure::from("skills-locked").into_value();
    };
    let state = SkillsState::load_read_only(&env.root);
    let owned;
    let snapshot = match snapshot {
        Some(snapshot) if snapshot.root == env.root => snapshot,
        Some(_) => return EntryFailure::from("skills-unavailable").into_value(),
        None => {
            owned = ChatSkillSnapshot::discover(env, &state);
            &owned
        }
    };
    let external = snapshot.allows_external(&state);
    let sources: Vec<Value> = snapshot.registry["sources"]
        .as_array()
        .into_iter()
        .flatten()
        .take(LIST_MAX_SOURCES)
        .cloned()
        .map(|mut source| {
            if !external && source["kind"] == "global" {
                source["enabled"] = json!(false);
                source["state"] = json!("disabled");
            }
            source
        })
        .collect();
    let all = snapshot.registry["skills"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|skill| {
            let descriptor = &skill["descriptor"];
            (external || descriptor["sourceKind"] != "global")
                && descriptor["skillId"].as_str().is_some_and(valid_skill_id)
        });
    let count = all.clone().count();
    let mut result = json!({
        "ok": true,
        "code": "ok",
        "externalDiscovery": external,
        "skills": [],
        "sources": sources,
        "omittedCount": count,
    });
    let mut remaining = APP_TOOL_RESULT_MAX_BYTES.saturating_sub(
        serde_json::to_vec(&result).map_or(APP_TOOL_RESULT_MAX_BYTES, |json| json.len()),
    );
    let mut rows = Vec::new();
    for skill in all.take(LIST_MAX_SKILLS) {
        let descriptor = &skill["descriptor"];
        let row = json!({
            "skillId": descriptor["skillId"],
            "name": descriptor["name"],
            "description": "",
            "sourceKind": descriptor["sourceKind"],
            "diagnostic": skill["diagnostic"],
            "hasScripts": descriptor["hasScripts"],
        });
        let row_bytes =
            serde_json::to_vec(&row).map_or(APP_TOOL_RESULT_MAX_BYTES, |json| json.len()) + 1;
        let Some(left) = remaining.checked_sub(row_bytes) else {
            break;
        };
        remaining = left;
        rows.push((row, descriptor["description"].as_str().unwrap_or_default()));
    }
    let mut slots = rows.len();
    for (row, description) in &mut rows {
        let budget = remaining / slots;
        let mut used = 0;
        let end = description
            .char_indices()
            .find_map(|(index, character)| {
                let bytes = json_character_bytes(character);
                if used + bytes > budget {
                    Some(index)
                } else {
                    used += bytes;
                    None
                }
            })
            .unwrap_or(description.len());
        remaining -= used;
        slots -= 1;
        row["description"] = json!(&description[..end]);
    }
    let omitted = count - rows.len();
    result["skills"] = Value::Array(rows.into_iter().map(|(row, _)| row).collect());
    if omitted == 0 {
        result
            .as_object_mut()
            .expect("result object")
            .remove("omittedCount");
    } else {
        result["omittedCount"] = json!(omitted);
    }
    result
}

pub(super) fn pinned_descriptor(
    env: &SkillsEnv,
    state: &SkillsState,
    snapshot: Option<&ChatSkillSnapshot>,
    skill_id: &str,
) -> Result<Value, &'static str> {
    match snapshot {
        Some(snapshot) if snapshot.root == env.root => snapshot.pinned_descriptor(state, skill_id),
        Some(_) => Err("skills-unavailable"),
        None => ChatSkillSnapshot::discover(env, state).pinned_descriptor(state, skill_id),
    }
}

pub(crate) fn turn_skill_directory(
    env: &SkillsEnv,
    _suite_id: Option<&str>,
    snapshot: Option<&ChatSkillSnapshot>,
    skill_id: &str,
) -> Result<(PathBuf, String), &'static str> {
    let _guard = registry_lock().lock().map_err(|_| "skills-locked")?;
    let state = SkillsState::load_read_only(&env.root);
    let descriptor = pinned_descriptor(env, &state, snapshot, skill_id)?;
    let fingerprint = descriptor["fingerprint"]
        .as_str()
        .ok_or("skill-not-ready")?;
    let directory = descriptor["directoryPath"]
        .as_str()
        .ok_or("skill-unavailable")?;
    let root = std::fs::canonicalize(directory).map_err(|_| "skill-unavailable")?;
    if !root.is_dir() {
        return Err("skill-unavailable");
    }
    Ok((root, fingerprint.to_owned()))
}
