//! Bounded author-facing action plan. The normalized value is the external
//! toolchain's z-pet-action-plan v1 input, never a model-facing status payload.
use serde_json::{json, Map, Value};
use std::collections::HashSet;

const MAX_PLAN_BYTES: usize = 48 * 1024;
const MAX_PLAN_MATERIALS: usize = 128;
const TOKENS: &[&str] = &[
    "pet-click.head",
    "pet-click.body",
    "context-menu.feedback",
    "scheduler.free-activity",
    "ai.action.expression",
    "ai.action.expression-singing",
    "ai.action.expression-crying",
    "ai.action.expression-angry",
    "ai.action.expression-happy",
    "ai.action.expression-sleepy",
    "ai.action.expression-smug",
    "ai.action.expression-confused",
    "ai.expression.happy",
    "ai.expression.shy",
    "ai.presence.thinking",
    "ai.presence.working",
];

fn invalid() -> String {
    "Invalid hatch task action plan".to_string()
}
fn object<'a>(value: &'a Value, keys: &[&str]) -> Result<&'a Map<String, Value>, String> {
    let object = value.as_object().ok_or_else(invalid)?;
    if object.keys().any(|key| !keys.contains(&key.as_str())) {
        return Err(invalid());
    }
    Ok(object)
}
fn optional_object<'a>(
    value: Option<&'a Value>,
    keys: &[&str],
) -> Result<Option<&'a Map<String, Value>>, String> {
    match value {
        None | Some(Value::Null) => Ok(None),
        Some(value) => object(value, keys).map(Some),
    }
}
fn text(
    value: Option<&Value>,
    fallback: &str,
    max: usize,
    required: bool,
) -> Result<String, String> {
    let value = match value {
        Some(Value::Null) => fallback,
        Some(value) => value.as_str().ok_or_else(invalid)?,
        None => fallback,
    };
    if value.len() > max
        || value
            .chars()
            .any(|c| c.is_control() && c != '\n' && c != '\t')
    {
        return Err(invalid());
    }
    let value = value.trim();
    if required && value.is_empty() {
        return Err(invalid());
    }
    Ok(value.to_owned())
}
pub(crate) fn safe_asset_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 80
        && id.as_bytes()[0].is_ascii_alphanumeric()
        && id
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'.' | b'_' | b'~' | b'-'))
}
fn safe_route_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 128
        && id.as_bytes()[0].is_ascii_alphanumeric()
        && id
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'.' | b'_' | b':' | b'-'))
}
fn default_value<'a>(object: Option<&'a Map<String, Value>>, key: &str) -> Option<&'a Value> {
    object.and_then(|object| object.get(key))
}

