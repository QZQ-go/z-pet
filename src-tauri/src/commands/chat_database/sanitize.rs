use std::path::{Component, Path, PathBuf};

use base64::{engine::general_purpose, Engine as _};

use super::{
    ChatAppendMessageAttachmentInput, ChatMessageAttachment, ChatMessageMetadata,
    CHAT_ATTACHMENT_MAX_BYTES,
};

pub(super) fn sanitize_required_string(value: &str, error_message: &str) -> Result<String, String> {
    sanitize_optional_string(Some(value)).ok_or_else(|| error_message.to_string())
}

pub(super) fn sanitize_optional_string(value: Option<&str>) -> Option<String> {
    value
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(ToOwned::to_owned)
}

pub(super) fn sanitize_chat_message_role(role: &str) -> Result<String, String> {
    match role {
        "user" | "assistant" | "system" => Ok(role.to_string()),
        _ => Err("Invalid chat message role".to_string()),
    }
}

pub(super) fn sanitize_chat_session_title_source(value: Option<&str>) -> Option<String> {
    match sanitize_optional_string(value).as_deref() {
        Some("default") => Some("default".to_string()),
        Some("first-user-message") => Some("first-user-message".to_string()),
        Some("ai-generated") => Some("ai-generated".to_string()),
        Some("user-renamed") => Some("user-renamed".to_string()),
        _ => None,
    }
}

pub(super) fn infer_chat_session_title_source(title: &str, title_source: Option<&str>) -> String {
    sanitize_chat_session_title_source(title_source).unwrap_or_else(|| {
        if title.trim().is_empty() || title.trim() == "未命名会话" {
            "default".to_string()
        } else {
            "user-renamed".to_string()
        }
    })
}

pub(super) fn sanitize_chat_action_event_kind(event_kind: &str) -> Result<String, String> {
    match event_kind {
        "pet-action-suggested" | "pet-emotion-suggested" => Ok(event_kind.to_string()),
        _ => Err("Invalid chat action event kind".to_string()),
    }
}

pub(super) fn sanitize_optional_action_event_status(
    status: Option<&str>,
) -> Result<Option<String>, String> {
    let status = match sanitize_optional_string(status) {
        Some(status) => status,
        None => return Ok(None),
    };

    match status.as_str() {
        "suggested" | "accepted" | "fallback" | "rejected" | "failed" => Ok(Some(status)),
        _ => Err("Invalid chat action event status".to_string()),
    }
}

pub(super) fn sanitize_chat_message_metadata(
    metadata: Option<ChatMessageMetadata>,
) -> Option<ChatMessageMetadata> {
    let metadata = metadata?;
    let sanitized = ChatMessageMetadata {
        context_budget: sanitize_context_budget(metadata.context_budget.as_deref()),
        status: sanitize_message_status(metadata.status.as_deref()),
        interruption_reason: sanitize_message_interruption_reason(
            metadata.interruption_reason.as_deref(),
        ),
        work_request_id: sanitize_work_request_id(metadata.work_request_id.as_deref()),
        provider_id: sanitize_metadata_value(metadata.provider_id.as_deref()),
        model_id: sanitize_metadata_value(metadata.model_id.as_deref()),
        api_format: sanitize_metadata_value(metadata.api_format.as_deref()),
        error_code: sanitize_metadata_value(metadata.error_code.as_deref()),
        endpoint_kind: sanitize_metadata_value(metadata.endpoint_kind.as_deref()),
        base_url_origin: sanitize_metadata_base_url_origin(metadata.base_url_origin.as_deref()),
        credential_source: sanitize_metadata_value(metadata.credential_source.as_deref()),
        status_code: sanitize_metadata_status_code(metadata.status_code),
        failure_stage: sanitize_metadata_value(metadata.failure_stage.as_deref()),
    };

    if sanitized.provider_id.is_some()
        || sanitized.model_id.is_some()
        || sanitized.api_format.is_some()
        || sanitized.error_code.is_some()
        || sanitized.endpoint_kind.is_some()
        || sanitized.base_url_origin.is_some()
        || sanitized.credential_source.is_some()
        || sanitized.status_code.is_some()
        || sanitized.failure_stage.is_some()
        || sanitized.work_request_id.is_some()
        || sanitized.context_budget.is_some()
        || sanitized.status.is_some()
        || sanitized.interruption_reason.is_some()
    {
        Some(sanitized)
    } else {
        None
    }
}

