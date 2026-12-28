//! Validation for Hatch generation plans, task projections and retry actions.
use super::{check_request_fields, optional_path, valid_result_fields, ParsedAppTool};
use serde_json::Value;

pub(super) fn parse(name: &str, args: &Value) -> Result<ParsedAppTool, &'static str> {
    let fields: &[&str] = match name {
        "pet_hatch_start" => &[
            "petName",
            "description",
            "style",
            "idleMotionStyle",
            "referencePath",
            "interactionProfile",
            "actionPlan",
            "generationPlan",
            "projectId",
            "projectPath",
        ],
        "pet_hatch_status" | "pet_hatch_cancel" | "pet_hatch_prepare_install" => &["taskId"],
        "pet_hatch_retry" => &["taskId", "slotId", "retryKind"],
        _ => return Err("unsupported-tool"),
    };
    check_request_fields(args, fields)?;
    let bounded_hatch_text =
        |value: Option<&Value>, max: usize| -> Result<Option<String>, &'static str> {
            match value {
                None | Some(Value::Null) => Ok(None),
                Some(Value::String(value)) => {
                    let trimmed = value.trim();
                    if trimmed.chars().any(|c| c.is_control()) || trimmed.len() > max {
                        Err("invalid-arguments")
                    } else if trimmed.is_empty() {
                        // Optional hatch texts collapse to absent; required
                        // fields reject absence at the required-argument gate.
                        Ok(None)
                    } else {
                        Ok(Some(value.clone()))
                    }
                }
                _ => Err("invalid-arguments"),
            }
        };
    let pet_name = bounded_hatch_text(args.get("petName"), 80)?;
    let project_id = match args.get("projectId") {
        None | Some(Value::Null) => None,
        Some(Value::String(value))
            if crate::commands::assistant::projects::is_safe_component(value) =>
        {
            Some(value.clone())
        }
        _ => return Err("invalid-arguments"),
    };
    let project_path = match args.get("projectPath") {
        None | Some(Value::Null) => None,
        Some(Value::String(value))
            if !value.is_empty()
                && value.len() <= 4096
                && !value.contains('\0')
                && !value.chars().any(char::is_control) =>
        {
            Some(value.clone())
        }
        _ => return Err("invalid-arguments"),
    };
    let hatch_description = bounded_hatch_text(args.get("description"), 500)?;
    let style = bounded_hatch_text(args.get("style"), 240)?;
    let idle_motion_style = match args.get("idleMotionStyle") {
        None => None,
        Some(Value::String(value)) if matches!(value.as_str(), "sway" | "vertical") => {
            Some(value.clone())
        }
        _ => return Err("invalid-arguments"),
    };
    let hatch_task_id = optional_task_id(args.get("taskId"))?;
    let hatch_slot_id = optional_slot_id(args.get("slotId"))?;
    let hatch_retry_kind = match args.get("retryKind") {
        None => None,
        Some(Value::String(kind))
            if matches!(
                kind.as_str(),
                "retry-slot" | "resume-submission" | "rerun-qa" | "repackage"
            ) =>
        {
            Some(kind.clone())
        }
        _ => return Err("invalid-arguments"),
    };
    let reference_path = optional_path(args.get("referencePath"))?;
    let interaction_profile = match args.get("interactionProfile") {
        None | Some(Value::Null) => None,
        Some(profile) => Some(
            crate::commands::hatch_tasks::interaction::validate_interaction_profile(profile)
                .map_err(|_| "invalid-arguments")?,
        ),
    };
    let action_plan = match args.get("actionPlan") {
        None | Some(Value::Null) => None,
        Some(plan) => {
            let normalized = crate::commands::hatch_tasks::action_plan::validate_action_plan(plan)
                .map_err(|_| "invalid-arguments")?;
            if let Some(profile) = interaction_profile.as_ref() {
                crate::commands::hatch_tasks::action_plan::validate_plan_interaction(
                    profile,
                    &normalized,
                )
                .map_err(|_| "invalid-arguments")?;
            }
            Some(normalized)
        }
    };
    let generation_plan = match args.get("generationPlan") {
        None | Some(Value::Null) => None,
        Some(plan) => Some(
            crate::commands::hatch_tasks::generation_plan::validate(
                plan,
                action_plan.as_ref().ok_or("invalid-arguments")?,
                false,
            )
            .map_err(|_| "invalid-arguments")?,
        ),
    };
    if action_plan.is_none()
        && interaction_profile
            .as_ref()
            .and_then(|profile| profile.get("freeActivity"))
            .and_then(Value::as_array)
            .is_some_and(|groups| !groups.is_empty())
    {
        return Err("invalid-arguments");
    }
    match name {
        "pet_hatch_start"
            if pet_name.is_none()
                || (reference_path.is_none() && generation_plan.is_none())
                || (project_id.is_some() && project_path.is_some()) =>
        {
            return Err("invalid-arguments");
        }
        "pet_hatch_status" | "pet_hatch_cancel" | "pet_hatch_prepare_install"
            if hatch_task_id.is_none() =>
        {
            return Err("invalid-arguments")
        }
        "pet_hatch_retry"
            if hatch_task_id.is_none()
                || hatch_retry_kind.is_none()
                || matches!(
                    hatch_retry_kind.as_deref(),
                    Some("retry-slot" | "resume-submission")
                ) != hatch_slot_id.is_some() =>
        {
            return Err("invalid-arguments");
        }
        _ => {}
    }
    Ok(ParsedAppTool {
        pet_name,
        project_id,
        project_path,
        hatch_description,
        style,
        idle_motion_style,
        hatch_task_id,
        hatch_slot_id,
        hatch_retry_kind,
        reference_path,
        interaction_profile,
        action_plan,
        generation_plan,
        ..Default::default()
    })
}

