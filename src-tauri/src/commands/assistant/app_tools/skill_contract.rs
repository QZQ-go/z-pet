//! Validation for Skill registry queries, bounded resources and script runs.
use super::{check_request_fields, optional_path, skill_run, valid_result_fields, ParsedAppTool};
use serde_json::Value;
use std::path::Path;

pub(super) const MAX_SKILL_BODY_BYTES: usize = 48 * 1024;
const MAX_SKILL_REFERENCE_BYTES: usize = 16 * 1024;
const MAX_SKILL_ENTRY_BYTES: u64 = 256 * 1024;

pub(super) fn parse(name: &str, args: &Value) -> Result<ParsedAppTool, &'static str> {
    let fields: &[&str] = match name {
        "skills_list" => &[],
        "skills_load" => &["skillId", "offset", "expectedFingerprint"],
        "skills_read_reference" => &[
            "skillId",
            "path",
            "offset",
            "limit",
            "expectedHash",
            "expectedFingerprint",
        ],
        "skills_set_external_discovery" => &["enabled"],
        "skill_run" => &[
            "skillId",
            "revision",
            "entrypoint",
            "args",
            "resources",
            "runtime",
            "timeout",
            "inputs",
            "project",
        ],
        _ => return Err("unsupported-tool"),
    };
    check_request_fields(args, fields)?;
    let valid_skill_id_arg = |value: Option<&Value>| -> Result<Option<String>, &'static str> {
        match value {
            None | Some(Value::Null) => Ok(None),
            Some(Value::String(value)) if crate::commands::skills::valid_skill_id(value) => {
                Ok(Some(value.clone()))
            }
            _ => Err("invalid-arguments"),
        }
    };
    let skill_id = valid_skill_id_arg(args.get("skillId"))?;
    if name == "skill_run" {
        return parse_run(args, skill_id);
    }
    let skill_offset_bounds = if name == "skills_load" {
        0..=MAX_SKILL_ENTRY_BYTES
    } else {
        1..=100_000_000
    };
    let skill_offset = match args.get("offset") {
        None => None,
        Some(Value::Null) => return Err("invalid-arguments"),
        Some(Value::Number(value)) => value
            .as_u64()
            .filter(|value| skill_offset_bounds.contains(value))
            .and_then(|value| usize::try_from(value).ok())
            .ok_or("invalid-arguments")
            .map(Some)?,
        _ => return Err("invalid-arguments"),
    };
    let reference_limit = match args.get("limit") {
        None => None,
        Some(Value::Null) => return Err("invalid-arguments"),
        Some(Value::Number(value)) => value
            .as_u64()
            .and_then(|value| usize::try_from(value).ok())
            .filter(|value| (1..=100_000).contains(value))
            .ok_or("invalid-arguments")
            .map(Some)?,
        _ => return Err("invalid-arguments"),
    };
    let hash_arg = |field| match args.get(field) {
        None => Ok(None),
        Some(Value::String(value)) if valid_skill_hash(value) => Ok(Some(value.clone())),
        _ => Err("invalid-arguments"),
    };
    let reference_expected_hash = hash_arg("expectedHash")?;
    let skill_expected_fingerprint = hash_arg("expectedFingerprint")?;
    let payload_path = optional_path(args.get("path"))?;
    if name == "skills_read_reference"
        && (skill_id.is_none()
            || payload_path.is_none()
            || !payload_path.as_deref().is_some_and(valid_reference_path)
            || skill_offset.is_some_and(|offset| offset > 1) && reference_expected_hash.is_none())
    {
        return Err("invalid-arguments");
    }
    let enabled = match args.get("enabled") {
        None | Some(Value::Null) => None,
        Some(Value::Bool(value)) => Some(*value),
        _ => return Err("invalid-arguments"),
    };
    match name {
        "skills_load"
            if skill_id.is_none()
                || skill_offset.is_some() != skill_expected_fingerprint.is_some() =>
        {
            return Err("invalid-arguments");
        }
        "skills_set_external_discovery" if enabled.is_none() => {
            return Err("invalid-arguments");
        }
        _ => {}
    }
    Ok(ParsedAppTool {
        skill_id,
        payload_path,
        skill_offset,
        reference_limit,
        reference_expected_hash,
        skill_expected_fingerprint,
        enabled,
        ..Default::default()
    })
}