fn sanitize_context_budget(value: Option<&str>) -> Option<String> {
    match value {
        Some("full" | "summarized" | "trimmed") => value.map(ToOwned::to_owned),
        _ => None,
    }
}

fn sanitize_message_status(value: Option<&str>) -> Option<String> {
    match value {
        Some("streaming" | "completed" | "failed" | "cancelled" | "interrupted") => {
            value.map(ToOwned::to_owned)
        }
        _ => None,
    }
}

fn sanitize_message_interruption_reason(value: Option<&str>) -> Option<String> {
    match value {
        Some(
            "user-stop" | "session-switch" | "suite-switch" | "disposed" | "superseded"
            | "worker-execution" | "channel" | "persistence" | "unknown",
        ) => value.map(ToOwned::to_owned),
        _ => None,
    }
}

pub(super) fn sanitize_chat_message_attachments(
    attachments: &[ChatAppendMessageAttachmentInput],
    session_id: &str,
    message_id: &str,
    fallback_created_at: &str,
) -> Result<Vec<ChatMessageAttachment>, String> {
    if attachments.len() > 4 {
        return Err("Too many chat attachments".to_string());
    }

    attachments
        .iter()
        .enumerate()
        .map(|(index, attachment)| {
            sanitize_chat_message_attachment(
                attachment,
                session_id,
                message_id,
                fallback_created_at,
                index,
            )
        })
        .collect()
}

pub(super) fn sanitize_chat_message_attachment(
    attachment: &ChatAppendMessageAttachmentInput,
    session_id: &str,
    message_id: &str,
    fallback_created_at: &str,
    index: usize,
) -> Result<ChatMessageAttachment, String> {
    let id = sanitize_optional_string(attachment.id.as_deref())
        .unwrap_or_else(|| format!("attachment-{message_id}-{}", index + 1));
    let kind = sanitize_chat_attachment_kind(&attachment.kind)?;
    let media_type = sanitize_chat_attachment_media_type(&attachment.media_type)?;
    let display_name = sanitize_chat_attachment_display_name(&attachment.display_name);
    let size_bytes = sanitize_chat_attachment_size(attachment.size_bytes)?;
    let width = sanitize_optional_positive_i64(attachment.width);
    let height = sanitize_optional_positive_i64(attachment.height);
    let data_url = sanitize_chat_attachment_data_url(attachment.data_url.as_deref(), &media_type);
    let storage_ref = sanitize_chat_attachment_storage_ref(
        attachment.storage_ref.as_deref(),
        data_url.as_deref(),
        session_id,
        &id,
        &media_type,
    )?;
    let created_at = sanitize_optional_string(attachment.created_at.as_deref())
        .unwrap_or_else(|| fallback_created_at.to_string());

    Ok(ChatMessageAttachment {
        id,
        session_id: session_id.to_string(),
        message_id: message_id.to_string(),
        kind,
        media_type,
        display_name,
        size_bytes,
        width,
        height,
        storage_ref,
        created_at,
    })
}

pub(super) fn sanitize_chat_attachment_kind(kind: &str) -> Result<String, String> {
    match kind {
        "image" => Ok(kind.to_string()),
        _ => Err("Invalid chat attachment kind".to_string()),
    }
}

pub(super) fn sanitize_chat_attachment_media_type(media_type: &str) -> Result<String, String> {
    match media_type {
        "image/png" | "image/jpeg" | "image/webp" => Ok(media_type.to_string()),
        _ => Err("Invalid chat attachment media type".to_string()),
    }
}

pub(super) fn sanitize_chat_attachment_display_name(display_name: &str) -> String {
    let display_name =
        sanitize_optional_string(Some(display_name)).unwrap_or_else(|| "未命名图片".to_string());
    let without_path = display_name
        .rsplit(['/', '\\'])
        .next()
        .unwrap_or("未命名图片")
        .trim();

    if without_path.is_empty() {
        "未命名图片".to_string()
    } else {
        without_path.chars().take(120).collect()
    }
}

pub(super) fn sanitize_chat_attachment_size(size_bytes: i64) -> Result<i64, String> {
    if size_bytes > 0 && size_bytes <= 5 * 1024 * 1024 {
        Ok(size_bytes)
    } else {
        Err("Invalid chat attachment size".to_string())
    }
}

pub(super) fn sanitize_optional_positive_i64(value: Option<i64>) -> Option<i64> {
    value.filter(|value| *value > 0)
}

