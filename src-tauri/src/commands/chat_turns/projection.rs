//! Display index of application-hosted turns (ZP-2026-0195.4).
//!
//! The Pi session file owns the effective history and the turn store owns
//! admission. `chat.sqlite` keeps what the product shows and searches: the user
//! message, the streaming or finished reply, and attachment rows. This is the
//! only writer of those rows, so it can also rebuild them.

use std::{
    collections::{HashMap, HashSet},
    path::Path,
};

use rusqlite::Connection;

use crate::commands::chat_database::{
    hosted::{
        hosted_conversation_rows, hosted_projection_differences, hosted_reply_metadata,
        open_hosted_index, project_companion_session, project_hosted_message,
        rebuild_hosted_conversation, update_hosted_message, HostedForkSession,
        HostedMessageProjection,
    },
    set_hosted_session_model_if_unset, ChatMessageMetadata, ChatMessageOrigin, ChatModelSelection,
    ChatSession,
};

use super::{
    pi_history::{classify_segment, EntryKind, PiHistory, Role},
    TurnSnapshot, TurnState,
};

/// The two rows one attempt owns: the user message it answers and its reply.
pub(super) struct Projection {
    user: HostedMessageProjection,
    reply: HostedMessageProjection,
    first_model_selection: Option<(String, ChatModelSelection)>,
    /// `(suite, opened day, model)` when the attempt's session is the suite's
    /// main chat. The ZP-2026-0225 migration clears both companion fields
    /// on demoted conversations so they project as ordinary ones.
    companion: Option<(String, String, ChatModelSelection)>,
}

impl Projection {
    /// An admitted attempt: its message and a streaming reply.
    pub(super) fn opening(turn: &TurnSnapshot) -> Self {
        Self::settled(turn, turn.state, turn.detail.as_deref(), "")
    }

    /// A settled attempt, or one still running, with the reply text to show.
    pub(super) fn settled(
        turn: &TurnSnapshot,
        state: TurnState,
        detail: Option<&str>,
        text: &str,
    ) -> Self {
        Self {
            user: user_row(turn, turn.context_compaction),
            reply: reply_row(turn, state, detail, text),
            first_model_selection: turn.first_model_selection.clone()
                .map(|selection| (turn.target.suite_id.clone(), selection)),
            companion: main_chat_projection(turn),
        }
    }
}

/// The main-chat row an attempt's session still needs, when it needs one.
fn main_chat_projection(turn: &TurnSnapshot) -> Option<(String, String, ChatModelSelection)> {
    let day = turn.companion_day.clone()?;
    let model = turn.companion.as_ref()?.model_selection.clone();
    Some((turn.target.suite_id.clone(), day, model))
}

/// Status the reply row carries for an attempt in this state.
pub(super) fn reply_metadata(state: TurnState, detail: Option<&str>) -> ChatMessageMetadata {
    let interruption_reason = match (state, detail) {
        (TurnState::Cancelled, Some("user-stop")) => Some("user-stop"),
        (TurnState::Interrupted, Some("suite-switch")) => Some("suite-switch"),
        (TurnState::Cancelled | TurnState::Interrupted, _) => Some("unknown"),
        _ => None,
    };
    let status = match state {
        TurnState::Succeeded => "completed",
        TurnState::Failed => "failed",
        TurnState::Cancelled => "cancelled",
        TurnState::Interrupted => "interrupted",
        _ => "streaming",
    };
    // A tool call without a committed result is the one outcome the product
    // cannot settle, so the row says so.
    hosted_reply_metadata(
        status,
        interruption_reason,
        (detail == Some(super::RESULT_UNCONFIRMED)).then_some(super::RESULT_UNCONFIRMED),
    )
}

/// The reply Pi committed for a finished attempt, with its entry id. The
/// attempt's marker must name its submission and message, so a segment that
/// belongs to another attempt is never taken for this one.
pub(super) fn committed_reply(
    history: Option<&PiHistory>,
    turn: &TurnSnapshot,
) -> Option<(String, String)> {
    classify_segment(history?.segment(
        &turn.target.attempt_id,
        &turn.submission_id,
        &turn.message_id,
    )?)
    .final_reply
}

