//! Validation for package choices, inbox handoffs, install receipts and suite activation.
use super::{
    check_request_fields, optional_id, optional_path, valid_id, valid_result_fields,
    PackagePickerKind, ParsedAppTool,
};
use serde_json::Value;

pub(super) fn parse(name: &str, args: &Value) -> Result<ParsedAppTool, &'static str> {
    let fields: &[&str] = match name {
        "inbox_status" => &[],
        "suite_package_status" => &["operationId"],
        "suite_package_select" => &["path", "sourceKind"],
        "suite_package_inspect" | "suite_package_preview_install" => &["requestId"],
        "suite_package_install" => &["requestId", "path"],
        "suite_package_upgrade" => &["requestId", "path", "suiteId"],
        "suite_package_restore" => &["suiteId"],
        "suite_activate" => &["suiteId"],
        _ => return Err("unsupported-tool"),
    };
    check_request_fields(args, fields)?;
    let request_id = optional_id(args.get("requestId"))?;
    // `suite_package_status` uses the install job identity in the shared request-id field.
    let request_id = match name {
        "suite_package_status" => optional_id(args.get("operationId"))?.or(request_id),
        _ => request_id,
    };
    let suite_id = optional_id(args.get("suiteId"))?;
    if matches!(name, "suite_package_upgrade" | "suite_package_restore")
        && suite_id.as_deref() == Some(crate::BUILTIN_PET_SUITE_ID)
    {
        return Err("suite-protected");
    }
    let payload_path = optional_path(args.get("path"))?;
    let source_kind = if name == "suite_package_select" {
        match (args.get("path"), args.get("sourceKind")) {
            (None, None) => Some(PackagePickerKind::File),
            (None, Some(value)) => {
                Some(serde_json::from_value(value.clone()).map_err(|_| "invalid-arguments")?)
            }
            (Some(Value::String(_)), None) => None,
            _ => return Err("invalid-arguments"),
        }
    } else {
        None
    };
    match name {
        "suite_package_inspect" | "suite_package_preview_install" | "suite_package_status"
            if request_id.is_none() =>
        {
            return Err("invalid-arguments")
        }
        "suite_package_install" if request_id.is_none() && payload_path.is_none() => {
            // A known package path uses the same inbox handoff as a staged request.
            return Err("invalid-arguments");
        }
        "suite_package_upgrade"
            if suite_id.is_none() || (request_id.is_none() && payload_path.is_none()) =>
        {
            return Err("invalid-arguments");
        }
        "suite_package_restore" | "suite_activate" if suite_id.is_none() => {
            return Err("invalid-arguments");
        }
        _ => {}
    }
    Ok(ParsedAppTool {
        request_id,
        suite_id,
        payload_path,
        source_kind,
        ..Default::default()
    })
}

