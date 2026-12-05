//! Product projection of application-hosted chat turns (ZP-2026-0195.4).
//!
//! The Pi session file owns the effective model history and the turn store owns
//! admission. `chat.sqlite` keeps what the product shows and searches: the user
//! message, the streaming or finished reply, and attachment rows. The host is
//! the only writer of these rows, so window commands refuse hosted sessions.

use std::path::Path;

use rusqlite::{Connection, OptionalExtension, TransactionBehavior};
use serde::{Deserialize, Serialize};

use super::{
    messages::{append_chat_message_in_transaction, get_chat_message, update_chat_message_content},
    sanitize::{
        current_timestamp, sanitize_chat_attachment_kind, sanitize_chat_attachment_media_type,
        sanitize_chat_attachment_size, sanitize_optional_string,
    },
    ChatAppendMessageAttachmentInput, ChatAppendMessageInput, ChatMessage, ChatMessageMetadata,
    ChatUpdateMessageContentInput,
};

pub(crate) const HOSTED_WRITE_REQUIRED: &str = "hosted-conversation-write-required";
const MAX_HOSTED_ATTACHMENTS: usize = 4;

/// The chat index timestamp format, shared with the turn store.
pub(crate) fn chat_timestamp() -> String {
    current_timestamp()
}

/// Open and migrate the display index at an explicit path: the profile's
/// `chat.sqlite` in production, a temporary file in tests.
pub(crate) fn open_hosted_index(path: &Path) -> Result<Connection, String> {
    let parent = path.parent().ok_or("Invalid chat database parent")?;
    std::fs::create_dir_all(parent).map_err(|error| error.to_string())?;
    let mut connection = Connection::open(path).map_err(|error| error.to_string())?;
    connection
        .busy_timeout(std::time::Duration::from_secs(5))
        .map_err(|error| error.to_string())?;
    connection
        .pragma_update(None, "foreign_keys", "ON")
        .map_err(|error| error.to_string())?;
    super::schema::run_chat_database_migrations(&mut connection)?;
    Ok(connection)
}

/// Attachment metadata the admitted turn supplies for its user message.
#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct HostedAttachmentRecord {
    pub(crate) id: String,
    pub(crate) kind: String,
    pub(crate) media_type: String,
    pub(crate) display_name: String,
    pub(crate) size_bytes: i64,
    pub(crate) width: Option<i64>,
    pub(crate) height: Option<i64>,
    pub(crate) storage_ref: String,
}

/// One row the host projects for a hosted turn.
#[derive(Clone)]
pub(crate) struct HostedMessageProjection {
    pub(crate) id: String,
    pub(crate) conversation_id: String,
    pub(crate) role: String,
    pub(crate) content: String,
    pub(crate) include_in_ai_history: bool,
    pub(crate) created_at: String,
    pub(crate) metadata: ChatMessageMetadata,
    pub(crate) attachments: Vec<HostedAttachmentRecord>,
}

/// What the host needs to read back from a projected row.
#[derive(Clone)]
pub(crate) struct HostedMessageRow {
    pub(crate) id: String,
    pub(crate) role: String,
    pub(crate) content: String,
    pub(crate) include_in_ai_history: bool,
    pub(crate) metadata: Option<ChatMessageMetadata>,
}

impl From<ChatMessage> for HostedMessageRow {
    fn from(message: ChatMessage) -> Self {
        Self {
            id: message.id,
            role: message.role,
            content: message.content,
            include_in_ai_history: message.include_in_ai_history,
            metadata: message.metadata,
        }
    }
}

/// Status a hosted reply row carries.
pub(crate) fn hosted_reply_metadata(
    status: &str,
    interruption_reason: Option<&str>,
    error_code: Option<&str>,
) -> ChatMessageMetadata {
    ChatMessageMetadata {
        status: Some(status.into()),
        interruption_reason: interruption_reason.map(str::to_owned),
        error_code: error_code.map(str::to_owned),
        ..ChatMessageMetadata::default()
    }
}

fn tail_id(connection: &Connection, conversation_id: &str) -> Result<Option<String>, String> {
    connection
        .query_row(
            "SELECT id FROM chat_messages WHERE session_id = ?1
             ORDER BY sequence DESC, created_at DESC, rowid DESC LIMIT 1",
            [conversation_id],
            |row| row.get(0),
        )
        .optional()
        .map_err(|error| error.to_string())
}

