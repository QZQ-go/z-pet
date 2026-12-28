//! Validation for capabilities, workflow explanations and read-only inventory.
use super::{check_request_fields, valid_result_fields, ParsedAppTool};
use crate::commands::ai::credentials::MAX_AI_CONNECTION_ID_BYTES;
use serde_json::Value;

pub(super) const MAX_CAPABILITY_ENTRIES: usize = 64;
const MAX_ARRAY_ITEMS: usize = 128;

pub(super) fn parse(name: &str, args: &Value) -> Result<ParsedAppTool, &'static str> {
    let fields: &[&str] = match name {
        "app_list_capabilities" => &[],
        "suite_list" => &[],
        "ai_connection_list" => &[],
        "app_explain_workflow" => &["workflow"],
        _ => return Err("unsupported-tool"),
    };
    check_request_fields(args, fields)?;
    let workflow = match name {
        "app_explain_workflow" => match args.get("workflow").and_then(Value::as_str) {
            Some("import-pet-package") => Some("import-pet-package"),
            Some("upgrade-pet-package") => Some("upgrade-pet-package"),
            Some("activate-suite") => Some("activate-suite"),
            _ => return Err("invalid-arguments"),
        },
        _ => None,
    };
    Ok(ParsedAppTool {
        workflow,
        ..Default::default()
    })
}

pub(super) fn valid_success(name: &str, value: &Value, keys: &[&str]) -> bool {
    let allowed: &[&str] = match name {
        "app_list_capabilities" => &[
            "ok",
            "code",
            "toolVersion",
            "appVersion",
            "platform",
            "capabilities",
        ],
        "app_explain_workflow" => &["ok", "code", "workflow", "steps"],
        "suite_list" => &["ok", "code", "suites"],
        "ai_connection_list" => &["ok", "code", "connections"],
        _ => return false,
    };
    let missing_optional_fields = 0;
    if !valid_result_fields(keys, allowed, missing_optional_fields) {
        return false;
    }
    let array = |field: &str, max: usize| -> bool {
        value[field]
            .as_array()
            .is_some_and(|items| items.len() <= max)
    };
    match name {
        "app_list_capabilities" => {
            value["toolVersion"].as_u64().is_some_and(|v| v > 0)
                && value["capabilities"].as_array().is_some_and(|items| {
                    items.len() <= MAX_CAPABILITY_ENTRIES
                        && items.iter().all(|entry| {
                            entry["name"].is_string()
                                && entry["available"].is_boolean()
                                && entry["permissions"].is_string()
                                && entry["sideEffects"].is_string()
                                && entry["reversible"].is_boolean()
                                && (entry["reason"].is_null() || entry["reason"].is_string())
                        })
                })
        }
        "app_explain_workflow" => value["workflow"].is_string() && array("steps", 16),
        "suite_list" => array("suites", MAX_ARRAY_ITEMS),
        "ai_connection_list" => valid_connection_list(&value["connections"]),
        _ => false,
    }
}

fn valid_connection_list(connections: &Value) -> bool {
    let bounded = |value: &Value, max_bytes| {
        value.as_str().is_some_and(|text| {
            !text.is_empty()
                && text.len() <= max_bytes
                && !text
                    .bytes()
                    .any(|byte| matches!(byte, 0..=8 | 11..=12 | 14..=31))
        })
    };
    connections.as_array().is_some_and(|entries| {
        entries.len() <= 32
            && entries.iter().all(|entry| {
                entry.as_object().is_some_and(|fields| {
                    fields.len() == 7
                        && bounded(&entry["connectionId"], MAX_AI_CONNECTION_ID_BYTES)
                        && bounded(&entry["name"], 200)
                        && bounded(&entry["provider"], 64)
                        && fields
                            .get("defaultModel")
                            .is_some_and(|value| value.is_null() || bounded(value, 256))
                        && entry["credentialPresent"].is_boolean()
                        && entry["available"].is_boolean()
                        && fields
                            .get("reason")
                            .is_some_and(|value| value.is_null() || bounded(value, 64))
                })
            })
    })
}