fn parse_run(args: &Value, skill_id: Option<String>) -> Result<ParsedAppTool, &'static str> {
    let skill_revision = match args.get("revision") {
        None | Some(Value::Null) => None,
        Some(Value::String(value))
            if value.len() == 64
                && value
                    .chars()
                    .all(|c| c.is_ascii_digit() || matches!(c, 'a'..='f')) =>
        {
            Some(value.to_ascii_lowercase())
        }
        _ => return Err("invalid-arguments"),
    };
    let entrypoint = match args.get("entrypoint") {
        None | Some(Value::Null) => None,
        Some(Value::String(value)) if skill_run::valid_entrypoint(value) => Some(value.clone()),
        _ => return Err("invalid-arguments"),
    };
    let script_args = match args.get("args") {
        None | Some(Value::Null) => Vec::new(),
        Some(Value::Array(items)) if items.len() <= skill_run::MAX_SCRIPT_ARGS => {
            let mut parsed = Vec::with_capacity(items.len());
            for item in items {
                let Some(value) = item.as_str() else {
                    return Err("invalid-arguments");
                };
                if value.len() > 4096 || value.contains('\0') {
                    return Err("invalid-arguments");
                }
                parsed.push(value.to_owned());
            }
            parsed
        }
        _ => return Err("invalid-arguments"),
    };
    let resources = match args.get("resources") {
        None | Some(Value::Null) => Vec::new(),
        Some(Value::Array(items)) if items.len() <= skill_run::MAX_RESOURCE_ARGS => {
            let mut parsed = Vec::with_capacity(items.len());
            for item in items {
                let Some(value) = item.as_str() else {
                    return Err("invalid-arguments");
                };
                if !skill_run::valid_relative_path(value) {
                    return Err("invalid-arguments");
                }
                parsed.push(value.to_owned());
            }
            parsed
        }
        _ => return Err("invalid-arguments"),
    };
    // The optional project points at an existing authoring project.
    let project_path = match args.get("project") {
        None | Some(Value::Null) => None,
        Some(Value::String(value)) if skill_run::valid_project_reference(value) => {
            Some(value.clone())
        }
        _ => return Err("invalid-arguments"),
    };
    // Workspace inputs handed to the script: artifacts under the pet's own
    // authoring/inputs handoff directory (ZP-2026-0158 D) or, in project
    // mode, regular files inside the target project.
    let inputs = match args.get("inputs") {
        None | Some(Value::Null) => Vec::new(),
        Some(Value::Array(items)) if items.len() <= skill_run::MAX_INPUT_ARGS => {
            let mut parsed = Vec::with_capacity(items.len());
            for item in items {
                let Some(value) = item.as_str() else {
                    return Err("invalid-arguments");
                };
                let inside_external_project = project_path
                    .as_deref()
                    .filter(|project| Path::new(project).is_absolute())
                    .is_some_and(|project| {
                        value
                            .strip_prefix(project)
                            .and_then(|rest| rest.strip_prefix('/'))
                            .is_some_and(skill_run::valid_relative_path)
                    });
                if !(skill_run::valid_input_path(value)
                    || skill_run::valid_project_input_path(value)
                    || inside_external_project)
                {
                    return Err("invalid-arguments");
                }
                parsed.push(value.to_owned());
            }
            parsed
        }
        _ => return Err("invalid-arguments"),
    };
    let skill_runtime = match args.get("runtime") {
        None | Some(Value::Null) => None,
        Some(Value::String(value)) if matches!(value.as_str(), "node" | "python") => {
            Some(value.clone())
        }
        _ => return Err("invalid-arguments"),
    };
    let timeout_secs = match args.get("timeout") {
        None | Some(Value::Null) => None,
        Some(Value::Number(value)) => value
            .as_u64()
            .filter(|value| (1..=skill_run::MAX_TIMEOUT_SECS).contains(value))
            .map(Some)
            .ok_or("invalid-arguments")?,
        _ => return Err("invalid-arguments"),
    };
    if skill_id.is_none() || skill_revision.is_none() || entrypoint.is_none() {
        return Err("invalid-arguments");
    }
    Ok(ParsedAppTool {
        skill_id,
        skill_revision,
        entrypoint,
        script_args,
        resources,
        project_path,
        inputs,
        skill_runtime,
        timeout_secs,
        ..Default::default()
    })
}