/// Text the reply row shows. A finished attempt shows what Pi committed. Any
/// other attempt keeps the body that was already saved, or what Pi holds of it
/// when the index lost the row.
pub(super) fn reply_text(
    turn: &TurnSnapshot,
    saved: Option<&str>,
    history: Option<&PiHistory>,
) -> String {
    if turn.state == TurnState::Succeeded {
        return committed_reply(history, turn)
            .map(|(_, text)| text)
            .or_else(|| saved.filter(|text| !text.is_empty()).map(str::to_owned))
            .unwrap_or_default();
    }
    if let Some(text) = saved.filter(|text| !text.is_empty()) {
        return text.to_owned();
    }
    history
        .and_then(|history| {
            history.segment(
                &turn.target.attempt_id,
                &turn.submission_id,
                &turn.message_id,
            )
        })
        .map(|segment| {
            segment
                .iter()
                .filter_map(|entry| match &entry.kind {
                    EntryKind::Message(message) if message.role == Role::Assistant => {
                        (!message.text.is_empty()).then(|| message.text.as_str())
                    }
                    _ => None,
                })
                .collect::<Vec<_>>()
                .join("\n\n")
        })
        .unwrap_or_default()
}

fn user_row(turn: &TurnSnapshot, compacted: bool) -> HostedMessageProjection {
    // A message sent with only attachments is shown by their names.
    let content = if turn.message.trim().is_empty() && !turn.attachments.is_empty() {
        turn.attachments
            .iter()
            .map(|attachment| attachment.display_name.as_str())
            .collect::<Vec<_>>()
            .join(", ")
    } else {
        turn.message.clone()
    };
    let metadata = if compacted {
        ChatMessageMetadata::default().with_context_budget("summarized")
    } else {
        ChatMessageMetadata::default()
    };
    HostedMessageProjection {
        id: turn.message_id.clone(),
        conversation_id: turn.target.conversation_id.clone(),
        role: "user".into(),
        content,
        include_in_ai_history: true,
        created_at: turn.user_created_at.clone(),
        metadata,
        attachments: turn.attachments.clone(),
        origin: turn
            .fork_origins
            .as_ref()
            .map(|origins| origins.user.clone()),
    }
}

fn reply_row(
    turn: &TurnSnapshot,
    state: TurnState,
    detail: Option<&str>,
    text: &str,
) -> HostedMessageProjection {
    let mut metadata = reply_metadata(state, detail);
    if let Some(origins) = &turn.fork_origins {
        metadata = metadata.with_work_request_id(origins.work_request_id.clone());
    }
    HostedMessageProjection {
        id: turn.target.attempt_id.clone(),
        conversation_id: turn.target.conversation_id.clone(),
        role: "assistant".into(),
        content: text.into(),
        // Only a finished reply belongs to the history the read-only tools see.
        include_in_ai_history: state == TurnState::Succeeded,
        created_at: turn.created_at.clone(),
        metadata,
        attachments: Vec::new(),
        origin: turn
            .fork_origins
            .as_ref()
            .map(|origins| origins.reply.clone()),
    }
}

fn expected_rows(
    turns: &[TurnSnapshot],
    saved: &HashMap<String, String>,
    sessions: &Path,
) -> Result<Vec<HostedMessageProjection>, String> {
    let mut histories: HashMap<String, Option<PiHistory>> = HashMap::new();
    let mut messages = HashSet::new();
    // A single user row spans all its attempts. A checkpoint from a later
    // retry must survive a cold rebuild of the display index.
    let compacted: HashSet<_> = turns
        .iter()
        .filter(|turn| turn.context_compaction)
        .map(|turn| turn.message_id.as_str())
        .collect();
    let mut rows = Vec::with_capacity(turns.len() * 2);
    for turn in turns {
        if messages.insert(turn.message_id.as_str()) {
            rows.push(user_row(turn, compacted.contains(turn.message_id.as_str())));
        }
        let history = match turn.pi_session_file.as_deref() {
            Some(file) => match histories.get(file) {
                Some(history) => history.as_ref(),
                None => {
                    let history = PiHistory::read(sessions, file)?;
                    histories.insert(file.to_owned(), history);
                    histories.get(file).and_then(Option::as_ref)
                }
            },
            None => None,
        };
        let text = if turn.fork_origins.is_some() {
            committed_reply(history, turn)
                .filter(|(leaf, _)| turn.pi_leaf.as_ref() == Some(leaf))
                .map(|(_, text)| text)
                .ok_or("hosted-fork-history-missing")?
        } else {
            reply_text(
                turn,
                saved.get(&turn.target.attempt_id).map(String::as_str),
                history,
            )
        };
        rows.push(reply_row(turn, turn.state, turn.detail.as_deref(), &text));
    }
    Ok(rows)
}

pub(super) struct Index {
    connection: Connection,
}

impl Index {
    pub(super) fn open(path: &Path) -> Result<Self, String> {
        Ok(Self {
            connection: open_hosted_index(path)?,
        })
    }

