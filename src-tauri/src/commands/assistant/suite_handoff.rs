//! Suite-switch admission, stream drain and canonical handoff recovery.
use super::{hosted, registry, suite, valid_id, Shared, Suite};
use serde::Serialize;
use std::{collections::HashSet, path::Path};

/// An active gate, always read or replaced under the suite state lock.
/// A reloaded WebView can resume the gate for the same target using its original token.
pub(super) struct SuiteHandoff {
    token: String,
    target_suite_id: String,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct SuiteHandoffState {
    pub token: String,
    pub request_ids: Vec<String>,
}

/// 在同一 suite mutex 下为桌宠切换建立任务准入屏障。
/// 同一目标可从新 WebView 恢复原 token；不同目标不能取代当前 handoff。
pub(crate) fn begin_suite_handoff(
    profile_home: &Path,
    suite_id: &str,
    target_suite_id: &str,
    token: &str,
    only_if_idle: bool,
) -> Result<SuiteHandoffState, String> {
    if !valid_id(token) || !valid_id(target_suite_id) {
        return Err("invalid-handoff-identity".into());
    }
    let _lifecycle_guard = crate::commands::suite_lifecycle::read_guard();
    let state = suite(profile_home, suite_id)?;
    let mut locked = state.lock().map_err(|_| "state-unavailable")?;
    // A delayed install may switch only while idle. Never adopt another handoff
    // or interrupt a turn. Admission takes the same suite mutex before host.admit.
    if only_if_idle {
        if locked.suite_handoff.is_some() || !active_handoff_request_ids(&locked).is_empty() {
            return Err("suite-busy".into());
        }
        crate::commands::chat_turns::check_suite_drained(suite_id)?;
    }
    match &locked.suite_handoff {
        Some(current) if current.target_suite_id == target_suite_id => Ok(SuiteHandoffState {
            token: current.token.clone(),
            request_ids: active_handoff_request_ids(&locked),
        }),
        Some(_) => Err("suite-handoff-active".into()),
        None => {
            locked.suite_handoff = Some(SuiteHandoff {
                token: token.to_owned(),
                target_suite_id: target_suite_id.to_owned(),
            });
            Ok(SuiteHandoffState {
                token: token.to_owned(),
                request_ids: active_handoff_request_ids(&locked),
            })
        }
    }
}

pub(super) fn active_handoff_request_ids(suite: &Suite) -> Vec<String> {
    let suite_key = suite.directory.to_string_lossy();
    let mut ids = crate::commands::ai::active_stream_requests_for_suite(&suite_key);
    // The application turn controller owns hosted task drain.
    // Keep legacy tasks started without a stream registry entry visible here.
    let mut known: HashSet<String> = ids.iter().cloned().collect();
    for task in &suite.tasks {
        if task.attempt_id.is_none()
            && suite.active.contains_key(&task.id)
            && known.insert(task.id.clone())
        {
            ids.push(task.id.clone());
        }
    }
    ids.sort();
    ids
}

/// 仅 handoff owner 可解除准入屏障。
pub(crate) fn end_suite_handoff(
    profile_home: &Path,
    suite_id: &str,
    token: &str,
) -> Result<(), String> {
    let _lifecycle_guard = crate::commands::suite_lifecycle::read_guard();
    let state = suite(profile_home, suite_id)?;
    release_suite_handoff(&state, token)
}

fn release_suite_handoff(state: &Shared, token: &str) -> Result<(), String> {
    let mut locked = state.lock().map_err(|_| "state-unavailable")?;
    match &locked.suite_handoff {
        Some(current) if current.token == token => {
            locked.suite_handoff = None;
            Ok(())
        }
        Some(_) => Err("handoff-token-mismatch".into()),
        None => Err("suite-handoff-not-active".into()),
    }
}

fn release_committed_handoff_for_target(state: &Shared, active_suite_id: &str) -> bool {
    let Ok(mut locked) = state.lock() else {
        return false;
    };
    if !locked
        .suite_handoff
        .as_ref()
        .is_some_and(|handoff| handoff.target_suite_id == active_suite_id)
    {
        return false;
    }
    locked.suite_handoff = None;
    true
}

pub(super) fn release_committed_suite_handoffs(active_suite_id: &str) -> Result<usize, String> {
    let _lifecycle_guard = crate::commands::suite_lifecycle::read_guard();
    let profile = crate::profile::Profile::detect()?;
    release_committed_suite_handoffs_at(profile.home(), &profile.data_root(), active_suite_id)
}

fn release_committed_suite_handoffs_at(
    profile_home: &Path,
    preferences_root: &Path,
    active_suite_id: &str,
) -> Result<usize, String> {
    let profile_home = profile_home
        .canonicalize()
        .map_err(|_| "workspace-unavailable")?;
    let preferences =
        match crate::commands::preferences::PreferencesStore::new(preferences_root).load() {
            crate::commands::preferences::LoadStatus::Ready { preferences, .. } => preferences,
            _ => return Err("preferences-unavailable".into()),
        };
    if preferences["suiteLibrary"]["activeSuiteId"].as_str() != Some(active_suite_id) {
        return Err("active-suite-mismatch".into());
    }
    let states: Vec<_> = registry()
        .lock()
        .map_err(|_| "state-unavailable")?
        .values()
        .cloned()
        .collect();
    Ok(states
        .iter()
        .filter(|state| {
            let belongs_to_profile = state.lock().is_ok_and(|suite| suite.home == profile_home);
            belongs_to_profile && release_committed_handoff_for_target(state, active_suite_id)
        })
        .count())
}

pub(super) fn stop_request_for_suite_handoff(
    state: &Shared,
    request_id: &str,
    token: &str,
) -> Result<String, String> {
    let mut locked = state.lock().map_err(|_| "state-unavailable")?;
    if !locked
        .suite_handoff
        .as_ref()
        .is_some_and(|handoff| handoff.token == token)
    {
        return Err("handoff-token-mismatch".into());
    }
    if hosted::is_hosted_task(&locked, request_id) {
        return Err("hosted-task-requires-turn-control".into());
    }
    let suite_key = locked.directory.to_string_lossy().into_owned();
    let owner = match crate::commands::ai::cancel_stream_for_suite_request(&suite_key, request_id) {
        Ok(owner) => owner,
        Err(_) => {
            let Some(active) = locked.active.get(request_id) else {
                return Err("request-not-active".into());
            };
            let owner = active.owner.clone();
            if !matches!(owner.as_str(), "pet-chat" | "pet-quick-input") {
                return Err("request-owner-not-allowed".into());
            }
            crate::commands::ai::cancel_stream_for_request(&owner, request_id);
            owner
        }
    };
    if locked.active.contains_key(request_id) {
        locked.finish(
            request_id,
            "interrupted",
            crate::commands::ai::is_shutting_down(),
        );
    }
    Ok(owner)
}

/// Hold Suite before Registry for the same order used by handoff enumeration and cancellation.
pub(crate) fn with_suite_stream_admission<T, E>(
    suite_id: &str,
    register: impl FnOnce(&str) -> Result<T, E>,
) -> Result<Result<T, E>, String> {
    let _lifecycle_guard = crate::commands::suite_lifecycle::read_guard();
    let profile = crate::profile::Profile::detect()?;
    with_suite_stream_admission_at(profile.home(), suite_id, register)
}

pub(crate) fn with_suite_stream_admission_at<T, E>(
    profile_home: &Path,
    suite_id: &str,
    register: impl FnOnce(&str) -> Result<T, E>,
) -> Result<Result<T, E>, String> {
    let state = suite(profile_home, suite_id)?;
    let locked = state.lock().map_err(|_| "state-unavailable")?;
    if locked.suite_handoff.is_some() {
        return Err("suite-handoff-in-progress".into());
    }
    let suite_key = locked.directory.to_string_lossy().into_owned();
    Ok(register(&suite_key))
}

pub(super) fn check_suite_handoff_window(label: &str) -> Result<(), String> {
    if matches!(label, "main" | "pet-chat" | "pet-console") {
        Ok(())
    } else {
        Err("assistant-window-not-allowed".into())
    }
}

#[cfg(test)]
mod tests;