pub(super) fn valid_success(name: &str, value: &Value, keys: &[&str]) -> bool {
    let allowed: &[&str] = match name {
        "skills_list" => &[
            "ok",
            "code",
            "externalDiscovery",
            "skills",
            "sources",
            "omittedCount",
        ],
        "skills_load" => &[
            "ok",
            "code",
            "skillId",
            "name",
            "description",
            "sourceKind",
            "diagnostic",
            "fingerprint",
            "body",
            "bodyTruncated",
            "nextOffset",
        ],
        "skills_read_reference" => &[
            "ok",
            "code",
            "skillId",
            "path",
            "fingerprint",
            "hash",
            "content",
            "totalLines",
            "nextOffset",
            "truncated",
        ],
        "skills_set_external_discovery" => &["ok", "code", "externalDiscovery"],
        "skill_run" => &[
            "ok",
            "code",
            "skillId",
            "revision",
            "runtime",
            "entrypoint",
            "runDirectory",
            "exitCode",
            "durationMs",
            "content",
            "truncated",
            "resourceCount",
            "projectPath",
        ],
        _ => return false,
    };
    // Legacy runs may omit their project, and untruncated skill lists may omit omissions.
    let missing_optional_fields = usize::from(
        (name == "skill_run" && value.get("projectPath").is_none())
            || (name == "skills_list" && value.get("omittedCount").is_none()),
    );
    if !valid_result_fields(keys, allowed, missing_optional_fields) {
        return false;
    }
    let array = |field: &str, max: usize| -> bool {
        value[field]
            .as_array()
            .is_some_and(|items| items.len() <= max)
    };
    match name {
        "skills_list" => {
            value["externalDiscovery"].is_boolean()
                && value.get("omittedCount").is_none_or(|count| {
                    count
                        .as_u64()
                        .is_some_and(|count| (1..=9_007_199_254_740_991).contains(&count))
                })
                && value["skills"].as_array().is_some_and(|items| {
                    items.len() <= 512
                        && items.iter().all(|entry| {
                            entry["skillId"].is_string()
                                && entry["name"].is_string()
                                && entry["description"].is_string()
                                && entry["sourceKind"].is_string()
                                && entry["diagnostic"].is_string()
                                && entry["hasScripts"].is_boolean()
                        })
                })
                && array("sources", 32)
        }
        "skills_load" => {
            let text = |field: &str, max: usize| {
                value[field].as_str().is_some_and(|value| {
                    !value.is_empty() && value.len() <= max && !value.chars().any(|c| {
                        matches!(c, '\u{0}'..='\u{8}' | '\u{b}' | '\u{c}' | '\u{e}'..='\u{1f}')
                    })
                })
            };
            value["skillId"]
                .as_str()
                .is_some_and(crate::commands::skills::valid_skill_id)
                && text("name", 96)
                && text("description", 1024)
                && value["sourceKind"]
                    .as_str()
                    .is_some_and(|kind| matches!(kind, "builtin" | "import" | "global"))
                && value["diagnostic"] == "ready"
                && value["fingerprint"].as_str().is_some_and(valid_skill_hash)
                && value["body"].as_str().is_some_and(|body| {
                    body.len() <= MAX_SKILL_BODY_BYTES
                        && !body
                            .chars()
                            .any(|c| c.is_ascii_control() && !matches!(c, '\t' | '\n' | '\r'))
                })
                && match value["bodyTruncated"].as_bool() {
                    Some(true) => value["nextOffset"].as_u64().is_some_and(|offset| {
                        offset >= value["body"].as_str().unwrap_or_default().len() as u64
                            && (1..=MAX_SKILL_ENTRY_BYTES).contains(&offset)
                            && value["body"].as_str().is_some_and(|body| !body.is_empty())
                    }),
                    Some(false) => value.get("nextOffset") == Some(&Value::Null),
                    None => false,
                }
        }
        "skills_read_reference" => {
            let text = |field: &str, max: usize| {
                value[field].as_str().is_some_and(|value| {
                    !value.is_empty()
                        && value.len() <= max
                        && !value.chars().any(|c| {
                            matches!(c, '\u{0}'..='\u{8}' | '\u{b}' | '\u{c}' | '\u{e}'..='\u{1f}')
                        })
                })
            };
            value["skillId"]
                .as_str()
                .is_some_and(crate::commands::skills::valid_skill_id)
                && text("path", 4096)
                && value["path"].as_str().is_some_and(valid_reference_path)
                && text("fingerprint", 64)
                && value["fingerprint"].as_str().is_some_and(|hash| {
                    hash.len() == 64
                        && hash
                            .chars()
                            .all(|c| c.is_ascii_digit() || matches!(c, 'a'..='f'))
                })
                && value["hash"].as_str().is_some_and(|hash| {
                    hash.len() == 64
                        && hash
                            .chars()
                            .all(|c| c.is_ascii_digit() || matches!(c, 'a'..='f'))
                })
                && value["content"].as_str().is_some_and(|content| {
                    content.len() <= MAX_SKILL_REFERENCE_BYTES
                        && !content
                            .chars()
                            .any(|c| c.is_ascii_control() && !matches!(c, '\t' | '\n' | '\r'))
                })
                && value["totalLines"]
                    .as_u64()
                    .is_some_and(|lines| lines <= 100_000_000)
                && value["truncated"].is_boolean()
                && if value["truncated"] == true {
                    value["nextOffset"].as_u64().is_some_and(|offset| {
                        offset >= 1
                            && value["totalLines"]
                                .as_u64()
                                .is_some_and(|lines| offset <= lines)
                    })
                } else {
                    value["nextOffset"].is_null()
                }
        }
        "skills_set_external_discovery" => value["externalDiscovery"].is_boolean(),
        "skill_run" => {
            let hex64 = |field: &str| {
                value[field].as_str().is_some_and(|hash| {
                    hash.len() == 64
                        && hash
                            .chars()
                            .all(|c| c.is_ascii_digit() || matches!(c, 'a'..='f'))
                })
            };
            value["skillId"]
                .as_str()
                .is_some_and(crate::commands::skills::valid_skill_id)
                && hex64("revision")
                && matches!(value["runtime"].as_str(), Some("node" | "python"))
                && value["entrypoint"]
                    .as_str()
                    .is_some_and(skill_run::valid_entrypoint)
                && value["runDirectory"].as_str().is_some_and(|directory| {
                    directory.starts_with("authoring/")
                        && directory.len() <= 512
                        && !directory.contains('\\')
                        && !directory.chars().any(char::is_control)
                })
                && (value["projectPath"].is_null()
                    || value["projectPath"]
                        .as_str()
                        .is_some_and(valid_project_path))
                && (value["exitCode"].is_null()
                    || value["exitCode"]
                        .as_i64()
                        .is_some_and(|code| (0..=255).contains(&code)))
                && value["durationMs"]
                    .as_u64()
                    .is_some_and(|ms| ms <= skill_run::MAX_TIMEOUT_SECS * 1000)
                && value["content"].as_str().is_some_and(|content| {
                    content.len() <= 32 * 1024 + 16 * 1024
                        && !content
                            .chars()
                            .any(|c| c.is_ascii_control() && !matches!(c, '\t' | '\n' | '\r'))
                })
                && value["truncated"].is_boolean()
                && value["resourceCount"]
                    .as_u64()
                    .is_some_and(|count| count <= 1024)
        }
        _ => false,
    }
}

