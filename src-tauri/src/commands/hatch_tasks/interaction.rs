//! Bounded role-aware interaction profile shared by the hatch app tool and
//! the native hatch create request (ZP-2026-0083).
//!
//! The vocabulary mirrors the standalone z-pet-tool repository's
//! `bgremove/hatch.py`: click
//! routes only target existing single-image-suite action groups, forbidden
//! states only unbind known AI trigger tokens, and a route that demands a
//! state the same profile forbids is rejected before any task is created.

use serde_json::{Map, Value};

pub(super) const INTERACTION_PROFILE_KEYS: &[&str] = &[
    "relationship",
    "upperBodyClick",
    "lowerBodyClick",
    "freeActivity",
    "forbiddenStates",
];
pub(super) const INTERACTION_RELATIONSHIP_MAX_CHARS: usize = 200;
pub(super) const INTERACTION_ROUTE_CHOICES: &[&str] = &[
    "greet",
    "observe",
    "head-pat",
    "shy",
    "phone-call",
    "angry",
    "confused",
    "smug",
    "none",
];
pub(super) const INTERACTION_FREE_ACTIVITY_CHOICES: &[&str] =
    &["rest-phone", "rest-tiptoe", "rest-popsicle", "rest-looking"];
pub(super) const INTERACTION_FORBIDDEN_STATE_CHOICES: &[&str] = &[
    "shy",
    "star-eyes",
    "singing",
    "crying",
    "angry",
    "happy",
    "sleepy",
    "smug",
    "confused",
];
const INTERACTION_ROUTE_STATE_CONFLICTS: &[(&str, &str)] = &[
    ("shy", "shy"),
    ("angry", "angry"),
    ("confused", "confused"),
    ("smug", "smug"),
];

/// Validates and normalizes an interaction profile argument. Returns the
/// normalized profile (only provided keys) or a descriptive error.
pub(crate) fn validate_interaction_profile(value: &Value) -> Result<Value, String> {
    let invalid = || "Invalid hatch task interaction profile".to_string();
    let profile = value.as_object().ok_or_else(invalid)?;
    if profile
        .keys()
        .any(|key| !INTERACTION_PROFILE_KEYS.contains(&key.as_str()))
    {
        return Err(invalid());
    }

    let mut normalized = Map::new();

    let mut forbidden_states: Vec<String> = Vec::new();
    if let Some(states) = profile.get("forbiddenStates") {
        let states = states.as_array().ok_or_else(invalid)?;
        if states.is_empty() || states.len() > INTERACTION_FORBIDDEN_STATE_CHOICES.len() {
            return Err(invalid());
        }
        for state in states {
            let state = state.as_str().ok_or_else(invalid)?;
            if !INTERACTION_FORBIDDEN_STATE_CHOICES.contains(&state)
                || forbidden_states.iter().any(|seen| seen.as_str() == state)
            {
                return Err(invalid());
            }
            forbidden_states.push(state.to_owned());
        }
        normalized.insert(
            "forbiddenStates".to_string(),
            Value::Array(
                forbidden_states
                    .iter()
                    .map(|state| Value::String(state.clone()))
                    .collect(),
            ),
        );
    }

    if let Some(relationship) = profile.get("relationship") {
        if let Some(text) = relationship.as_str() {
            let trimmed = text.trim();
            if trimmed.chars().any(|character| character.is_control())
                || trimmed.len() > INTERACTION_RELATIONSHIP_MAX_CHARS
                || super::reference::contains_sensitive_hatch_task_text(trimmed)
            {
                return Err(invalid());
            }
            if !trimmed.is_empty() {
                normalized.insert(
                    "relationship".to_string(),
                    Value::String(trimmed.to_owned()),
                );
            }
        } else {
            return Err(invalid());
        }
    }

    for click_field in ["upperBodyClick", "lowerBodyClick"] {
        let Some(route) = profile.get(click_field) else {
            continue;
        };
        let route = route.as_str().ok_or_else(invalid)?;
        if !INTERACTION_ROUTE_CHOICES.contains(&route) {
            return Err(invalid());
        }
        if let Some((_, state)) = INTERACTION_ROUTE_STATE_CONFLICTS
            .iter()
            .find(|(conflict_route, _)| *conflict_route == route)
        {
            if forbidden_states.iter().any(|seen| seen.as_str() == *state) {
                return Err(invalid());
            }
        }
        normalized.insert(click_field.to_string(), Value::String(route.to_owned()));
    }

    if let Some(free_activity) = profile.get("freeActivity") {
        let behaviors = free_activity.as_array().ok_or_else(invalid)?;
        if behaviors.is_empty() || behaviors.len() > INTERACTION_FREE_ACTIVITY_CHOICES.len() {
            return Err(invalid());
        }
        let mut seen: Vec<&str> = Vec::new();
        for behavior in behaviors {
            let behavior = behavior.as_str().ok_or_else(invalid)?;
            if !INTERACTION_FREE_ACTIVITY_CHOICES.contains(&behavior) || seen.contains(&behavior) {
                return Err(invalid());
            }
            seen.push(behavior);
        }
        normalized.insert(
            "freeActivity".to_string(),
            Value::Array(
                seen.into_iter()
                    .map(|behavior| Value::String(behavior.to_owned()))
                    .collect(),
            ),
        );
    }

    if normalized.is_empty() {
        return Err(invalid());
    }
    Ok(Value::Object(normalized))
}