pub(super) fn sanitize_chat_attachment_data_url(
    data_url: Option<&str>,
    media_type: &str,
) -> Option<String> {
    let data_url = sanitize_optional_string(data_url)?;
    let prefix = format!("data:{media_type};base64,");

    if data_url.starts_with(&prefix) {
        Some(data_url)
    } else {
        None
    }
}

pub(super) fn decode_chat_attachment_data_url(
    data_url: &str,
    media_type: &str,
) -> Result<Vec<u8>, String> {
    let data_url = sanitize_required_string(data_url, "Invalid chat attachment data URL")?;
    let prefix = format!("data:{media_type};base64,");

    if !data_url.starts_with(&prefix) {
        return Err("Invalid chat attachment data URL".to_string());
    }

    let payload = &data_url[prefix.len()..];
    if payload.is_empty() || payload.len() > CHAT_ATTACHMENT_MAX_BYTES * 2 {
        return Err("Invalid chat attachment data URL".to_string());
    }

    let bytes = general_purpose::STANDARD
        .decode(payload)
        .map_err(|_| "Invalid chat attachment data URL".to_string())?;

    if bytes.is_empty() || bytes.len() > CHAT_ATTACHMENT_MAX_BYTES {
        return Err("Invalid chat attachment payload".to_string());
    }

    Ok(bytes)
}

pub(super) fn sanitize_chat_attachment_storage_ref(
    storage_ref: Option<&str>,
    data_url: Option<&str>,
    session_id: &str,
    attachment_id: &str,
    media_type: &str,
) -> Result<String, String> {
    let candidate = sanitize_optional_string(storage_ref);

    if let Some(candidate) = candidate {
        if candidate.starts_with('/')
            || candidate.starts_with("~/")
            || candidate.contains('\\')
            || candidate.contains("://")
            || candidate.starts_with("data:")
        {
            return create_chat_attachment_storage_ref(session_id, attachment_id, media_type);
        }

        if candidate.starts_with("chat/attachments/")
            && candidate.chars().all(|character| {
                character.is_ascii_alphanumeric() || matches!(character, '.' | '_' | '-' | '/')
            })
        {
            return Ok(candidate);
        }
    }

    if data_url.is_some() {
        return create_chat_attachment_storage_ref(session_id, attachment_id, media_type);
    }

    Err("Invalid chat attachment storage ref".to_string())
}

pub(super) fn create_chat_attachment_storage_ref(
    session_id: &str,
    attachment_id: &str,
    media_type: &str,
) -> Result<String, String> {
    let extension = match media_type {
        "image/png" => "png",
        "image/jpeg" => "jpg",
        "image/webp" => "webp",
        _ => return Err("Invalid chat attachment media type".to_string()),
    };
    let safe_session_id = sanitize_storage_ref_segment(session_id)?;
    let safe_attachment_id = sanitize_storage_ref_segment(attachment_id)?;

    Ok(format!(
        "chat/attachments/{safe_session_id}/{safe_attachment_id}.{extension}"
    ))
}

pub(super) fn sanitize_storage_ref_segment(value: &str) -> Result<String, String> {
    let value = sanitize_required_string(value, "Invalid chat attachment storage ref")?;

    if value != "."
        && value != ".."
        && value.chars().all(|character| {
            character.is_ascii_alphanumeric() || matches!(character, '.' | '_' | '-')
        })
    {
        Ok(value)
    } else {
        Err("Invalid chat attachment storage ref".to_string())
    }
}

pub(super) fn is_safe_chat_attachment_storage_ref(storage_ref: &str) -> bool {
    if storage_ref.is_empty() || storage_ref.len() > 512 || storage_ref.contains('\0') {
        return false;
    }

    let candidate = Path::new(storage_ref);
    if candidate.is_absolute() {
        return false;
    }

    let mut components = candidate.components();
    if !matches!(components.next(), Some(Component::Normal(value)) if value == "chat") {
        return false;
    }
    if !matches!(components.next(), Some(Component::Normal(value)) if value == "attachments") {
        return false;
    }

    let mut remaining_count = 0;
    for component in components {
        match component {
            Component::Normal(_) => remaining_count += 1,
            _ => return false,
        }
    }

    remaining_count == 2
        && matches!(
            candidate
                .extension()
                .and_then(|extension| extension.to_str()),
            Some("png" | "jpg" | "webp")
        )
}

pub(super) fn resolve_chat_attachment_write_path(
    root: &Path,
    storage_ref: &str,
) -> Result<PathBuf, String> {
    if !is_safe_chat_attachment_storage_ref(storage_ref) {
        return Err("Invalid chat attachment storage ref".to_string());
    }

    let path = root.join(strip_chat_storage_ref_prefix(storage_ref)?);
    ensure_path_inside_root(root, &path)?;
    Ok(path)
}