fn input(
    projection: &HostedMessageProjection,
    parent_id: Option<String>,
) -> ChatAppendMessageInput {
    let created_at = projection.created_at.clone();
    ChatAppendMessageInput {
        expected_history_revision: None,
        id: Some(projection.id.clone()),
        session_id: projection.conversation_id.clone(),
        parent_id,
        role: projection.role.clone(),
        content: projection.content.clone(),
        include_in_ai_history: Some(projection.include_in_ai_history),
        created_at: Some(created_at.clone()),
        metadata: Some(projection.metadata.clone()),
        attachments: Some(
            projection
                .attachments
                .iter()
                .map(|attachment| ChatAppendMessageAttachmentInput {
                    id: Some(attachment.id.clone()),
                    kind: attachment.kind.clone(),
                    media_type: attachment.media_type.clone(),
                    display_name: attachment.display_name.clone(),
                    size_bytes: attachment.size_bytes,
                    width: attachment.width,
                    height: attachment.height,
                    storage_ref: Some(attachment.storage_ref.clone()),
                    data_url: None,
                    created_at: Some(created_at.clone()),
                })
                .collect(),
        ),
    }
}

/// Admission-time check, so the same records can never fail on projection.
/// A record must point at its own file under its conversation, never at
/// another conversation's attachment.
pub(crate) fn validate_hosted_attachments(
    conversation_id: &str,
    records: &[HostedAttachmentRecord],
) -> Result<(), String> {
    if records.len() > MAX_HOSTED_ATTACHMENTS {
        return Err("Too many hosted attachments".into());
    }
    let mut ids = std::collections::HashSet::new();
    for record in records {
        let id = sanitize_optional_string(Some(record.id.as_str()))
            .ok_or("Invalid hosted attachment identity")?;
        if !ids.insert(id.clone()) {
            return Err("Invalid hosted attachment identity".into());
        }
        sanitize_chat_attachment_kind(&record.kind)?;
        let media_type = sanitize_chat_attachment_media_type(&record.media_type)?;
        sanitize_chat_attachment_size(record.size_bytes)?;
        let own_file =
            super::sanitize::create_chat_attachment_storage_ref(conversation_id, &id, &media_type)?;
        if record.storage_ref != own_file {
            return Err("Invalid chat attachment storage ref".into());
        }
    }
    Ok(())
}

/// Append a hosted message once, at the tail of the linear conversation. An
/// existing row is returned untouched, so a retry that reuses the user message
/// never rewrites its text or attachments.
pub(crate) fn project_hosted_message(
    connection: &mut Connection,
    projection: &HostedMessageProjection,
) -> Result<HostedMessageRow, String> {
    if projection.attachments.len() > MAX_HOSTED_ATTACHMENTS {
        return Err("Too many hosted attachments".into());
    }
    let transaction = connection
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(|error| error.to_string())?;
    let message = match get_chat_message(&transaction, &projection.id)? {
        Some(existing) => {
            if existing.session_id != projection.conversation_id || existing.role != projection.role
            {
                return Err("Hosted message identity belongs to another conversation".into());
            }
            existing
        }
        None => {
            let message = append_chat_message_in_transaction(
                &transaction,
                &input(
                    projection,
                    tail_id(&transaction, &projection.conversation_id)?,
                ),
            )?;
            if message.id != projection.id {
                return Err("Hosted message identity was not retained".into());
            }
            message
        }
    };
    transaction.commit().map_err(|error| error.to_string())?;
    Ok(message.into())
}

/// Replace a hosted reply's body and status. `None` means the row is absent;
/// an absent row is not an error, the caller appends it instead.
pub(crate) fn update_hosted_message(
    connection: &mut Connection,
    id: &str,
    conversation_id: &str,
    content: &str,
    metadata: ChatMessageMetadata,
    include_in_ai_history: bool,
) -> Result<Option<HostedMessageRow>, String> {
    if get_chat_message(connection, id)?.is_none() {
        return Ok(None);
    }
    update_chat_message_content(
        connection,
        &ChatUpdateMessageContentInput {
            expected_history_revision: None,
            session_id: conversation_id.into(),
            message_id: id.into(),
            content: content.into(),
            updated_at: Some(current_timestamp()),
            metadata: Some(metadata),
            include_in_ai_history: Some(include_in_ai_history),
        },
    )
    .map(|message| message.map(Into::into))
}

/// A suite-bound conversation for tests of the hosted turn host.
#[cfg(test)]
pub(crate) fn create_hosted_conversation_for_test(
    path: &Path,
    conversation_id: &str,
    suite_id: &str,
) -> Result<(), String> {
    let mut connection = open_hosted_index(path)?;
    super::sessions::create_chat_session(
        &mut connection,
        &super::ChatCreateSessionInput {
            id: Some(conversation_id.into()),
            title: None,
            title_source: None,
            title_generated_at: None,
            title_generation_model_id: None,
            title_generation_error_code: None,
            suite_id: Some(suite_id.into()),
            model_selection: None,
            created_at: None,
        },
    )
    .map(|_| ())
}

/// What tests of the turn host read back from the display index.
#[cfg(test)]
#[derive(Clone, Debug, PartialEq)]
pub(crate) struct HostedRowSummary {
    pub(crate) id: String,
    pub(crate) role: String,
    pub(crate) content: String,
    pub(crate) status: Option<String>,
    pub(crate) interruption_reason: Option<String>,
    pub(crate) error_code: Option<String>,
    pub(crate) include_in_ai_history: bool,
    pub(crate) attachment_refs: Vec<String>,
}