pub(super) fn valid_too_large(value: &Value, keys: &[&str]) -> bool {
    keys.len() == 4
        && value["entryBytes"]
            .as_u64()
            .is_some_and(|bytes| bytes > MAX_SKILL_ENTRY_BYTES && bytes <= 9_007_199_254_740_991)
        && value["maxEntryBytes"].as_u64() == Some(MAX_SKILL_ENTRY_BYTES)
}

fn valid_skill_hash(hash: &str) -> bool {
    hash.len() == 64
        && hash
            .bytes()
            .all(|byte| byte.is_ascii_digit() || matches!(byte, b'a'..=b'f'))
}

/// 工程位置：工作区相对路径（`/` 分隔，不含 `..` 或空段）或绝对路径。
fn valid_project_path(path: &str) -> bool {
    !path.is_empty()
        && path.len() <= 4096
        && !path.contains('\\')
        && !path.chars().any(char::is_control)
        && !path
            .strip_prefix('/')
            .unwrap_or(path)
            .split('/')
            .any(|segment| segment.is_empty() || segment == "..")
        && (Path::new(path).is_absolute() || skill_run::valid_relative_path(path))
}

fn valid_reference_path(path: &str) -> bool {
    let mut parts = path.split('/');
    matches!(parts.next(), Some("references"))
        && parts.clone().next().is_some()
        && !path.contains('\\')
        && !path.contains(':')
        && !path.chars().any(char::is_control)
        && !parts
            .clone()
            .any(|part| part.is_empty() || part == "." || part == "..")
        && matches!(
            Path::new(path)
                .extension()
                .and_then(|extension| extension.to_str())
                .map(str::to_ascii_lowercase)
                .as_deref(),
            Some("md" | "markdown" | "txt")
        )
}