pub(super) fn valid_success(name: &str, value: &Value, keys: &[&str]) -> bool {
    let allowed: &[&str] = match name {
        "inbox_status" => &["ok", "code", "requests"],
        "suite_package_select" => &[
            "ok",
            "code",
            "requestId",
            "sourceKind",
            "payloadBytes",
            "payloadSha256",
        ],
        "suite_package_inspect" => &[
            "ok",
            "code",
            "requestId",
            "packageName",
            "packageId",
            "author",
            "version",
            "assetCount",
            "routeCount",
            "personaSummary",
            "interactionOrigin",
            "interactionRoutes",
            "warnings",
        ],
        "suite_package_preview_install" => &[
            "ok",
            "code",
            "requestId",
            "suiteId",
            "suiteName",
            "assetCount",
            "routeCount",
            "personaImported",
            "knowledgeSkillImported",
            "interactionOrigin",
            "interactionRoutes",
            "risks",
        ],
        "suite_package_install" => &[
            "ok",
            "code",
            "operationId",
            "requestId",
            "status",
            "suiteId",
            "suiteName",
            "assetCount",
        ],
        "suite_package_upgrade" | "suite_package_restore" => &[
            "ok",
            "code",
            "operationId",
            "operationKind",
            "requestId",
            "status",
            "suiteId",
            "suiteName",
            "assetCount",
        ],
        "suite_activate" => &["ok", "code", "suiteId", "previousSuiteId"],
        "suite_package_status" => &[
            "ok",
            "code",
            "operationId",
            "operationKind",
            "status",
            "suiteId",
            "suiteName",
            "assetCount",
            "errorCode",
            "updatedAt",
        ],
        _ => return false,
    };
    let missing_optional_fields =
        usize::from(name == "suite_package_status" && value.get("operationKind").is_none());
    if !valid_result_fields(keys, allowed, missing_optional_fields) {
        return false;
    }
    let bounded = |field: &str, max: usize| -> bool {
        value[field].is_null()
            || value[field]
                .as_str()
                .is_some_and(|text| !text.is_empty() && text.len() <= max)
    };
    let count =
        |field: &str| -> bool { value[field].as_u64().is_some_and(|count| count <= 100_000) };
    let array = |field: &str, max: usize| -> bool {
        value[field]
            .as_array()
            .is_some_and(|items| items.len() <= max)
    };
    match name {
        "inbox_status" => array("requests", 16),
        "suite_package_select" => {
            value["requestId"].is_string()
                && value["sourceKind"]
                    .as_str()
                    .is_some_and(|kind| matches!(kind, "zpet" | "zip" | "directory"))
                && value["payloadBytes"].as_u64().is_some_and(|v| v > 0)
                && value["payloadSha256"].as_str().is_some_and(|hash| {
                    hash.len() == 64 && hash.chars().all(|c| c.is_ascii_hexdigit())
                })
        }
        "suite_package_inspect" => {
            value["requestId"].is_string()
                && value["packageId"].is_string()
                && bounded("packageName", 200)
                && bounded("author", 200)
                && bounded("version", 64)
                && bounded("personaSummary", 1000)
                && count("assetCount")
                && count("routeCount")
                && valid_interaction_routes_result(
                    &value["interactionOrigin"],
                    &value["interactionRoutes"],
                )
                && array("warnings", 16)
        }
        "suite_package_preview_install" => {
            value["requestId"].is_string()
                && (value["suiteId"].is_null() || value["suiteId"].is_string())
                && value["suiteName"].is_string()
                && value["personaImported"].is_boolean()
                && value["knowledgeSkillImported"].is_boolean()
                && count("assetCount")
                && count("routeCount")
                && valid_interaction_routes_result(
                    &value["interactionOrigin"],
                    &value["interactionRoutes"],
                )
                && array("risks", 16)
        }
        "suite_package_install" | "suite_package_upgrade" | "suite_package_restore" => {
            // `committed` carries the real suite facts; `pending` only carries
            // the accepted operation identity and must never be reported as a
            // finished install.
            value["operationId"].as_str().is_some_and(valid_id)
                && (value["requestId"].is_null() || value["requestId"].is_string())
                && (value.get("operationKind").is_none()
                    || value["operationKind"].as_str()
                        == Some(match name {
                            "suite_package_install" => "install",
                            "suite_package_upgrade" => "upgrade",
                            _ => "restore",
                        }))
                && match value["status"].as_str() {
                    Some("committed") => {
                        value["suiteId"].as_str().is_some_and(valid_id)
                            && bounded("suiteName", 200)
                            && count("assetCount")
                    }
                    Some("pending") => {
                        value["suiteId"].is_null()
                            && value["suiteName"].is_null()
                            && value["assetCount"].is_null()
                    }
                    _ => false,
                }
        }
        "suite_activate" => value["suiteId"].is_string() && value["previousSuiteId"].is_string(),
        "suite_package_status" => {
            let status = value["status"].as_str();
            value["operationId"].as_str().is_some_and(valid_id)
                && (value.get("operationKind").is_none()
                    || matches!(
                        value["operationKind"].as_str(),
                        Some("install" | "upgrade" | "restore")
                    ))
                && matches!(
                    status,
                    Some(
                        "received"
                            | "validating"
                            | "queued"
                            | "installing"
                            | "committed"
                            | "failed"
                    )
                )
                && match status {
                    Some("committed") => {
                        value["suiteId"].as_str().is_some_and(valid_id)
                            && bounded("suiteName", 200)
                            && count("assetCount")
                    }
                    _ => {
                        value["suiteId"].is_null()
                            && value["suiteName"].is_null()
                            && value["assetCount"].is_null()
                    }
                }
                && (value["errorCode"].is_null()
                    || value["errorCode"].as_str().is_some_and(|code| {
                        !code.is_empty()
                            && code.len() <= 64
                            && code.chars().enumerate().all(|(index, c)| {
                                c.is_ascii_lowercase()
                                    || c.is_ascii_digit()
                                    || (index > 0 && c == '-')
                            })
                    }))
                && value["updatedAt"].as_u64().is_some()
        }
        _ => false,
    }
}

fn valid_interaction_routes_result(origin: &Value, routes: &Value) -> bool {
    let origin_ok = origin.is_null()
        || origin
            .as_str()
            .is_some_and(|origin| origin == "hatch-profile" || origin == "hatch-default");
    let routes_ok = routes.as_array().is_some_and(|entries| {
        entries.len() <= 16
            && entries.iter().all(|entry| {
                let object = entry.as_object();
                object.is_some_and(|object| {
                    object.len() == 2
                        && object
                            .get("token")
                            .and_then(Value::as_str)
                            .is_some_and(|token| !token.is_empty() && token.len() <= 32)
                        && match object.get("actionGroupId") {
                            Some(Value::Null) => true,
                            Some(Value::String(action_group_id)) => {
                                !action_group_id.is_empty() && action_group_id.len() <= 128
                            }
                            _ => false,
                        }
                })
            })
    });
    origin_ok && routes_ok
}
