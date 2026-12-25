//! Product projection of application-hosted chat turns (ZP-2026-0195.4).
//!
//! The Pi session file owns the effective model history and the turn store owns
//! admission. `chat.sqlite` keeps what the product shows and searches: the user
//! message, the streaming or finished reply, and attachment rows. The host is
//! the only writer of these rows, so window commands refuse hosted sessions.

use std::path::{Path, PathBuf};

use rusqlite::{params, Connection, OptionalExtension, TransactionBehavior};
use serde::{Deserialize, Serialize};

use super::{
    messages::{append_chat_message_in_transaction, get_chat_message, update_chat_message_content},
    sanitize::{
        current_timestamp, sanitize_chat_attachment_kind, sanitize_chat_attachment_media_type,
        sanitize_chat_attachment_size, sanitize_optional_string,
    },
    ChatAppendMessageAttachmentInput, ChatAppendMessageInput, ChatMessage, ChatMessageMetadata,
    ChatMessageOrigin, ChatModelSelection, ChatSession, ChatUpdateMessageContentInput,
};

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

/// Reserve the display identity before admitting a main-chat send (ZP-2026-0225).
/// Only the host may bind a missing row. Another conversation already bound as
/// the suite's main chat, or an existing row of another kind, is never adopted.
pub(crate) fn reserve_companion(id: &str, suite: &str) -> Result<Connection, String> {
    let connection = super::connection::open_chat_database_connection()?;
    connection
        .execute_batch("BEGIN IMMEDIATE")
        .map_err(|error| error.to_string())?;
    let conflict: bool = connection.query_row(
        "SELECT EXISTS (SELECT 1 FROM chat_sessions
            WHERE (suite_id = ?2 AND companion_day IS NOT NULL AND id != ?1)
               OR (id = ?1 AND (suite_id IS NOT ?2 OR companion_day IS NULL OR linear_history != 1)))",
        params![id, suite], |row| row.get(0),
    ).map_err(|error| error.to_string())?;
    if conflict {
        return Err("companion-target-changed".into());
    }
    Ok(connection)
}

/// No activation or title generation on the main-chat side. Resuming an
/// interrupted first projection is idempotent and cannot replace an ordinary row.
/// The host has decided this conversation is the suite's main chat; a row the
/// ZP-2026-0225 migration kept because this newer conversation had not been
/// projected yet is demoted here, so both stores name the same main chat.
pub(crate) fn project_companion_session(
    connection: &Connection,
    id: &str,
    suite: &str,
    day: &str,
    created_at: &str,
    model: &ChatModelSelection,
) -> Result<(), String> {
    connection
        .execute(
            "UPDATE chat_sessions
             SET companion_day = NULL,
                 title = CASE WHEN title = '主聊天' OR title GLOB '????-??-??'
                              THEN companion_day || ' 的聊天' ELSE title END
             WHERE suite_id = ?2 AND companion_day IS NOT NULL AND id != ?1",
            params![id, suite],
        )
        .map_err(|error| error.to_string())?;
    let changed = connection.execute(
        "INSERT INTO chat_sessions (id, suite_id, companion_day, title, title_source,
            created_at, updated_at, selected_configuration_id, selected_model_id, linear_history, history_revision)
         VALUES (?1, ?2, ?3, '主聊天', 'user-renamed', ?4, ?4, ?5, ?6, 1, 0)
         ON CONFLICT(id) DO UPDATE SET
            selected_configuration_id = excluded.selected_configuration_id,
            selected_model_id = excluded.selected_model_id
         WHERE chat_sessions.suite_id = ?2 AND chat_sessions.companion_day = ?3
           AND chat_sessions.linear_history = 1",
        params![id, suite, day, created_at, model.configuration_id, model.model_id],
    ).map_err(|error| error.to_string())?;
    if changed != 1 {
        return Err("companion-target-changed".into());
    }
    Ok(())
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
    pub(crate) origin: Option<ChatMessageOrigin>,
}

/// What the host needs to read back from a projected row.
#[derive(Clone)]
pub(crate) struct HostedMessageRow {
    pub(crate) id: String,
    pub(crate) role: String,
    pub(crate) content: String,
    pub(crate) include_in_ai_history: bool,
    pub(crate) metadata: Option<ChatMessageMetadata>,
    origin: Option<ChatMessageOrigin>,
    created_at: String,
    attachment_refs: Vec<String>,
}