    pub(super) fn prepare_fork(
        &self,
        source: ChatMessageOrigin,
        suite_id: &str,
        id: String,
    ) -> Result<HostedForkSession, String> {
        crate::commands::chat_database::hosted::hosted_fork_session(
            &self.connection,
            source,
            suite_id,
            id,
        )
    }

    pub(super) fn read_fork(
        &self,
        fork: &HostedForkSession,
    ) -> Result<Option<ChatSession>, String> {
        crate::commands::chat_database::hosted::read_hosted_fork(&self.connection, fork)
    }

    pub(super) fn publish_fork(
        &mut self,
        fork: &HostedForkSession,
        turns: &[TurnSnapshot],
        sessions: &Path,
    ) -> Result<ChatSession, String> {
        if let Some(session) = self.read_fork(fork)? {
            return Ok(session);
        }
        if turns.is_empty() {
            return Err("hosted-fork-turns-missing".into());
        }
        let rows = expected_rows(turns, &HashMap::new(), sessions)?;
        crate::commands::chat_database::hosted::publish_hosted_fork(
            &mut self.connection,
            fork,
            &rows,
            || super::fork::crash_at("projection-transaction"),
        )
    }

    /// Write one attempt's rows. The user message is written once; the reply
    /// row is created when it is missing and updated afterwards.
    pub(super) fn project(&mut self, projection: &Projection) -> Result<(), String> {
        if let Some((suite, day, model)) = &projection.companion {
            project_companion_session(
                &self.connection,
                &projection.user.conversation_id,
                suite,
                day,
                &projection.user.created_at,
                model,
            )?;
        }
        if let Some((suite_id, selection)) = projection.first_model_selection.as_ref() {
            set_hosted_session_model_if_unset(
                &self.connection,
                &projection.user.conversation_id,
                suite_id,
                selection,
            )?;
        }
        project_hosted_message(&mut self.connection, &projection.user)?;
        let reply = &projection.reply;
        if update_hosted_message(
            &mut self.connection,
            &reply.id,
            &reply.conversation_id,
            &reply.content,
            reply.metadata.clone(),
            reply.include_in_ai_history,
        )?
        .is_none()
        {
            project_hosted_message(&mut self.connection, reply)?;
        }
        Ok(())
    }

    /// Save the streaming body as it is now.
    pub(super) fn flush(
        &mut self,
        conversation_id: &str,
        attempt_id: &str,
        reply: &str,
    ) -> Result<(), String> {
        update_hosted_message(
            &mut self.connection,
            attempt_id,
            conversation_id,
            reply,
            reply_metadata(TurnState::Running, None),
            false,
        )?
        .map(|_| ())
        .ok_or_else(|| "hosted-reply-row-missing".to_owned())
    }

    /// Bring a conversation's rows level with its attempts, then read them
    /// back. Bodies already on disk are kept; only a finished reply is taken
    /// from Pi, so live and rebuilt indexes show the same text.
    pub(super) fn repair(&mut self, turns: &[TurnSnapshot], sessions: &Path) -> Result<(), String> {
        let Some(first) = turns.first() else {
            return Ok(());
        };
        let conversation_id = &first.target.conversation_id;
        // The session's own binding decides whether it is the main chat; the
        // newest attempt that still carries a companion submission names the model.
        if let Some(day) = first.companion_day.as_deref() {
            if let Some((_, _, model)) =
                turns.iter().rev().find_map(|turn| main_chat_projection(turn))
            {
                project_companion_session(
                    &self.connection,
                    conversation_id,
                    &first.target.suite_id,
                    day,
                    &first.user_created_at,
                    &model,
                )?;
            }
        }
        if let Some(selection) = turns.iter().find_map(|turn| turn.first_model_selection.as_ref()) {
            set_hosted_session_model_if_unset(
                &self.connection,
                conversation_id,
                &first.target.suite_id,
                selection,
            )?;
        }
        let saved = hosted_conversation_rows(&self.connection, conversation_id)?
            .into_iter()
            .map(|row| (row.id, row.content))
            .collect::<HashMap<_, _>>();
        let expected = expected_rows(turns, &saved, sessions)?;
        if hosted_projection_differences(&self.connection, conversation_id, &expected)?.is_empty() {
            return Ok(());
        }
        rebuild_hosted_conversation(&mut self.connection, conversation_id, &expected)?;
        let left = hosted_projection_differences(&self.connection, conversation_id, &expected)?;
        if !left.is_empty() {
            return Err(format!(
                "hosted-projection-mismatch: {} row(s) differ",
                left.len()
            ));
        }
        Ok(())
    }
}
