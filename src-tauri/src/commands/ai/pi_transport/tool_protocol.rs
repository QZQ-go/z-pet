use super::{
    unavailable, IMAGE_MATERIAL_TOOL_NAMES, PROCESS_TOOL_NAMES, WEB_FETCH_TOOL_NAME,
    WORKER_PROTOCOL_VERSION,
};
use crate::commands::ai::types::{
    AiNativeChatError, OpenAiPetActionSuggestion, PET_ACTION_TOOL_ACTION_TOKENS,
};
use crate::commands::assistant::ImagePayload;
use base64::Engine;
use serde::Deserialize;
use serde_json::{json, Value};

const MAX_TOOL_RESULT_BYTES: usize = 64 * 1024;
// One delivered image rides the tool-result frame beside the JSON envelope.
const MAX_TOOL_IMAGE_FRAME_BYTES: usize = 8 * 1024 * 1024 + 4096;
const MAX_IMAGE_RESULT_NUMBER: u64 = 512 * 1024 * 1024;

#[derive(Debug)]
pub(super) enum PendingToolKind {
    Work,
    Search,
    PetAction,
    App,
}

#[derive(Debug)]
pub(super) struct PendingTool {
    pub(super) id: String,
    pub(super) name: String,
    pub(super) kind: PendingToolKind,
}

fn is_image_tool(name: &str) -> bool {
    matches!(name, "view_image" | "analyze_image")
}

const IMAGE_BUSINESS_FAILURE_CODES: &[&str] = &[
    "private-app-data",
    "not-found",
    "unsupported-image-format",
    "invalid-image",
    "image-too-large",
    "image-encode-failed",
    "invalid-path",
    "unsupported-file-type",
    "is-directory",
    "resource-changed",
    "unsafe-path",
    "symlink-or-invalid-directory",
    "hard-link-not-supported",
    "workspace-unavailable",
    "suite-removed",
    "attachment-not-found",
    "image-analysis-unconfigured",
    "image-analysis-empty",
    "invalid-arguments",
    "content-too-large",
    "io-error",
    "os-permission-denied",
    "user-read-only",
];

pub(super) enum ImageToolReply<'a> {
    ViewSuccess {
        result: &'a Value,
        image: &'a ImagePayload,
    },
    AnalysisSuccess {
        result: &'a Value,
    },
    Failure {
        result: &'a Value,
    },
}

fn valid_image_tool_result(name: &str, value: &Value) -> bool {
    let Some(object) = value.as_object() else {
        return false;
    };
    let code = value["code"].as_str();
    let allowed_fields = [
        "ok",
        "code",
        "path",
        "mimeType",
        "hash",
        "bytes",
        "width",
        "height",
        "sourceWidth",
        "sourceHeight",
        "recordWarning",
        "analysis",
    ];
    if !is_image_tool(name)
        || !value["ok"].is_boolean()
        || code.is_none_or(|code| code.is_empty() || code.len() > 64)
        || object
            .keys()
            .any(|key| !allowed_fields.contains(&key.as_str()))
        || object
            .get("recordWarning")
            .is_some_and(|warning| warning.as_str() != Some("state-write-failed"))
    {
        return false;
    }
    if value["ok"] != true {
        return code.is_some_and(|code| IMAGE_BUSINESS_FAILURE_CODES.contains(&code))
            && object
                .keys()
                .filter(|key| key.as_str() != "recordWarning")
                .count()
                == 2
            && value.get("analysis").is_none();
    }

    let success_code = if name == "view_image" {
        "viewed"
    } else {
        "analyzed"
    };
    code == Some(success_code)
        && value["path"].is_string()
        && matches!(
            value["mimeType"].as_str(),
            Some("image/png" | "image/jpeg" | "image/webp")
        )
        && value["hash"].as_str().is_some_and(|hash| {
            hash.len() == 64
                && hash
                    .bytes()
                    .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte))
        })
        && ["bytes", "width", "height"].iter().all(|field| {
            value[*field]
                .as_u64()
                .is_some_and(|number| (1..=MAX_IMAGE_RESULT_NUMBER).contains(&number))
        })
        && (object.contains_key("sourceWidth") == object.contains_key("sourceHeight"))
        && ["sourceWidth", "sourceHeight"].iter().all(|field| {
            object.get(*field).is_none_or(|value| {
                value
                    .as_u64()
                    .is_some_and(|number| (1..=MAX_IMAGE_RESULT_NUMBER).contains(&number))
            })
        })
        && (name != "analyze_image"
            || value["analysis"]
                .as_str()
                .is_some_and(|text| !text.trim().is_empty() && text.len() <= 48 * 1024))
        && (name == "analyze_image" || value.get("analysis").is_none())
        && serde_json::to_vec(value).is_ok_and(|bytes| bytes.len() <= MAX_TOOL_RESULT_BYTES)
}