impl From<ChatMessage> for HostedMessageRow {
    fn from(message: ChatMessage) -> Self {
        Self {
            id: message.id,
            role: message.role,
            content: message.content,
            include_in_ai_history: message.include_in_ai_history,
            metadata: message.metadata,
            origin: message.origin,
            created_at: message.created_at,
            attachment_refs: message
                .attachments
                .into_iter()
                .map(|attachment| attachment.storage_ref)
                .collect(),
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

/// Append a hosted message once, at the tail of the linear conversation.
/// A retry can mark a checkpoint but never rewrites text or attachments.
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
        Some(mut existing) => {
            if existing.session_id != projection.conversation_id || existing.role != projection.role
            {
                return Err("Hosted message identity belongs to another conversation".into());
            }
            // The opening projection precedes Pi's checkpoint. Persist that
            // fact at settlement even if the chat window has been closed.
            if existing.role == "user"
                && projection.metadata.context_budget.as_deref() == Some("summarized")
            {
                transaction
                    .execute(
                        "UPDATE chat_messages SET context_budget = 'summarized'
                         WHERE id = ?1 AND context_budget IS NOT 'summarized'",
                        [&existing.id],
                    )
                    .map_err(|error| error.to_string())?;
                existing
                    .metadata
                    .get_or_insert_with(Default::default)
                    .context_budget = Some("summarized".into());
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
    pub(crate) context_budget: Option<String>,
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
                context_budget: metadata.context_budget,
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
                || row.origin != projection.origin
                || (projection.origin.is_some()
                    && row
                        .metadata
                        .as_ref()
                        .and_then(|metadata| metadata.work_request_id.as_deref())
                        != projection.metadata.work_request_id.as_deref())
                || (!projection.created_at.is_empty() && row.created_at != projection.created_at)
                || row.attachment_refs.len() != projection.attachments.len()
                || projection
                    .attachments
                    .iter()
                    .any(|record| !row.attachment_refs.contains(&record.storage_ref))
                || row.include_in_ai_history != projection.include_in_ai_history
                || row
                    .metadata
                    .as_ref()
                    .and_then(|metadata| metadata.status.as_deref())
                    != projection.metadata.status.as_deref()
                || row
                    .metadata
                    .as_ref()
                    .and_then(|metadata| metadata.context_budget.as_deref())
                    != projection.metadata.context_budget.as_deref()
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
    append_projections(&transaction, projections)?;
    transaction.commit().map_err(|error| error.to_string())
}

fn append_projections(
    connection: &Connection,
    projections: &[HostedMessageProjection],
) -> Result<(), String> {
    let mut parent_id = None;
    for projection in projections {
        let message =
            append_chat_message_in_transaction(connection, &input(projection, parent_id))?;
        if message.id != projection.id {
            return Err("Hosted message identity was not retained".into());
        }
        if let Some(origin) = &projection.origin {
            connection.execute(
                "UPDATE chat_messages SET origin_session_id = ?2, origin_message_id = ?3 WHERE id = ?1",
                params![message.id, origin.session_id, origin.message_id],
            ).map_err(|error| error.to_string())?;
        }
        parent_id = Some(message.id);
    }
    Ok(())
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub(crate) struct HostedForkSession {
    pub(crate) source: ChatMessageOrigin,
    pub(crate) suite_id: String,
    pub(crate) id: String,
    pub(crate) title: String,
    pub(crate) created_at: String,
    pub(crate) model_selection: Option<ChatModelSelection>,
}

pub(crate) fn hosted_fork_session(
    connection: &Connection,
    source: ChatMessageOrigin,
    suite_id: &str,
    id: String,
) -> Result<HostedForkSession, String> {
    let (title, model_selection) = connection
        .query_row(
            "SELECT title, selected_configuration_id, selected_model_id FROM chat_sessions
             WHERE id = ?1 AND suite_id = ?2 AND linear_history = 1 AND companion_day IS NULL",
            params![source.session_id, suite_id],
            |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    super::rows::read_chat_model_selection(row, 1)?,
                ))
            },
        )
        .optional()
        .map_err(|error| error.to_string())?
        .ok_or("hosted-fork-source-missing")?;
    Ok(HostedForkSession {
        source,
        suite_id: suite_id.to_owned(),
        id,
        title: format!("{title} · 分支"),
        created_at: current_timestamp(),
        model_selection,
    })
}

pub(crate) fn read_hosted_fork(
    connection: &Connection,
    fork: &HostedForkSession,
) -> Result<Option<ChatSession>, String> {
    let session = super::sessions::get_chat_session(connection, &fork.id)?;
    if session.as_ref().is_some_and(|session| {
        session.suite_id.as_deref() != Some(&fork.suite_id)
            || session.forked_from.as_ref() != Some(&fork.source)
    }) {
        return Err("hosted-fork-session-conflict".into());
    }
    Ok(session)
}

pub(crate) fn publish_hosted_fork(
    connection: &mut Connection,
    fork: &HostedForkSession,
    projections: &[HostedMessageProjection],
    before_commit: impl FnOnce(),
) -> Result<ChatSession, String> {
    let transaction = connection
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(|error| error.to_string())?;
    if let Some(existing) = read_hosted_fork(&transaction, fork)? {
        return Ok(existing);
    }
    let selection = fork.model_selection.as_ref();
    transaction
        .execute(
            "INSERT INTO chat_sessions (id, title, title_source, suite_id, created_at, updated_at,
            selected_configuration_id, selected_model_id, linear_history, history_revision,
            forked_from_session_id, forked_from_message_id)
         VALUES (?1, ?2, 'user-renamed', ?3, ?4, ?4, ?5, ?6, 1, 0, ?7, ?8)",
            params![
                fork.id,
                fork.title,
                fork.suite_id,
                fork.created_at,
                selection.map(|value| &value.configuration_id),
                selection.map(|value| &value.model_id),
                fork.source.session_id,
                fork.source.message_id,
            ],
        )
        .map_err(|error| error.to_string())?;
    append_projections(&transaction, projections)?;
    transaction
        .execute(
            "UPDATE chat_sessions SET updated_at = ?2 WHERE id = ?1",
            params![fork.id, fork.created_at],
        )
        .map_err(|error| error.to_string())?;
    let session = read_hosted_fork(&transaction, fork)?.ok_or("hosted-fork-session-missing")?;
    before_commit();
    transaction.commit().map_err(|error| error.to_string())?;
    Ok(session)
}

pub(crate) fn fork_attachment_record(
    attachment: &HostedAttachmentRecord,
    session_id: &str,
    id: String,
) -> Result<HostedAttachmentRecord, String> {
    Ok(HostedAttachmentRecord {
        storage_ref: super::sanitize::create_chat_attachment_storage_ref(
            session_id,
            &id,
            &attachment.media_type,
        )?,
        id,
        ..attachment.clone()
    })
}

pub(crate) fn copy_hosted_fork_attachment(
    root: &Path,
    source: &HostedAttachmentRecord,
    destination: &HostedAttachmentRecord,
) -> Result<(), String> {
    let source_path =
        super::sanitize::resolve_chat_attachment_read_path(root, &source.storage_ref)?;
    if std::fs::metadata(&source_path)
        .map_err(|error| error.to_string())?
        .len()
        != source.size_bytes as u64
    {
        return Err("hosted-fork-attachment-size-mismatch".into());
    }
    let destination_path =
        super::sanitize::resolve_chat_attachment_write_path(root, &destination.storage_ref)?;
    super::linear_history::copy_durable(&source_path, &destination_path)
}

pub(crate) fn fork_attachment_directory(root: &Path, id: &str) -> Result<PathBuf, String> {
    let storage_ref =
        super::sanitize::create_chat_attachment_storage_ref(id, "probe", "image/png")?;
    let path = super::sanitize::resolve_chat_attachment_write_path(root, &storage_ref)?;
    Ok(path
        .parent()
        .ok_or("Invalid fork attachment directory")?
        .to_path_buf())
}

impl ChatMessageMetadata {
    pub(crate) fn with_context_budget(mut self, budget: &str) -> Self {
        self.context_budget = Some(budget.to_owned());
        self
    }

    pub(crate) fn with_work_request_id(mut self, id: Option<String>) -> Self {
        self.work_request_id = id;
        self
    }
}

/// A missing display row is recoverable after interruption. A mismatched
/// owner or binding is a hard failure before any Pi file can be removed.
pub(crate) fn validate_delete(
    path: &Path,
    suite: &str,
    id: &str,
    day: Option<&str>,
) -> Result<(), String> {
    let connection = open_hosted_index(path)?;
    let conflict: bool = connection
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM chat_sessions WHERE id = ?1
            AND (suite_id IS NOT ?2 OR companion_day IS NOT ?3))",
            params![id, suite, day],
            |row| row.get(0),
        )
        .map_err(|error| error.to_string())?;
    if conflict {
        return Err("hosted-conversation-not-found".into());
    }
    Ok(())
}