pub(crate) fn validate_action_plan(value: &Value) -> Result<Value, String> {
    if serde_json::to_vec(value).map_err(|_| invalid())?.len() > MAX_PLAN_BYTES {
        return Err(invalid());
    }
    let plan = object(value, &["format", "version", "groups", "routes"])?;
    if plan.get("format").and_then(Value::as_str) != Some("z-pet-action-plan")
        || plan.get("version").and_then(Value::as_u64) != Some(1)
    {
        return Err(invalid());
    }
    let groups = plan
        .get("groups")
        .and_then(Value::as_array)
        .filter(|groups| !groups.is_empty() && groups.len() <= 64)
        .ok_or_else(invalid)?;
    let mut ids = HashSet::new();
    let mut normalized_groups = Vec::new();
    let mut material_count = 0;
    let mut idle_count = 0;
    for group in groups {
        let group = object(group, &["id", "display", "behavior", "visual"])?;
        let id = text(group.get("id"), "", 80, true)?;
        if !safe_asset_id(&id) || !ids.insert(id.clone()) {
            return Err(invalid());
        }
        let display = optional_object(group.get("display"), &["name", "description"])?;
        let name = text(default_value(display, "name"), "", 240, false)?;
        let description = text(default_value(display, "description"), "", 2000, false)?;
        let behavior = group.get("behavior").ok_or_else(invalid)?;
        let behavior = object(
            behavior,
            &[
                "stateGroupId",
                "trigger",
                "motion",
                "duration",
                "returnTarget",
            ],
        )?;
        let state = behavior
            .get("stateGroupId")
            .and_then(Value::as_str)
            .ok_or_else(invalid)?;
        if ![
            "idle",
            "free-activity",
            "working",
            "user-feedback",
            "expression",
        ]
        .contains(&state)
        {
            return Err(invalid());
        }
        if state == "idle" {
            idle_count += 1;
        }
        let trigger = optional_object(behavior.get("trigger"), &["triggerRef"])?;
        let trigger_ref = match default_value(trigger, "triggerRef") {
            None | Some(Value::Null) => Value::Null,
            Some(Value::String(token)) if TOKENS.contains(&token.as_str()) => json!(token),
            _ => return Err(invalid()),
        };
        let motion = optional_object(behavior.get("motion"), &["selectedAppliedActionId"])?;
        let motion_id = match default_value(motion, "selectedAppliedActionId") {
            None | Some(Value::Null) => Value::Null,
            Some(Value::String(id)) if safe_route_id(id) => json!(id),
            _ => return Err(invalid()),
        };
        let duration = optional_object(behavior.get("duration"), &["type", "durationMs"])?;
        if default_value(duration, "type")
            .is_some_and(|value| !value.is_null() && value.as_str() != Some("fixed"))
        {
            return Err(invalid());
        }
        let duration_ms = match default_value(duration, "durationMs") {
            None | Some(Value::Null) => 5000,
            Some(value) => value
                .as_u64()
                .filter(|n| *n <= 300000)
                .ok_or_else(invalid)?,
        };
        let return_target = optional_object(behavior.get("returnTarget"), &["type"])?;
        let return_target = default_value(return_target, "type")
            .filter(|value| !value.is_null())
            .map(|value| value.as_str().ok_or_else(invalid))
            .transpose()?
            .unwrap_or("idle");
        if !["idle", "previous"].contains(&return_target) {
            return Err(invalid());
        }
        let visual = object(
            group.get("visual").ok_or_else(invalid)?,
            &["slotRef", "materials"],
        )?;
        let slot = visual
            .get("slotRef")
            .and_then(Value::as_str)
            .ok_or_else(invalid)?;
        let slot_allowed = match state {
            "idle" => slot == "idle",
            "free-activity" => slot == "free-activity",
            "working" => slot == "working",
            "user-feedback" => {
                ["feedback-head-pat", "feedback-shy", "feedback-phone-call"].contains(&slot)
            }
            "expression" => [
                "expression",
                "expression-singing",
                "expression-crying",
                "expression-angry",
                "expression-happy",
                "expression-sleepy",
                "expression-smug",
                "expression-confused",
            ]
            .contains(&slot),
            _ => false,
        };
        if !slot_allowed {
            return Err(invalid());
        }
        let materials = visual
            .get("materials")
            .and_then(Value::as_array)
            .filter(|materials| !materials.is_empty())
            .ok_or_else(invalid)?;
        material_count += materials.len();
        if material_count > MAX_PLAN_MATERIALS {
            return Err(invalid());
        }
        let mut material_ids = HashSet::new();
        let mut normalized_materials = Vec::new();
        let mut has_required = false;
        for material in materials {
            let material = object(material, &["id", "promptTitle", "prompt", "required"])?;
            let material_id = text(material.get("id"), "", 80, true)?;
            if !safe_asset_id(&material_id) || !material_ids.insert(material_id.clone()) {
                return Err(invalid());
            }
            let prompt_title = text(material.get("promptTitle"), &material_id, 240, true)?;
            let prompt = text(material.get("prompt"), "", 4000, true)?;
            let required = match material.get("required") {
                None => true,
                Some(value) => value.as_bool().ok_or_else(invalid)?,
            };
            has_required |= required;
            normalized_materials.push(json!({"id": material_id, "promptTitle": prompt_title, "prompt": prompt, "required": required}));
        }
        if state == "idle" && !has_required {
            return Err(invalid());
        }
        normalized_groups.push(json!({
            "id": id, "display": {"name": name, "description": description},
            "behavior": {"stateGroupId": state, "trigger": {"triggerRef": trigger_ref}, "motion": {"selectedAppliedActionId": motion_id}, "duration": {"type": "fixed", "durationMs": duration_ms}, "returnTarget": {"type": return_target}},
            "visual": {"slotRef": slot, "materials": normalized_materials},
        }));
    }
    if idle_count != 1 {
        return Err(invalid());
    }
    let empty_routes = Vec::new();
    let routes = match plan.get("routes") {
        None => &empty_routes,
        Some(value) => value
            .as_array()
            .filter(|routes| routes.len() <= 32)
            .ok_or_else(invalid)?,
    };
    let mut route_ids = HashSet::new();
    let mut route_tokens = HashSet::new();
    let mut normalized_routes = Vec::new();
    for route in routes {
        let route = object(route, &["id", "trigger", "selection", "completion"])?;
        let trigger = object(route.get("trigger").ok_or_else(invalid)?, &["token"])?;
        let token = trigger
            .get("token")
            .and_then(Value::as_str)
            .ok_or_else(invalid)?;
        if !TOKENS.contains(&token)
            || token == "scheduler.free-activity"
            || !route_tokens.insert(token)
        {
            return Err(invalid());
        }
        let route_id = route.get("id").filter(|value| !value.is_null());
        let id = text(route_id, &format!("route:{token}"), 128, true)?;
        if !safe_route_id(&id) || !route_ids.insert(id.clone()) {
            return Err(invalid());
        }
        let selection = route.get("selection").ok_or_else(invalid)?;
        let normalized_selection = match selection.get("type").and_then(Value::as_str) {
            Some("single") => {
                let selection = object(selection, &["type", "actionGroupId"])?;
                let target = selection
                    .get("actionGroupId")
                    .and_then(Value::as_str)
                    .filter(|id| ids.contains(*id))
                    .ok_or_else(invalid)?;
                json!({"type": "single", "actionGroupId": target})
            }
            Some("pool") => {
                let selection = object(
                    selection,
                    &["type", "actionGroupIds", "policy", "avoidImmediateRepeat"],
                )?;
                if selection
                    .get("policy")
                    .is_some_and(|value| value.as_str() != Some("shuffle-bag"))
                    || selection
                        .get("avoidImmediateRepeat")
                        .is_some_and(|value| value.as_bool() != Some(true))
                {
                    return Err(invalid());
                }
                let targets = selection
                    .get("actionGroupIds")
                    .and_then(Value::as_array)
                    .filter(|ids| !ids.is_empty() && ids.len() <= 64)
                    .ok_or_else(invalid)?;
                let mut seen = HashSet::new();
                for target in targets {
                    let id = target
                        .as_str()
                        .filter(|id| ids.contains(*id))
                        .ok_or_else(invalid)?;
                    if !seen.insert(id) {
                        return Err(invalid());
                    }
                }
                json!({"type": "pool", "actionGroupIds": targets, "policy": "shuffle-bag", "avoidImmediateRepeat": true})
            }
            _ => return Err(invalid()),
        };
        let completion = optional_object(route.get("completion"), &["type", "target"])?;
        if default_value(completion, "type")
            .is_some_and(|value| !value.is_null() && value.as_str() != Some("return"))
        {
            return Err(invalid());
        }
        let target = default_value(completion, "target")
            .filter(|value| !value.is_null())
            .map(|value| value.as_str().ok_or_else(invalid))
            .transpose()?
            .unwrap_or("idle");
        if !["idle", "previous"].contains(&target) {
            return Err(invalid());
        }
        normalized_routes.push(json!({"id": id, "trigger": {"token": token}, "selection": normalized_selection, "completion": {"type": "return", "target": target}}));
    }
    Ok(
        json!({"format": "z-pet-action-plan", "version": 1, "groups": normalized_groups, "routes": normalized_routes}),
    )
}