#[cfg(test)]
pub(crate) fn hosted_rows_for_test(
    connection: &Connection,
    conversation_id: &str,
) -> Result<Vec<HostedRowSummary>, String> {
    hosted_conversation_rows(connection, conversation_id)?
        .into_iter()
        .map(|row| {
            let message = get_chat_message(connection, &row.id)?
                .ok_or("Chat message disappeared while reading")?;
            let metadata = message.metadata.unwrap_or_default();
            Ok(HostedRowSummary {
                id: message.id,
                role: message.role,
                content: message.content,
                status: metadata.status,
                interruption_reason: metadata.interruption_reason,
                error_code: metadata.error_code,
                include_in_ai_history: message.include_in_ai_history,
                attachment_refs: message
                    .attachments
                    .into_iter()
                    .map(|attachment| attachment.storage_ref)
                    .collect(),
            })
        })
        .collect()
}

/// The conversation's rows in display order.
pub(crate) fn hosted_conversation_rows(
    connection: &Connection,
    conversation_id: &str,
) -> Result<Vec<HostedMessageRow>, String> {
    let mut statement = connection
        .prepare(
            "SELECT id FROM chat_messages WHERE session_id = ?1
             ORDER BY sequence ASC, created_at ASC, rowid ASC",
        )
        .map_err(|error| error.to_string())?;
    let ids = statement
        .query_map([conversation_id], |row| row.get::<_, String>(0))
        .map_err(|error| error.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|error| error.to_string())?;
    ids.iter()
        .map(|id| {
            Ok(get_chat_message(connection, id)?
                .ok_or("Chat message disappeared while reading")?
                .into())
        })
        .collect()
}

/// Rows whose visible text, history inclusion or status differ from what the
/// turn store implies. Each entry names the row index and both summaries.
pub(crate) fn hosted_projection_differences(
    connection: &Connection,
    conversation_id: &str,
    expected: &[HostedMessageProjection],
) -> Result<Vec<String>, String> {
    let actual = hosted_conversation_rows(connection, conversation_id)?;
    if actual.len() != expected.len() {
        return Ok(vec![format!(
            "row count {} != {}",
            actual.len(),
            expected.len()
        )]);
    }
    let summarize = |id: &str, content: &str, include: bool, status: Option<&str>| {
        format!("{id}:{}:{include}:{}", content.len(), status.unwrap_or("-"))
    };
    // The index trims message text on write, so rows are read back trimmed.
    Ok(actual
        .iter()
        .zip(expected)
        .enumerate()
        .filter(|(_, (row, projection))| {
            row.id != projection.id
                || row.role != projection.role
                || row.content != projection.content.trim()
                || row.include_in_ai_history != projection.include_in_ai_history
                || row
                    .metadata
                    .as_ref()
                    .and_then(|metadata| metadata.status.as_deref())
                    != projection.metadata.status.as_deref()
        })
        .map(|(index, (row, projection))| {
            format!(
                "row {index}: {} != {}",
                summarize(
                    &row.id,
                    &row.content,
                    row.include_in_ai_history,
                    row.metadata
                        .as_ref()
                        .and_then(|metadata| metadata.status.as_deref()),
                ),
                summarize(
                    &projection.id,
                    &projection.content,
                    projection.include_in_ai_history,
                    projection.metadata.status.as_deref(),
                ),
            )
        })
        .collect())
}

/// Replace the whole conversation with the rows the turn store implies. The
/// rewrite is one transaction; the caller only asks for it when the visible
/// rows differ, and passes what is on disk so partial bodies survive.
pub(crate) fn rebuild_hosted_conversation(
    connection: &mut Connection,
    conversation_id: &str,
    projections: &[HostedMessageProjection],
) -> Result<(), String> {
    if projections
        .iter()
        .any(|projection| projection.attachments.len() > MAX_HOSTED_ATTACHMENTS)
    {
        return Err("Too many hosted attachments".into());
    }
    let transaction = connection
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(|error| error.to_string())?;
    let exists: bool = transaction
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM chat_sessions WHERE id = ?1 AND linear_history = 1)",
            [conversation_id],
            |row| row.get(0),
        )
        .map_err(|error| error.to_string())?;
    if !exists {
        return Err("Only linear chat history is supported".into());
    }
    transaction
        .execute(
            "DELETE FROM chat_messages WHERE session_id = ?1",
            [conversation_id],
        )
        .map_err(|error| error.to_string())?;
    transaction
        .execute(
            "UPDATE chat_sessions SET current_message_id = NULL, updated_at = ?2 WHERE id = ?1",
            rusqlite::params![conversation_id, current_timestamp()],
        )
        .map_err(|error| error.to_string())?;
    let mut parent_id = None;
    for projection in projections {
        append_chat_message_in_transaction(&transaction, &input(projection, parent_id.clone()))?;
        parent_id = Some(projection.id.clone());
    }
    transaction.commit().map_err(|error| error.to_string())
}