/// Bounded snapshot projection of a persisted profile for model-facing
/// results: the requested decisions only, never paths or provider data.
pub(super) fn interaction_snapshot(request: &Value) -> Option<Value> {
    let interaction = request
        .get("pet")?
        .get("interaction")?
        .as_object()
        .filter(|profile| !profile.is_empty())?;
    let mut snapshot = Map::new();
    snapshot.insert(
        "origin".to_string(),
        Value::String("hatch-profile".to_owned()),
    );
    for key in INTERACTION_PROFILE_KEYS {
        if let Some(value) = interaction.get(*key) {
            snapshot.insert((*key).to_string(), value.clone());
        }
    }
    Some(Value::Object(snapshot))
}

/// Bounded projection of the toolchain's `qa/interaction-profile.json`
/// report: applied/unapplied route decisions with their source.
pub(super) fn interaction_report_snapshot(report: &Value) -> Value {
    let origin = report
        .get("origin")
        .and_then(Value::as_str)
        .filter(|origin| *origin == "hatch-profile" || *origin == "hatch-default")
        .unwrap_or("hatch-default");
    let mut snapshot = Map::new();
    snapshot.insert("origin".to_string(), Value::String(origin.to_owned()));
    for key in ["appliedRoutes", "unapplied"] {
        if let Some(entries) = report.get(key).and_then(Value::as_array) {
            let bounded: Vec<Value> = entries
                .iter()
                .take(20)
                .map(|entry| {
                    let mut projected = Map::new();
                    if let Some(token) = entry.get("token").and_then(Value::as_str) {
                        projected.insert("token".to_string(), Value::String(token.to_owned()));
                    }
                    match entry.get("actionGroupId") {
                        Some(Value::String(action_group_id)) => {
                            projected.insert(
                                "actionGroupId".to_string(),
                                Value::String(action_group_id.clone()),
                            );
                        }
                        _ => {
                            projected.insert("actionGroupId".to_string(), Value::Null);
                        }
                    }
                    if let Some(source) = entry.get("source").and_then(Value::as_str) {
                        projected.insert("source".to_string(), Value::String(source.to_owned()));
                    }
                    if let Some(reason) = entry.get("reason").and_then(Value::as_str) {
                        projected.insert("reason".to_string(), Value::String(reason.to_owned()));
                    }
                    Value::Object(projected)
                })
                .collect();
            snapshot.insert(key.to_string(), Value::Array(bounded));
        }
    }
    Value::Object(snapshot)
}