pub(crate) fn validate_plan_interaction(profile: &Value, plan: &Value) -> Result<(), String> {
    if let Some(ids) = profile.get("freeActivity").and_then(Value::as_array) {
        let groups = plan["groups"].as_array().ok_or_else(invalid)?;
        for id in ids {
            if !groups.iter().any(|group| {
                group["id"] == *id && group["behavior"]["stateGroupId"] == "free-activity"
            }) {
                return Err(
                    "Hatch interaction profile references an undeclared free-activity group"
                        .to_owned(),
                );
            }
        }
    }
    Ok(())
}

pub(super) fn neutral_minimal_plan() -> Value {
    validate_action_plan(&json!({"format": "z-pet-action-plan", "version": 1, "groups": [{
        "id": "idle", "display": {"name": "静息", "description": "角色自然静息的姿态"},
        "behavior": {"stateGroupId": "idle"}, "visual": {"slotRef": "idle", "materials": [{
            "id": "idle-image", "promptTitle": "静息", "prompt": "保持参考图中的角色外貌、身体结构与画风，角色以自然舒适的姿态静息，完整展示角色，不添加道具或额外动作。"
        }]}
    }]})).expect("built-in neutral plan is valid")
}

pub(super) fn validate_run_action_plan(request: &Value) -> Result<(), String> {
    if let Some(plan) = request.get("actionPlan") {
        let plan = validate_action_plan(plan)?;
        if let Some(profile) = request.get("pet").and_then(|pet| pet.get("interaction")) {
            validate_plan_interaction(profile, &plan)?;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn frozen_action_plan_parity_fixture_v1() {
        let fixture: Value = serde_json::from_str(include_str!(
            "../../../../contracts/hatch-action-plan-parity.v1.json"
        ))
        .unwrap();
        assert_eq!(fixture["version"], 1);
        for case in fixture["cases"].as_array().unwrap() {
            let actual = validate_action_plan(&case["input"]).unwrap_or(Value::Null);
            assert_eq!(actual, case["expected"], "fixture case {}", case["id"]);
        }
    }

    #[test]
    fn expression_pool_materials_respect_the_whole_plan_budget() {
        let mut plan: Value = serde_json::from_str(include_str!(
            "../../../../contracts/hatch-action-plan-expression-pool.v1.json"
        ))
        .unwrap();
        let normalized = validate_action_plan(&plan).unwrap();
        assert_eq!(
            normalized["groups"][1]["visual"]["materials"]
                .as_array()
                .unwrap()
                .len(),
            19
        );
        let materials = (0..127)
            .map(|index| json!({"id": format!("expression-{index}"), "prompt": "Expression"}))
            .collect::<Vec<_>>();
        plan["groups"][1]["visual"]["materials"] = json!(materials);
        assert!(validate_action_plan(&plan).is_ok());
        plan["groups"][1]["visual"]["materials"]
            .as_array_mut()
            .unwrap()
            .push(json!({"id": "extra", "prompt": "Extra"}));
        assert!(validate_action_plan(&plan).is_err());
        let materials = plan["groups"][1]["visual"]["materials"]
            .as_array_mut()
            .unwrap();
        materials.pop();
        for material in materials {
            material["prompt"] = json!("a".repeat(400));
        }
        assert!(validate_action_plan(&plan).is_err());
    }
}