pub(super) fn valid_success(name: &str, value: &Value, keys: &[&str]) -> bool {
    let allowed: &[&str] = match name {
        "pet_hatch_start" => &[
            "ok",
            "code",
            "taskId",
            "status",
            "phase",
            "petName",
            "projectId",
            "projectPath",
        ],
        "pet_hatch_retry" => &["ok", "code", "taskId", "status", "phase", "petName"],
        "pet_hatch_status" | "pet_hatch_cancel" => &["ok", "code", "task"],
        "pet_hatch_prepare_install" => &[
            "ok",
            "code",
            "requestId",
            "sourceKind",
            "payloadBytes",
            "payloadSha256",
        ],
        _ => return false,
    };
    // Older host requests have no project. New project fields are paired.
    let missing_optional_fields = if name == "pet_hatch_start"
        && value.get("projectId").is_none()
        && value.get("projectPath").is_none()
    {
        2
    } else {
        0
    };
    if !valid_result_fields(keys, allowed, missing_optional_fields) {
        return false;
    }
    let bounded = |field: &str, max: usize| -> bool {
        value[field].is_null()
            || value[field]
                .as_str()
                .is_some_and(|text| !text.is_empty() && text.len() <= max)
    };
    match name {
        "pet_hatch_start" | "pet_hatch_retry" => {
            value["taskId"]
                .as_str()
                .is_some_and(|task_id| valid_hatch_task_id(task_id))
                && bounded("status", 32)
                && bounded("phase", 64)
                && bounded("petName", 80)
                && (name != "pet_hatch_start"
                    || (value["projectId"].is_null() && value["projectPath"].is_null())
                    || valid_project_location(&value["projectId"], &value["projectPath"]))
        }
        "pet_hatch_status" | "pet_hatch_cancel" => value["task"].as_object().is_some_and(|task| {
            task.len() <= 11
                && task.keys().all(|key| {
                    matches!(
                        key.as_str(),
                        "taskId"
                            | "status"
                            | "phase"
                            | "petName"
                            | "interaction"
                            | "progress"
                            | "failure"
                            | "artifact"
                            | "availableImages"
                            | "availableImagesTruncated"
                            | "retryActions"
                    )
                })
                && task.get("taskId").is_some_and(Value::is_string)
                && task.get("status").is_some_and(Value::is_string)
                && task.get("phase").is_some_and(Value::is_string)
                && task
                    .get("availableImages")
                    .map_or(true, valid_available_hatch_images)
                && task
                    .get("availableImagesTruncated")
                    .map_or(true, Value::is_boolean)
                && task
                    .get("retryActions")
                    .map_or(true, valid_hatch_retry_actions)
                && (task.get("petName").is_none() || task["petName"].is_string())
                && (task.get("interaction").map_or(true, |interaction| {
                    interaction.is_null()
                        || interaction.as_object().is_some_and(|interaction| {
                            interaction.len() <= 7
                                && interaction
                                    .get("origin")
                                    .and_then(Value::as_str)
                                    .is_some_and(|origin| {
                                        origin == "hatch-profile" || origin == "hatch-default"
                                    })
                                && interaction.values().all(|field| {
                                    field.is_string()
                                        || field.is_null()
                                        || field.as_array().is_some_and(|items| items.len() <= 20)
                                })
                        })
                }))
                && (task
                    .get("progress")
                    .map_or(true, |v| v.is_null() || v.is_object()))
                && (task
                    .get("failure")
                    .map_or(true, |v| v.is_null() || v.is_object()))
                && (task
                    .get("artifact")
                    .map_or(true, |v| v.is_null() || v.is_object()))
        }),
        "pet_hatch_prepare_install" => {
            value["requestId"].is_string()
                && value["sourceKind"].as_str() == Some("zpet")
                && value["payloadBytes"]
                    .as_u64()
                    .is_some_and(|bytes| bytes > 0)
                && value["payloadSha256"].as_str().is_some_and(|hash| {
                    hash.len() == 64 && hash.chars().all(|c| c.is_ascii_hexdigit())
                })
        }
        _ => false,
    }
}

