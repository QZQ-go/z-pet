//! Bounded role-aware interaction profile shared by the hatch app tool and
//! the native hatch create request (ZP-2026-0083).
//!
//! The vocabulary mirrors the standalone z-pet-tool repository's
//! `bgremove/hatch.py`: click
//! routes only target existing single-image-suite action groups, forbidden
//! states only unbind known AI trigger tokens, and a route that demands a
//! state the same profile forbids is rejected before any task is created.

use serde_json::{Map, Value};

const INTERACTION_CONTRACT_JSON: &str =
    include_str!("../../../../contracts/hatch-interaction-profile.v2.json");

fn interaction_contract() -> Value {
    serde_json::from_str(INTERACTION_CONTRACT_JSON)
        .expect("hatch interaction contract fixture is valid JSON")
}

#[test]
fn frozen_interaction_parity_fixture_v2() {
    let fixture: Value = serde_json::from_str(include_str!(
        "../../../../contracts/hatch-interaction-parity.v2.json"
    ))
    .unwrap();
    assert_eq!(fixture["version"], 2);
    for entry in fixture["cases"].as_array().unwrap() {
        let input = if let Some(repeated) = entry.get("repeatRelationship") {
            serde_json::json!({"relationship": repeated["text"].as_str().unwrap().repeat(repeated["count"].as_u64().unwrap() as usize)})
        } else {
            entry["input"].clone()
        };
        let expected = if entry["expectedRepeat"] == true {
            input.clone()
        } else {
            entry["expected"].clone()
        };
        let actual = validate_interaction_profile(&input).unwrap_or(Value::Null);
        assert_eq!(actual, expected, "fixture case {}", entry["id"]);
    }
}

/// Validates and normalizes an interaction profile argument. Returns the
/// normalized profile (only provided keys) or a descriptive error.
pub(crate) fn validate_interaction_profile(value: &Value) -> Result<Value, String> {
    let invalid = || "Invalid hatch task interaction profile".to_string();
    let contract = interaction_contract();
    let keys = contract
        .get("keys")
        .and_then(Value::as_array)
        .ok_or_else(invalid)?;
    let routes = contract
        .get("routeChoices")
        .and_then(Value::as_array)
        .ok_or_else(invalid)?;
    let forbidden_choices = contract
        .get("forbiddenStateChoices")
        .and_then(Value::as_array)
        .ok_or_else(invalid)?;
    let max_chars = contract
        .get("relationshipMaxChars")
        .and_then(Value::as_u64)
        .ok_or_else(invalid)? as usize;
    let profile = value.as_object().ok_or_else(invalid)?;
    if profile.keys().any(|key| {
        !keys
            .iter()
            .any(|entry| entry.as_str() == Some(key.as_str()))
    }) {
        return Err(invalid());
    }

    let mut normalized = Map::new();

    let mut forbidden_states: Vec<String> = Vec::new();
    if let Some(states) = profile.get("forbiddenStates") {
        let states = states.as_array().ok_or_else(invalid)?;
        if states.is_empty() || states.len() > forbidden_choices.len() {
            return Err(invalid());
        }
        for state in states {
            let state = state.as_str().ok_or_else(invalid)?;
            if !forbidden_choices
                .iter()
                .any(|entry| entry.as_str() == Some(state))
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
            let trimmed = text
                .split(|character| {
                    matches!(
                        character,
                        ' ' | '\u{a0}' | '\u{1680}' | '\u{2000}'
                            ..='\u{200a}'
                                | '\u{2028}'
                                | '\u{2029}'
                                | '\u{202f}'
                                | '\u{205f}'
                                | '\u{3000}'
                                | '\u{feff}'
                    )
                })
                .filter(|part| !part.is_empty())
                .collect::<Vec<_>>()
                .join(" ");
            let sensitive = contract
                .get("sensitiveText")
                .and_then(Value::as_array)
                .ok_or_else(invalid)?;
            if text.chars().any(|character| character.is_control())
                || trimmed.chars().count() > max_chars
                || sensitive
                    .iter()
                    .filter_map(Value::as_str)
                    .any(|fragment| trimmed.to_ascii_lowercase().contains(fragment))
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
        if !routes.iter().any(|entry| entry.as_str() == Some(route)) {
            return Err(invalid());
        }
        if let Some(state) = contract
            .get("routeStateConflicts")
            .and_then(|value| value.get(route))
            .and_then(Value::as_str)
        {
            if forbidden_states.iter().any(|seen| seen.as_str() == state) {
                return Err(invalid());
            }
        }
        normalized.insert(click_field.to_string(), Value::String(route.to_owned()));
    }

    if let Some(free_activity) = profile.get("freeActivity") {
        let behaviors = free_activity.as_array().ok_or_else(invalid)?;
        let max_items = contract
            .get("freeActivityMaxItems")
            .and_then(Value::as_u64)
            .ok_or_else(invalid)? as usize;
        if behaviors.len() > max_items {
            return Err(invalid());
        }
        let mut seen: Vec<&str> = Vec::new();
        for behavior in behaviors {
            let behavior = behavior.as_str().ok_or_else(invalid)?;
            if behavior.is_empty()
                || behavior.len() > 128
                || !behavior
                    .as_bytes()
                    .first()
                    .is_some_and(|byte| byte.is_ascii_alphanumeric())
                || !behavior.as_bytes().iter().all(|byte| {
                    byte.is_ascii_alphanumeric() || matches!(byte, b'.' | b'_' | b':' | b'-')
                })
                || seen.contains(&behavior)
            {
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
    let contract = interaction_contract();
    if let Some(keys) = contract.get("keys").and_then(Value::as_array) {
        for key in keys.iter().filter_map(Value::as_str) {
            if let Some(value) = interaction.get(key) {
                snapshot.insert(key.to_string(), value.clone());
            }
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