pub(super) fn resolve_chat_attachment_read_path(
    root: &Path,
    storage_ref: &str,
) -> Result<PathBuf, String> {
    let path = resolve_chat_attachment_write_path(root, storage_ref)?;

    if !path.exists() {
        return Err("Chat attachment file not found".to_string());
    }

    Ok(path)
}

pub(super) fn strip_chat_storage_ref_prefix(storage_ref: &str) -> Result<&str, String> {
    storage_ref
        .strip_prefix("chat/")
        .ok_or_else(|| "Invalid chat attachment storage ref".to_string())
}

pub(super) fn ensure_path_inside_root(root: &Path, path: &Path) -> Result<(), String> {
    let canonical_root = root.canonicalize().map_err(|error| error.to_string())?;
    // Resolve the nearest existing ancestor so a new session directory under a
    // symlinked app-data root is handled correctly, without trusting symlink escapes.
    let existing = path
        .ancestors()
        .find(|ancestor| ancestor.exists())
        .ok_or_else(|| "Invalid chat attachment path".to_string())?;
    let canonical_existing = existing.canonicalize().map_err(|error| error.to_string())?;
    if canonical_existing.starts_with(&canonical_root) {
        Ok(())
    } else {
        Err("Invalid chat attachment path".to_string())
    }
}

fn sanitize_work_request_id(value: Option<&str>) -> Option<String> {
    let value = value?;
    // The host's generated task IDs contain "sk-" within the fixed prefix.
    if value.strip_prefix("hosted-task-").is_some_and(|suffix| {
        suffix.len() == 32
            && suffix
                .bytes()
                .all(|byte| matches!(byte, b'0'..=b'9' | b'a'..=b'f'))
    }) {
        return Some(value.to_owned());
    }
    sanitize_metadata_value(Some(value))
}

pub(super) fn sanitize_metadata_value(value: Option<&str>) -> Option<String> {
    let value = sanitize_optional_string(value)?;
    let lower = value.to_ascii_lowercase();
    let contains_secret_marker = [
        "authorization",
        "bearer",
        "x-api-key",
        "api_key=",
        "api-key:",
        "secret=",
        "token=",
        "cookie:",
        "set-cookie",
        "sk-",
    ]
    .iter()
    .any(|marker| lower.contains(marker));

    if value.len() > 64
        || contains_secret_marker
        || value.starts_with('/')
        || value.starts_with("~/")
        || value.contains('\\')
        || value.contains("://")
        || !value.chars().all(|character| {
            character.is_ascii_alphanumeric() || matches!(character, '.' | '_' | '-' | '/')
        })
    {
        None
    } else {
        Some(value)
    }
}

pub(super) fn sanitize_metadata_base_url_origin(value: Option<&str>) -> Option<String> {
    let value = sanitize_optional_string(value)?;
    let lower = value.to_ascii_lowercase();
    let contains_secret_marker = [
        "authorization",
        "bearer",
        "x-api-key",
        "api_key=",
        "api-key:",
        "secret=",
        "token=",
        "cookie:",
        "set-cookie",
        "sk-",
    ]
    .iter()
    .any(|marker| lower.contains(marker));

    if value.len() > 96
        || contains_secret_marker
        || value.contains('?')
        || value.contains('#')
        || value.contains('\\')
        || value.starts_with('/')
        || value.starts_with("~/")
        || !value.chars().all(|character| {
            character.is_ascii_alphanumeric() || matches!(character, ':' | '/' | '.' | '_' | '-')
        })
    {
        None
    } else {
        Some(value)
    }
}

pub(super) fn sanitize_metadata_status_code(value: Option<i64>) -> Option<i64> {
    value.filter(|value| *value > 0 && *value <= i64::from(u16::MAX))
}

pub(super) fn normalize_limit(limit: Option<i64>) -> i64 {
    limit.unwrap_or(50).clamp(0, 500)
}

pub(super) fn normalize_offset(offset: Option<i64>) -> i64 {
    offset.unwrap_or(0).max(0)
}

pub(super) fn current_timestamp() -> String {
    chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Millis, true)
}

pub(super) fn escape_like_pattern(value: &str) -> String {
    value
        .replace('\\', "\\\\")
        .replace('%', "\\%")
        .replace('_', "\\_")
}
