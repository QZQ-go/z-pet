//! Validation for authoring readiness and image handoff from supported sources.
use super::{
    authoring, check_request_fields, hatch_contract, optional_id, optional_path, valid_id,
    valid_result_fields, ParsedAppTool,
};
use serde_json::Value;

pub(super) fn parse(name: &str, args: &Value) -> Result<ParsedAppTool, &'static str> {
    let fields: &[&str] = match name {
        "authoring_check" => &["imageProvider"],
        "authoring_attach_image" => &[
            "attachmentId",
            "storageRef",
            "path",
            "hatchTaskId",
            "slotId",
        ],
        _ => return Err("unsupported-tool"),
    };
    check_request_fields(args, fields)?;
    if name == "authoring_check" {
        let image_provider = match args.get("imageProvider") {
            None => None,
            Some(provider) => Some(
                authoring::validate_image_provider(provider).map_err(|_| "invalid-arguments")?,
            ),
        };
        return Ok(ParsedAppTool {
            image_provider,
            ..Default::default()
        });
    }
    let attachment_id = optional_id(args.get("attachmentId"))?;
    let attachment_storage_ref = match args.get("storageRef") {
        None | Some(Value::Null) => None,
        Some(Value::String(value))
            if !value.is_empty()
                && value.len() <= 512
                && !value.contains('\0')
                && !value.chars().any(char::is_control) =>
        {
            Some(value.clone())
        }
        _ => return Err("invalid-arguments"),
    };
    let hatch_task_id = hatch_contract::optional_task_id(args.get("hatchTaskId"))?;
    let hatch_slot_id = hatch_contract::optional_slot_id(args.get("slotId"))?;
    let payload_path = optional_path(args.get("path"))?;
    if args
        .as_object()
        .is_some_and(|object| object.values().any(Value::is_null))
    {
        return Err("invalid-arguments");
    }
    let attachment = attachment_id.is_some()
        && attachment_storage_ref.is_some()
        && payload_path.is_none()
        && hatch_task_id.is_none()
        && hatch_slot_id.is_none();
    let external = attachment_id.is_none()
        && attachment_storage_ref.is_none()
        && hatch_task_id.is_none()
        && hatch_slot_id.is_none()
        && payload_path
            .as_ref()
            .is_some_and(|path| !path.chars().any(char::is_control));
    let hatch = hatch_task_id.is_some()
        && hatch_slot_id.is_some()
        && attachment_id.is_none()
        && attachment_storage_ref.is_none()
        && payload_path.is_none();
    if !attachment && !external && !hatch {
        return Err("invalid-arguments");
    }
    Ok(ParsedAppTool {
        attachment_id,
        attachment_storage_ref,
        hatch_task_id,
        hatch_slot_id,
        payload_path,
        ..Default::default()
    })
}

pub(super) fn valid_success(name: &str, value: &Value, keys: &[&str]) -> bool {
    let allowed: &[&str] = match name {
        "authoring_check" => &["ok", "code", "readinessVersion", "phases"],
        "authoring_attach_image" => &[
            "ok",
            "code",
            "attachmentId",
            "artifactPath",
            "sha256",
            "bytes",
            "mediaType",
            "slotId",
            "stage",
        ],
        _ => return false,
    };
    let missing_optional_fields = if name == "authoring_attach_image"
        && value.get("slotId").is_none()
        && value.get("stage").is_none()
    {
        2
    } else {
        0
    };
    if !valid_result_fields(keys, allowed, missing_optional_fields) {
        return false;
    }
    match name {
        "authoring_check" => {
            value["readinessVersion"].as_u64() == Some(authoring::AUTHORING_READINESS_VERSION)
                && value["phases"].as_array().is_some_and(|phases| {
                    phases.len() == authoring::AUTHORING_PHASES.len()
                        && phases
                            .iter()
                            .zip(authoring::AUTHORING_PHASES)
                            .all(|(phase, expected)| authoring::valid_phase(expected, phase))
                })
        }
        "authoring_attach_image" => {
            value["attachmentId"].as_str().is_some_and(valid_id)
                && match (value.get("slotId"), value.get("stage")) {
                    (None, None) => true,
                    (Some(slot), Some(stage)) => {
                        slot.as_str()
                            .is_some_and(hatch_contract::valid_hatch_slot_id)
                            && matches!(stage.as_str(), Some("raw" | "final"))
                    }
                    _ => false,
                }
                && value["artifactPath"].as_str().is_some_and(|path| {
                    path.starts_with("authoring/inputs/")
                        && path.len() <= 512
                        && !path.contains('\\')
                        && !path.contains("..")
                })
                && value["sha256"].as_str().is_some_and(|hash| {
                    hash.len() == 64
                        && hash
                            .chars()
                            .all(|c| c.is_ascii_digit() || matches!(c, 'a'..='f'))
                })
                && value["bytes"]
                    .as_u64()
                    .is_some_and(|n| n > 0 && n <= 8 * 1024 * 1024)
                && matches!(
                    value["mediaType"].as_str(),
                    Some("image/png" | "image/jpeg" | "image/webp")
                )
        }
        _ => false,
    }
}