fn valid_image_payload(payload: &ImagePayload) -> bool {
    if !matches!(
        payload.mime_type.as_str(),
        "image/png" | "image/jpeg" | "image/webp"
    ) || payload.base64.is_empty()
        || payload.base64.len() > MAX_TOOL_IMAGE_FRAME_BYTES - 4096
    {
        return false;
    }
    let Ok(bytes) = base64::engine::general_purpose::STANDARD.decode(&payload.base64) else {
        return false;
    };
    if bytes.is_empty() || bytes.len() > 5 * 1024 * 1024 {
        return false;
    }
    matches!(
        (image::guess_format(&bytes), payload.mime_type.as_str()),
        (Ok(image::ImageFormat::Png), "image/png")
            | (Ok(image::ImageFormat::Jpeg), "image/jpeg")
            | (Ok(image::ImageFormat::WebP), "image/webp")
    )
}

pub(super) fn parse_image_tool_reply<'a>(
    name: &str,
    result: &'a Value,
    image: Option<&'a ImagePayload>,
) -> Option<ImageToolReply<'a>> {
    if !valid_image_tool_result(name, result) {
        return None;
    }
    match (name, result["ok"].as_bool(), image) {
        ("view_image", Some(true), Some(image))
            if valid_image_payload(image) && image.mime_type == result["mimeType"].as_str()? =>
        {
            Some(ImageToolReply::ViewSuccess { result, image })
        }
        ("view_image", Some(false), None) | ("analyze_image", Some(false), None) => {
            Some(ImageToolReply::Failure { result })
        }
        ("analyze_image", Some(true), None) => Some(ImageToolReply::AnalysisSuccess { result }),
        _ => None,
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct PiPetActionSuggestion {
    action_token: String,
    emotion: Option<String>,
    intensity: Option<String>,
    duration_hint_ms: Option<u64>,
    interrupt_policy: Option<String>,
    fallback_emotion: Option<String>,
    confidence: Option<f64>,
}

pub(super) fn parse_pet_action_suggestion(value: Value) -> Option<OpenAiPetActionSuggestion> {
    let suggestion: PiPetActionSuggestion = serde_json::from_value(value).ok()?;
    if !PET_ACTION_TOOL_ACTION_TOKENS.contains(&suggestion.action_token.as_str())
        || suggestion.emotion.as_deref().is_some_and(|value| {
            !matches!(
                value,
                "happy" | "sad" | "shy" | "confused" | "sleepy" | "neutral"
            )
        })
        || suggestion
            .intensity
            .as_deref()
            .is_some_and(|value| !matches!(value, "low" | "medium" | "high"))
        || suggestion
            .duration_hint_ms
            .is_some_and(|value| !(250..=10_000).contains(&value))
        || suggestion
            .interrupt_policy
            .as_deref()
            .is_some_and(|value| !matches!(value, "never" | "if-idle" | "if-lower-priority"))
        || suggestion.fallback_emotion.as_deref().is_some_and(|value| {
            !matches!(
                value,
                "happy" | "sad" | "shy" | "confused" | "sleepy" | "neutral"
            )
        })
        || suggestion
            .confidence
            .is_some_and(|value| !value.is_finite() || !(0.0..=1.0).contains(&value))
    {
        return None;
    }

    Some(OpenAiPetActionSuggestion {
        action_token: Some(suggestion.action_token),
        emotion: suggestion.emotion,
        intensity: suggestion.intensity,
        duration_hint_ms: suggestion.duration_hint_ms,
        interrupt_policy: suggestion.interrupt_policy,
        fallback_emotion: suggestion.fallback_emotion,
        confidence: suggestion.confidence,
    })
}

pub(super) fn valid_tool_result(kind: &PendingToolKind, name: &str, value: &Value) -> bool {
    let Some(object) = value.as_object() else {
        return false;
    };
    match kind {
        PendingToolKind::Work if is_image_tool(name) => {
            // The image frame is validated alongside this result in reply_tool.
            valid_image_tool_result(name, value)
        }
        PendingToolKind::Work if name == WEB_FETCH_TOOL_NAME => {
            crate::commands::assistant::web_fetch::valid_result(value)
        }
        PendingToolKind::Work if IMAGE_MATERIAL_TOOL_NAMES.contains(&name) => {
            crate::commands::assistant::image_material::valid_result(name, value)
        }
        PendingToolKind::Work if PROCESS_TOOL_NAMES.contains(&name) => {
            crate::commands::assistant::shell::valid_process_result(value)
        }
        PendingToolKind::Work => {
            value["ok"].is_boolean()
                && value["code"]
                    .as_str()
                    .is_some_and(|code| !code.is_empty() && code.len() <= 64)
                && (value["ok"] == true
                    || (matches!(
                        value["code"].as_str(),
                        Some(
                            "command-failed"
                                | "command-timeout"
                                | "cancelled"
                                | "shell-sandbox-unavailable"
                        )
                    ) && value["content"].is_string()
                        && value["timedOut"].is_boolean()
                        && value["truncated"].is_boolean()
                        && (value["exitCode"].is_null() || value["exitCode"].is_i64()))
                    || object
                        .keys()
                        .filter(|key| key.as_str() != "recordWarning")
                        .count()
                        == 2)
                && serde_json::to_vec(value).is_ok_and(|bytes| bytes.len() <= MAX_TOOL_RESULT_BYTES)
        }
        PendingToolKind::Search => crate::commands::assistant::web_search::valid_result(value),
        PendingToolKind::PetAction => {
            object.len() == 2
                && ((value["ok"] == true && value["code"] == "accepted")
                    || (value["ok"] == false && value["code"] == "rejected"))
        }
        PendingToolKind::App => {
            // Per-tool payload schemas are enforced at the host resolve boundary; the
            // transport only proves the shared envelope before the frame reaches the worker.
            if name == "skills_load" && value["code"] == "skill-too-large" {
                return crate::commands::assistant::app_tools::valid_result(name, value);
            }
            value["ok"].is_boolean()
                && value["code"]
                    .as_str()
                    .is_some_and(|code| !code.is_empty() && code.len() <= 64)
                && (value["ok"] == true
                    || (object
                        .keys()
                        .filter(|key| key.as_str() != "recordWarning")
                        .count()
                        == 2))
                && serde_json::to_vec(value).is_ok_and(|bytes| bytes.len() <= MAX_TOOL_RESULT_BYTES)
        }
    }
}

pub(super) fn encode_tool_reply(
    pending: &PendingTool,
    result: &Value,
    image: Option<&ImagePayload>,
) -> Result<Vec<u8>, AiNativeChatError> {
    // The image channel exists only for image tools and is budgeted
    // separately from the JSON envelope so result bytes stay bounded.
    // Delegated analysis (ZP-2026-0159 C) answers with text only: the
    // analyze_image frame never carries pixels, unlike view_image.
    let (validated_result, image_json) = if is_image_tool(&pending.name) {
        match parse_image_tool_reply(&pending.name, result, image).ok_or_else(unavailable)? {
            ImageToolReply::ViewSuccess { result, image } => (
                result,
                Some(json!({"mimeType": image.mime_type, "data": image.base64})),
            ),
            ImageToolReply::AnalysisSuccess { result } | ImageToolReply::Failure { result } => {
                (result, None)
            }
        }
    } else {
        if image.is_some() || !valid_tool_result(&pending.kind, &pending.name, result) {
            return Err(unavailable());
        }
        (result, None)
    };
    let mut frame = json!({
        "version": WORKER_PROTOCOL_VERSION,
        "type": "tool-result",
        "id": pending.id,
        "result": validated_result,
    });
    if let Some(image_json) = image_json {
        frame["image"] = image_json;
    }
    let mut bytes = serde_json::to_vec(&frame).map_err(|_| unavailable())?;
    if bytes.len() > MAX_TOOL_RESULT_BYTES + MAX_TOOL_IMAGE_FRAME_BYTES + 1024 {
        return Err(unavailable());
    }
    bytes.push(b'\n');
    Ok(bytes)
}