pub(super) fn optional_task_id(value: Option<&Value>) -> Result<Option<String>, &'static str> {
    match value {
        None | Some(Value::Null) => Ok(None),
        Some(Value::String(value)) if valid_hatch_task_id(value) => Ok(Some(value.clone())),
        _ => Err("invalid-arguments"),
    }
}

pub(super) fn optional_slot_id(value: Option<&Value>) -> Result<Option<String>, &'static str> {
    match value {
        None => Ok(None),
        Some(Value::String(value)) if valid_hatch_slot_id(value) => Ok(Some(value.clone())),
        _ => Err("invalid-arguments"),
    }
}

/// Hatch task ids are opaque `hatch-<hex>` tokens shared by the parser and
/// the result validator.
fn valid_hatch_task_id(task_id: &str) -> bool {
    task_id.len() > 6
        && task_id.len() <= 96
        && task_id.starts_with("hatch-")
        && task_id[6..].chars().all(|c| c.is_ascii_hexdigit())
}

/// 工程结果字段成对出现：ID 是目录名，位置是工作区相对路径或绝对路径，并以同一个
/// 目录名结尾。
fn valid_project_location(id: &Value, path: &Value) -> bool {
    let (Some(id), Some(path)) = (id.as_str(), path.as_str()) else {
        return false;
    };
    crate::commands::assistant::projects::is_safe_component(id)
        && path.len() <= 4096
        && !path.contains('\\')
        && !path.chars().any(char::is_control)
        && !path
            .strip_prefix('/')
            .unwrap_or(path)
            .split('/')
            .any(|segment| segment.is_empty() || segment == "..")
        && path.rsplit('/').next() == Some(id)
}

pub(super) fn valid_hatch_slot_id(slot_id: &str) -> bool {
    !slot_id.is_empty()
        && slot_id.len() <= 161
        && slot_id.as_bytes()[0].is_ascii_alphanumeric()
        && slot_id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.' | '~' | ':'))
}

fn valid_available_hatch_images(value: &Value) -> bool {
    value.as_array().is_some_and(|images| {
        images.len() <= 16
            && images.iter().all(|image| {
                image.as_object().is_some_and(|entry| {
                    entry.len() == 5
                        && entry.keys().all(|key| {
                            matches!(
                                key.as_str(),
                                "slotId" | "stage" | "bytes" | "sha256" | "mediaType"
                            )
                        })
                }) && image["slotId"].as_str().is_some_and(valid_hatch_slot_id)
                    && matches!(image["stage"].as_str(), Some("raw" | "final"))
                    && image["bytes"]
                        .as_u64()
                        .is_some_and(|n| n > 0 && n <= 8 * 1024 * 1024)
                    && image["sha256"].as_str().is_some_and(|hash| {
                        hash.len() == 64
                            && hash
                                .chars()
                                .all(|c| c.is_ascii_digit() || matches!(c, 'a'..='f'))
                    })
                    && matches!(
                        image["mediaType"].as_str(),
                        Some("image/png" | "image/jpeg" | "image/webp")
                    )
            })
    })
}

fn valid_hatch_retry_actions(value: &Value) -> bool {
    value.as_array().is_some_and(|actions| {
        actions.len() <= 16
            && actions.iter().all(|action| {
                action.as_object().is_some_and(|action| {
                    let kind = action.get("kind").and_then(Value::as_str);
                    let slot_id = action.get("slotId").and_then(Value::as_str);
                    let id = action.get("id").and_then(Value::as_str);
                    let has_slot = matches!(kind, Some("retry-slot" | "resume-submission"));
                    let id_matches_target = match kind {
                        Some("retry-slot") => {
                            slot_id.map(|slot| format!("retry-slot:{slot}")).as_deref() == id
                        }
                        Some("resume-submission") => {
                            slot_id
                                .map(|slot| format!("resume-submission:{slot}"))
                                .as_deref()
                                == id
                        }
                        Some("rerun-qa" | "repackage") => id == kind,
                        _ => false,
                    };
                    action.len() == if has_slot { 3 } else { 2 }
                        && id.is_some_and(|id| {
                            !id.is_empty() && id.len() <= 256 && !id.chars().any(char::is_control)
                        })
                        && id_matches_target
                        && if has_slot {
                            slot_id.is_some_and(valid_hatch_slot_id)
                        } else {
                            slot_id.is_none() && matches!(kind, Some("rerun-qa" | "repackage"))
                        }
                })
            })
    })
}
