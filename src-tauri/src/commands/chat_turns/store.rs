use std::{
    fs,
    path::{Path, PathBuf},
    time::Duration,
};

use rusqlite::{params, Connection, OptionalExtension, Row, TransactionBehavior};

mod companion;
mod fork;

use super::{
    ChatModelSelection, CommitEvents, TurnAdmission, TurnCommit, TurnSnapshot, TurnState,
    TurnSubmission, TurnTarget,
};
use crate::commands::chat_database::hosted::{chat_timestamp, HostedAttachmentRecord};

const MAX_USER_MESSAGE_BYTES: usize = 64 * 1024;

/// One recorded fact of an attempt's visible work process (ZP-2026-0217).
pub(super) enum EventKind {
    /// Reply text that arrived before the tool calls that follow it.
    Reply,
    /// One tool or application call.
    Tool,
}

pub(super) struct EventRow {
    pub(super) attempt_id: String,
    /// Arrival order within the attempt. The host assigns it; nothing reorders it.
    pub(super) seq: i64,
    pub(super) kind: EventKind,
    pub(super) text: String,
    pub(super) prefix: usize,
    pub(super) tool_call_id: Option<String>,
    /// The tool's name, once the worker asked for the call.
    pub(super) name: Option<String>,
    pub(super) execution_id: Option<String>,
    /// The broker operation that answers the call, when it records one.
    pub(super) operation_id: Option<String>,
    /// `None` until the host saw the execution end or Pi committed the result.
    pub(super) outcome: Option<String>,
    /// Pi committed a tool result that reports an error.
    pub(super) error: bool,
}

/// Pi session files live beside this store, under the conversation root.
pub(super) const SESSION_DIRECTORY: &str = "pi-sessions";
const CHAT_DATABASE_FILE: &str = "chat.sqlite";

const SCHEMA: &str = "
CREATE TABLE IF NOT EXISTS turn_sessions (
    conversation_id TEXT PRIMARY KEY NOT NULL,
    suite_id TEXT NOT NULL,
    pi_session_id TEXT UNIQUE NOT NULL
);
CREATE TABLE IF NOT EXISTS turn_user_messages (
    conversation_id TEXT NOT NULL REFERENCES turn_sessions(conversation_id) ON DELETE CASCADE,
    message_id TEXT NOT NULL,
    body TEXT NOT NULL,
    PRIMARY KEY (conversation_id, message_id)
);
CREATE TABLE IF NOT EXISTS turn_attempts (
    sequence INTEGER PRIMARY KEY,
    attempt_id TEXT UNIQUE NOT NULL,
    conversation_id TEXT NOT NULL,
    message_id TEXT NOT NULL,
    submission_id TEXT NOT NULL,
    retry_attempt_id TEXT REFERENCES turn_attempts(attempt_id),
    task_id TEXT UNIQUE,
    state TEXT NOT NULL CHECK (state IN (
        'accepted', 'running', 'stopping', 'stop-failed',
        'succeeded', 'cancelled', 'failed', 'interrupted'
    )),
    active INTEGER GENERATED ALWAYS AS (state IN (
        'accepted', 'running', 'stopping', 'stop-failed'
    )) STORED,
    detail TEXT,
    UNIQUE (conversation_id, submission_id),
    FOREIGN KEY (conversation_id, message_id)
        REFERENCES turn_user_messages(conversation_id, message_id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS one_active_attempt_per_conversation
    ON turn_attempts(conversation_id) WHERE active = 1;
CREATE TABLE IF NOT EXISTS turn_events (
    attempt_id TEXT NOT NULL REFERENCES turn_attempts(attempt_id) ON DELETE CASCADE,
    seq INTEGER NOT NULL,
    conversation_id TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('reply', 'tool')),
    text TEXT NOT NULL DEFAULT '',
    prefix INTEGER NOT NULL DEFAULT 0,
    tool_call_id TEXT,
    call_id TEXT,
    name TEXT,
    execution_id TEXT,
    operation_id TEXT,
    outcome TEXT CHECK (outcome IS NULL OR outcome IN (
        'succeeded', 'failed', 'cancelled'
    )),
    error INTEGER NOT NULL DEFAULT 0,
    result_id TEXT,
    hidden INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (attempt_id, seq)
);
CREATE INDEX IF NOT EXISTS turn_events_by_conversation
    ON turn_events(conversation_id, attempt_id, seq);
";

/// Columns of stores created before ZP-2026-0195.4. A fresh store gains them
/// right after `SCHEMA`, so every store ends with the same shape.
const COLUMNS: &[(&str, &str)] = &[
    ("turn_sessions", "pi_session_file TEXT"),
    ("turn_sessions", "companion_day TEXT"),
    ("turn_sessions", "deleting INTEGER NOT NULL DEFAULT 0"),
    ("turn_attempts", "companion_json TEXT"),
    ("turn_user_messages", "created_at TEXT NOT NULL DEFAULT ''"),
    ("turn_user_messages", "attachments_json TEXT"),
    ("turn_attempts", "created_at TEXT NOT NULL DEFAULT ''"),
    ("turn_attempts", "pi_branch_from TEXT"),
    ("turn_attempts", "pi_marker TEXT"),
    ("turn_attempts", "pi_leaf TEXT"),
    (
        "turn_attempts",
        "projection_pending INTEGER NOT NULL DEFAULT 0",
    ),
    ("turn_attempts", "edits_message_id TEXT"),
    ("turn_attempts", "fork_origins_json TEXT"),
    ("turn_attempts", "first_configuration_id TEXT"),
    ("turn_attempts", "first_model_id TEXT"),
    ("turn_attempts", "context_compaction INTEGER NOT NULL DEFAULT 0"),
    ("turn_attempts", "event_seq INTEGER NOT NULL DEFAULT 0"),
];

const SNAPSHOTS: &str = "
SELECT s.suite_id, s.conversation_id, a.attempt_id, s.pi_session_id,
       a.submission_id, m.message_id, m.body, a.state, a.detail, a.retry_attempt_id, a.task_id,
       s.pi_session_file, a.created_at, a.pi_branch_from, a.pi_marker, a.pi_leaf,
       a.projection_pending, m.created_at, m.attachments_json, a.edits_message_id, a.fork_origins_json,
       a.first_configuration_id, a.first_model_id, a.context_compaction, s.companion_day, a.companion_json
FROM turn_attempts a
JOIN turn_sessions s ON s.conversation_id = a.conversation_id
JOIN turn_user_messages m ON m.conversation_id = a.conversation_id AND m.message_id = a.message_id
";

/// Tail of an update for one active attempt; `?3` is the suite.
const ACTIVE_ATTEMPT: &str = " AND active = 1
   AND EXISTS (SELECT 1 FROM turn_sessions
               WHERE conversation_id = turn_attempts.conversation_id AND suite_id = ?3)";

pub(super) struct TurnStore {
    connection: Connection,
    sessions: PathBuf,
    chat_database: PathBuf,
    /// Candidate main-chat IDs this host issued for suites without a binding.
    candidates: std::collections::HashMap<String, String>,
    #[cfg(test)]
    pub(super) test_day: Option<String>,
}

/// Store layout versions. 1: additive columns (ZP-2026-0195.4). 2: one main chat
/// per suite replaces the per-day companion binding (ZP-2026-0225).
pub(super) const STORE_VERSION: i64 = 2;

impl TurnStore {
    pub(super) fn open(path: &Path) -> Result<Self, String> {
        let parent = path.parent().ok_or("Missing chat turn store directory")?;
        Self::open_at(
            path,
            parent.join(SESSION_DIRECTORY),
            parent.join(CHAT_DATABASE_FILE),
        )
    }

    fn open_at(path: &Path, sessions: PathBuf, chat_database: PathBuf) -> Result<Self, String> {
        let parent = path.parent().ok_or("Missing chat turn store directory")?;
        fs::create_dir_all(parent).map_err(|error| error.to_string())?;
        let mut connection = Connection::open(path).map_err(database_error)?;
        connection
            .busy_timeout(Duration::from_millis(250))
            .map_err(database_error)?;
        connection
            .pragma_update(None, "foreign_keys", "ON")
            .map_err(database_error)?;
        connection
            .pragma_update(None, "synchronous", "FULL")
            .map_err(database_error)?;
        // Keep ownership of recovery and active work with one host, including
        // when different app identifiers are pointed at the same profile.
        connection
            .pragma_update(None, "locking_mode", "EXCLUSIVE")
            .map_err(database_error)?;
        let transaction = connection
            .transaction_with_behavior(TransactionBehavior::Exclusive)
            .map_err(database_error)?;
        let version: i64 = transaction
            .pragma_query_value(None, "user_version", |row| row.get(0))
            .map_err(database_error)?;
        if version > STORE_VERSION {
            return Err("hosted-store-newer-version".into());
        }
        transaction.execute_batch(SCHEMA).map_err(database_error)?;
        transaction
            .execute_batch(fork::SCHEMA)
            .map_err(database_error)?;
        add_missing_columns(&transaction)?;
        if version < 2 {
            companion::migrate_to_main_chat(&transaction)?;
        }
        transaction
            .execute_batch(companion::SCHEMA)
            .map_err(database_error)?;
        if version < STORE_VERSION {
            transaction
                .pragma_update(None, "user_version", STORE_VERSION)
                .map_err(database_error)?;
        }
        transaction.commit().map_err(database_error)?;
        Ok(Self {
            connection,
            sessions,
            chat_database,
            candidates: Default::default(),
            #[cfg(test)]
            test_day: None,
        })
    }

    /// The local day a main chat is stamped with when it is first opened. Time
    /// alone never changes a binding: this is read once per new conversation.
    fn today(&self) -> String {
        #[cfg(test)]
        if let Some(day) = &self.test_day {
            return day.clone();
        }
        chrono::Local::now().date_naive().to_string()
    }

    pub(super) fn sessions_directory(&self) -> &Path {
        &self.sessions
    }

    pub(super) fn chat_database_path(&self) -> &Path {
        &self.chat_database
    }

    pub(super) fn admit(&mut self, input: &TurnSubmission) -> Result<TurnAdmission, String> {
        let message = input.message.as_deref();
        let retry = input.retry_attempt_id.as_deref();
        let edit = input.edits_message_id.as_deref();
        let with_attachments = has_attachments(input);
        validate_payload(input)?;
        // The local day a new main chat is stamped with; a bound one keeps its own.
        let opened_day = input.companion.as_ref().map(|_| self.today());

        let transaction = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(database_error)?;
        let binding = transaction
            .query_row(
                "SELECT suite_id, companion_day, deleting FROM turn_sessions WHERE conversation_id = ?1",
                [&input.conversation_id],
                |row| Ok((row.get::<_, String>(0)?, row.get::<_, Option<String>>(1)?, row.get::<_, bool>(2)?)),
            )
            .optional()
            .map_err(database_error)?;
        if binding
            .as_ref()
            .is_some_and(|(suite, _, _)| suite != &input.suite_id)
        {
            return Err("Chat conversation belongs to another suite".into());
        }

        if let Some(snapshot) = replay_submission(&transaction, input)? {
            return Ok(TurnAdmission::Replay(snapshot));
        }
        if !with_attachments && message.is_some_and(|body| body.trim().is_empty()) {
            return Err("Supply a user message or an attachment".into());
        }

        if binding.as_ref().is_some_and(|(_, _, deleting)| *deleting) {
            return Err("hosted-delete-pending".into());
        }
        if let Some(companion) = &input.companion {
            if let Some(busy) = companion::admit(
                &transaction,
                input,
                companion,
                self.candidates.get(&input.suite_id).map(String::as_str),
                binding.is_some(),
            )? {
                return Ok(TurnAdmission::Busy(busy));
            }
        } else if binding.as_ref().is_some_and(|(_, day, _)| day.is_some()) {
            return Err("companion-target-changed".into());
        }
        if let Some(snapshot) = transaction
            .query_row(
                &format!("{SNAPSHOTS} WHERE a.conversation_id = ?1 AND a.active = 1"),
                [&input.conversation_id],
                read_snapshot,
            )
            .optional()
            .map_err(database_error)?
        {
            return Ok(TurnAdmission::Busy(snapshot));
        }
        let first_selection = input.first_model_selection.as_ref();
        if first_selection.is_some() && binding.is_some() {
            let already_bound = transaction.query_row(
                "SELECT EXISTS(SELECT 1 FROM turn_attempts
                 WHERE conversation_id = ?1 AND first_configuration_id IS NOT NULL)",
                [&input.conversation_id],
                |row| row.get::<_, bool>(0),
            ).map_err(database_error)?;
            if already_bound {
                return Err("hosted-model-selection-changed".into());
            }
        }

        // A second window may have advanced the conversation since the user
        // opened the editor. Check the tail inside the admission transaction.
        let latest_attempt = || {
            transaction
                .query_row(
                    "SELECT attempt_id, message_id FROM turn_attempts
                     WHERE conversation_id = ?1 ORDER BY sequence DESC LIMIT 1",
                    [&input.conversation_id],
                    |row| Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?)),
                )
                .optional()
                .map_err(database_error)
        };
        let (message_id, branch_from, created_at) = if let Some(retry_id) = retry {
            let original = get_snapshot(
                &transaction,
                &TurnTarget {
                    suite_id: input.suite_id.clone(),
                    conversation_id: input.conversation_id.clone(),
                    attempt_id: retry_id.into(),
                },
            )?
            .ok_or("Chat retry target was not found")?;
            if original.state.is_active() {
                return Err("This chat attempt cannot be retried".into());
            }
            // A retry continues from its own attempt's boundary and leaves the
            // earlier segment in the file, so it can only replace the newest attempt.
            if latest_attempt()?.is_none_or(|(id, _)| id != retry_id) {
                return Err("Only the latest chat attempt can be retried".into());
            }
            if !with_attachments && original.message.trim().is_empty() {
                return Err("Supply a user message or an attachment".into());
            }
            (
                original.message_id,
                original.pi_branch_from,
                chat_timestamp(),
            )
        } else if let Some(edited) = edit {
            // Retries reuse the same user message. Independent conversations
            // still allow reopening an earlier point in their history.
            if input.companion.is_some() && latest_attempt()?.is_none_or(|(_, id)| id != edited) {
                return Err("Only the latest main chat message can be edited".into());
            }
            // The edited message reopens where its own first attempt began.
            let branch_from: Option<Option<String>> = transaction
                .query_row(
                    "SELECT pi_branch_from FROM turn_attempts
                     WHERE conversation_id = ?1 AND message_id = ?2 ORDER BY sequence ASC LIMIT 1",
                    params![input.conversation_id, edited],
                    |row| row.get(0),
                )
                .optional()
                .map_err(database_error)?;
            let branch_from = branch_from.ok_or("Chat edit target was not found")?;
            let (message_id, created_at) = insert_user_message(&transaction, input, message)?;
            (message_id, branch_from, created_at)
        } else {
            let branch_from = if binding.is_none() {
                transaction
                    .execute(
                        "INSERT INTO turn_sessions (conversation_id, suite_id, pi_session_id, companion_day)
                         VALUES (?1, ?2, 'session-' || lower(hex(randomblob(16))), ?3)",
                        params![input.conversation_id, input.suite_id, opened_day],
                    )
                    .map_err(database_error)?;
                None
            } else {
                effective_leaf(&transaction, &input.conversation_id)?
            };
            let (message_id, created_at) = insert_user_message(&transaction, input, message)?;
            (message_id, branch_from, created_at)
        };

        let attempt_id = transaction
            .query_row(
                "INSERT INTO turn_attempts
                    (conversation_id, attempt_id, message_id, submission_id, retry_attempt_id,
                     state, created_at, pi_branch_from, edits_message_id,
                     projection_pending, first_configuration_id, first_model_id, companion_json)
                 VALUES (?1, 'turn-' || lower(hex(randomblob(16))), ?2, ?3, ?4, 'accepted', ?5, ?6, ?7, ?8, ?9, ?10, ?11)
                 RETURNING attempt_id",
                params![
                    input.conversation_id,
                    message_id,
                    input.submission_id,
                    retry,
                    created_at,
                    branch_from,
                    edit,
                    first_selection.is_some() || input.companion.is_some(),
                    first_selection.map(|selection| selection.configuration_id.as_str()),
                    first_selection.map(|selection| selection.model_id.as_str()),
                    input.companion.as_ref().map(serde_json::to_string).transpose().map_err(|error| error.to_string())?,
                ],
                |row| row.get(0),
            )
            .map_err(database_error)?;
        let snapshot = get_snapshot(
            &transaction,
            &TurnTarget {
                suite_id: input.suite_id.clone(),
                conversation_id: input.conversation_id.clone(),
                attempt_id,
            },
        )?
        .ok_or("Chat turn was not saved")?;
        transaction.commit().map_err(database_error)?;
        if input.companion.is_some() {
            self.candidates.remove(&input.suite_id);
        }
        Ok(TurnAdmission::Accepted(snapshot))
    }

    pub(super) fn replay(&self, input: &TurnSubmission) -> Result<Option<TurnSnapshot>, String> {
        validate_payload(input)?;
        replay_submission(&self.connection, input)
    }

    pub(super) fn get(&self, target: &TurnTarget) -> Result<Option<TurnSnapshot>, String> {
        get_snapshot(&self.connection, target)
    }

    pub(super) fn active(&self, suite_id: Option<&str>) -> Result<Vec<TurnSnapshot>, String> {
        let sql = format!(
            "{SNAPSHOTS} WHERE a.active = 1 AND (?1 IS NULL OR s.suite_id = ?1) ORDER BY a.sequence"
        );
        let mut statement = self.connection.prepare(&sql).map_err(database_error)?;
        let rows = statement
            .query_map([suite_id], read_snapshot)
            .map_err(database_error)?;
        rows.collect::<Result<_, _>>().map_err(database_error)
    }

    pub(super) fn conversation(
        &self,
        suite_id: &str,
        conversation_id: &str,
    ) -> Result<Vec<TurnSnapshot>, String> {
        self.conversation_page(suite_id, conversation_id, None)
    }

    pub(super) fn conversation_page(
        &self,
        suite_id: &str,
        conversation_id: &str,
        attempt_ids: Option<&[String]>,
    ) -> Result<Vec<TurnSnapshot>, String> {
        let mut query = format!("{SNAPSHOTS} WHERE s.suite_id = ?1 AND s.conversation_id = ?2");
        let mut values = vec![suite_id, conversation_id];
        if let Some(ids) = attempt_ids {
            if ids.is_empty() {
                return Ok(Vec::new());
            }
            query.push_str(&format!(
                " AND a.attempt_id IN ({})",
                vec!["?"; ids.len()].join(",")
            ));
            values.extend(ids.iter().map(String::as_str));
        }
        query.push_str(" ORDER BY a.sequence");
        let mut statement = self.connection.prepare(&query).map_err(database_error)?;
        let rows = statement
            .query_map(rusqlite::params_from_iter(values), read_snapshot)
            .map_err(database_error)?;
        rows.collect::<Result<_, _>>().map_err(database_error)
    }

    pub(super) fn is_companion(&self, suite: &str, id: &str) -> Result<bool, String> {
        self.connection.query_row(
            "SELECT EXISTS(SELECT 1 FROM turn_sessions WHERE suite_id = ?1 AND conversation_id = ?2
             AND companion_day IS NOT NULL AND deleting = 0)", params![suite, id], |row| row.get(0),
        ).map_err(database_error)
    }

    /// Attempts a previous host left open, or whose display index still owes a write.
    pub(super) fn unfinished(&self) -> Result<Vec<TurnSnapshot>, String> {
        let mut statement = self
            .connection
            .prepare(&format!(
                "{SNAPSHOTS} WHERE a.active = 1 OR a.projection_pending = 1 ORDER BY a.sequence"
            ))
            .map_err(database_error)?;
        let rows = statement
            .query_map([], read_snapshot)
            .map_err(database_error)?;
        rows.collect::<Result<_, _>>().map_err(database_error)
    }

    pub(super) fn pending_projection(
        &self,
        suite_id: Option<&str>,
        conversation_id: Option<&str>,
    ) -> Result<Vec<TurnSnapshot>, String> {
        let mut statement = self
            .connection
            .prepare(&format!(
                "{SNAPSHOTS} WHERE a.projection_pending = 1 AND s.deleting = 0 AND a.active = 0
                 AND (?1 IS NULL OR s.suite_id = ?1) AND (?2 IS NULL OR s.conversation_id = ?2)
                 ORDER BY a.sequence"
            ))
            .map_err(database_error)?;
        let rows = statement
            .query_map(params![suite_id, conversation_id], read_snapshot)
            .map_err(database_error)?;
        rows.collect::<Result<_, _>>().map_err(database_error)
    }

    /// Record one durable Pi entry that proves nothing about the work process.
    #[cfg(test)]
    pub(super) fn record_commit(
        &mut self,
        target: &TurnTarget,
        commit: &TurnCommit,
    ) -> Result<bool, String> {
        self.record_commit_with(target, commit, &CommitEvents::default())
    }

    /// Record one durable Pi entry in arrival order. The marker opens the
    /// attempt's segment at its boundary; each later entry advances the cursor.
    /// What the entry proves about the visible work process is written in the
    /// same transaction, so an event exists exactly when its entry is recorded.
    /// Returns whether any event was written.
    pub(super) fn record_commit_with(
        &mut self,
        target: &TurnTarget,
        commit: &TurnCommit,
        events: &CommitEvents,
    ) -> Result<bool, String> {
        let transaction = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(database_error)?;
        let (file, branch_from, marker, leaf, mut seq): (
            Option<String>,
            Option<String>,
            Option<String>,
            Option<String>,
            i64,
        ) = transaction
            .query_row(
                "SELECT s.pi_session_file, a.pi_branch_from, a.pi_marker, a.pi_leaf, a.event_seq
                 FROM turn_attempts a
                 JOIN turn_sessions s ON s.conversation_id = a.conversation_id
                 WHERE a.conversation_id = ?1 AND a.attempt_id = ?2 AND a.active = 1
                   AND s.suite_id = ?3",
                params![target.conversation_id, target.attempt_id, target.suite_id],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?, row.get(4)?)),
            )
            .optional()
            .map_err(database_error)?
            .ok_or("turn-not-running")?;
        let opens_segment = (commit.kind == "custom"
            && commit.role.is_none()
            && commit.custom_type.as_deref() == Some(super::pi_history::ATTEMPT_ENTRY))
            || (commit.kind.is_empty() && commit.role.is_none());
        // The marker opens the segment at its boundary, once. A message
        // continues the chain the marker started.
        let breaks_chain = if opens_segment {
            marker.is_some() || commit.parent_id != branch_from
        } else {
            marker.is_none() || commit.parent_id != leaf
        };
        if breaks_chain {
            return Err("pi-session-chain-broken".into());
        }
        let file = match file {
            Some(file) if file != commit.file => return Err("pi-session-file-conflict".into()),
            Some(file) => file,
            None => commit.file.clone(),
        };
        let attempt = target.attempt_id.as_str();
        let first = seq;
        let mut checkpoint_written = false;
        if let Some(fragment) = &events.fragment {
            seq += 1;
            transaction
                .execute(
                    "INSERT INTO turn_events (attempt_id, seq, conversation_id, kind, text, prefix)
                     VALUES (?1, ?2, ?3, 'reply', ?4, ?5)",
                    params![
                        attempt,
                        seq,
                        target.conversation_id,
                        fragment.text,
                        fragment.prefix as i64
                    ],
                )
                .map_err(database_error)?;
        }
        // Pi runs declared calls one at a time, in this order.
        if commit.role.as_deref() == Some("assistant") {
            for id in &commit.tool_call_ids {
                seq += 1;
                transaction
                    .execute(
                        "INSERT INTO turn_events (attempt_id, seq, conversation_id, kind, tool_call_id)
                         VALUES (?1, ?2, ?3, 'tool', ?4)",
                        params![attempt, seq, target.conversation_id, id],
                    )
                    .map_err(database_error)?;
            }
        }
        // Pi can name a call differently in its tool result than in the
        // assistant message that declared it, so an id alone does not pair
        // them. Pi runs declared calls one at a time, in order: the result
        // answers the call the host saw last, else the call its id names,
        // else the earliest step still without a result.
        if commit.role.as_deref() == Some("toolResult") {
            if let Some(id) = &commit.tool_call_id {
                let outcome = match events.outcome.as_deref() {
                    Some(outcome) => outcome.to_owned(),
                    None if commit.is_error => "failed".into(),
                    None => "succeeded".into(),
                };
                let close = |step: &str| {
                    format!(
                        "UPDATE turn_events SET outcome = ?2, error = ?3, result_id = ?4
                         WHERE attempt_id = ?1 AND kind = 'tool' AND result_id IS NULL
                           AND seq = (SELECT MIN(seq) FROM turn_events
                                      WHERE attempt_id = ?1 AND kind = 'tool'
                                        AND result_id IS NULL AND {step})"
                    )
                };
                let mut written = 0;
                if let Some(current) = &events.current_call {
                    written = transaction
                        .execute(&close("tool_call_id = ?5"), params![attempt, outcome, commit.is_error, id, current])
                        .map_err(database_error)?;
                }
                if written == 0 {
                    written = transaction
                        .execute(&close("(tool_call_id = ?5 OR call_id = ?5)"), params![attempt, outcome, commit.is_error, id, id])
                        .map_err(database_error)?;
                }
                if written == 0 {
                    written = transaction
                        .execute(&close("1 = 1"), params![attempt, outcome, commit.is_error, id])
                        .map_err(database_error)?;
                }
                // A result without a declared step still takes its place in order.
                if written == 0 {
                    seq += 1;
                    transaction
                        .execute(
                            "INSERT INTO turn_events
                                (attempt_id, seq, conversation_id, kind, tool_call_id, outcome, error, result_id)
                             VALUES (?1, ?2, ?3, 'tool', ?4, ?5, ?6, ?4)",
                            params![attempt, seq, target.conversation_id, id, outcome, commit.is_error],
                        )
                        .map_err(database_error)?;
                }
            }
        }
        transaction
            .execute(
                "UPDATE turn_sessions SET pi_session_file = ?2 WHERE conversation_id = ?1",
                params![target.conversation_id, file],
            )
            .map_err(database_error)?;
        if commit.kind == "compaction" {
            checkpoint_written = transaction
                .execute(
                    "UPDATE turn_attempts SET context_compaction = 1
                     WHERE conversation_id = ?1 AND attempt_id = ?2 AND active = 1",
                    params![target.conversation_id, target.attempt_id],
                )
                .map_err(database_error)? > 0;
        }
        transaction
            .execute(
                &format!(
                    "UPDATE turn_attempts
                     SET pi_leaf = ?4, pi_marker = COALESCE(pi_marker, ?4), event_seq = ?5
                     WHERE conversation_id = ?1 AND attempt_id = ?2{ACTIVE_ATTEMPT}"
                ),
                params![
                    target.conversation_id,
                    target.attempt_id,
                    target.suite_id,
                    commit.id,
                    seq
                ],
            )
            .map_err(database_error)?;
        transaction.commit().map_err(database_error)?;
        Ok(seq > first || checkpoint_written)
    }

    /// The worker asked for a tool call. It belongs to the earliest declared
    /// step the worker has not asked for yet; an id that names a step exactly
    /// is preferred, since Pi need not name a call in its result as it did in
    /// the assistant message. A `None` name is an internal call the product
    /// does not show as work: its step is kept hidden so its result cannot
    /// bring it back, whether or not the call was declared. A step that
    /// already holds the result Pi committed is left alone, whatever the note
    /// says: the attempt already knows the call, so no step is added either.
    /// Returns the id the step was declared with. Late calls for a settled
    /// attempt change nothing.
    pub(super) fn note_tool_call(
        &mut self,
        target: &TurnTarget,
        call_id: &str,
        name: Option<&str>,
    ) -> Result<Option<String>, String> {
        let transaction = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(database_error)?;
        let seq: i64 = transaction
            .query_row(
                &format!(
                    "SELECT turn_attempts.event_seq FROM turn_attempts
                     WHERE turn_attempts.conversation_id = ?1 AND turn_attempts.attempt_id = ?2{ACTIVE_ATTEMPT}"
                ),
                params![target.conversation_id, target.attempt_id, target.suite_id],
                |row| row.get(0),
            )
            .optional()
            .map_err(database_error)?
            .ok_or("turn-not-running")?;
        let attempt = target.attempt_id.as_str();
        let unasked = "attempt_id = ?1 AND kind = 'tool' AND name IS NULL AND hidden = 0
                       AND result_id IS NULL";
        let step = |condition: &str| {
            format!("SELECT tool_call_id FROM turn_events WHERE {unasked} AND {condition} ORDER BY seq LIMIT 1")
        };
        let pick = |condition: &str, parameter: &str| {
            transaction
                .query_row(&step(condition), params![attempt, parameter], |row| {
                    row.get(0)
                })
                .optional()
                .map_err(database_error)
        };
        // The last condition only keeps the parameter bound: it takes the earliest unasked step.
        let declared = pick("tool_call_id = ?2", call_id)?
            .or(pick("call_id = ?2", call_id)?)
            .or(pick("?2 IS NOT NULL", call_id)?);
        let noted = match (declared, name) {
            (Some(declared), name) => {
                transaction
                    .execute(
                        "UPDATE turn_events SET name = ?2, call_id = ?3, hidden = ?4
                         WHERE attempt_id = ?1 AND kind = 'tool' AND tool_call_id = ?5
                           AND result_id IS NULL",
                        params![attempt, name, call_id, name.is_none(), declared],
                    )
                    .map_err(database_error)?;
                Some(declared)
            }
            // A call nobody declared still takes its place in order, unless the
            // attempt already knows its id under another name or with its
            // result committed.
            (None, name) => {
                let known: Option<String> = transaction
                    .query_row(
                        "SELECT tool_call_id FROM turn_events
                         WHERE attempt_id = ?1 AND kind = 'tool'
                           AND (tool_call_id = ?2 OR call_id = ?2)
                         ORDER BY seq LIMIT 1",
                        params![attempt, call_id],
                        |row| row.get(0),
                    )
                    .optional()
                    .map_err(database_error)?;
                if let Some(known) = known {
                    Some(known)
                } else {
                    transaction
                        .execute(
                            "INSERT INTO turn_events
                                (attempt_id, seq, conversation_id, kind, tool_call_id, call_id, name, hidden)
                             VALUES (?1, ?2, ?3, 'tool', ?4, ?4, ?5, ?6)",
                            params![attempt, seq + 1, target.conversation_id, call_id, name, name.is_none()],
                        )
                        .map_err(database_error)?;
                    transaction
                        .execute(
                            "UPDATE turn_attempts SET event_seq = ?2 WHERE attempt_id = ?1",
                            params![attempt, seq + 1],
                        )
                        .map_err(database_error)?;
                    Some(call_id.to_owned())
                }
            }
        };
        transaction.commit().map_err(database_error)?;
        Ok(noted)
    }

    /// The broker's operation that answers a call, once the call is answered.
    /// The step is found by the id it was declared with, or by the id the
    /// worker used for the call. A step that already holds the result Pi
    /// committed is left alone. Returns whether a step was changed.
    pub(super) fn note_tool_operation(
        &mut self,
        target: &TurnTarget,
        declared: Option<&str>,
        call_id: &str,
        operation_id: Option<&str>,
    ) -> Result<bool, String> {
        let count = self
            .connection
            .execute(
                "UPDATE turn_events SET operation_id = ?2
                 WHERE attempt_id = ?1 AND kind = 'tool' AND (tool_call_id = ?3 OR call_id = ?4)
                   AND result_id IS NULL
                   AND EXISTS (SELECT 1 FROM turn_attempts a
                               JOIN turn_sessions s ON s.conversation_id = a.conversation_id
                               WHERE a.attempt_id = turn_events.attempt_id
                                 AND a.active = 1 AND s.suite_id = ?5)",
                params![
                    target.attempt_id,
                    operation_id,
                    declared.unwrap_or(call_id),
                    call_id,
                    target.suite_id
                ],
            )
            .map_err(database_error)?;
        Ok(count > 0)
    }

    /// The host started the execution answering the attempt's current call.
    /// How the execution ended is not a result: only what Pi commits is.
    /// Returns whether a step was changed.
    pub(super) fn note_execution(
        &mut self,
        target: &TurnTarget,
        call_id: Option<&str>,
        execution_id: &str,
    ) -> Result<bool, String> {
        let Some(call_id) = call_id else {
            return Ok(false);
        };
        let count = self
            .connection
            .execute(
                "UPDATE turn_events SET execution_id = ?2
                 WHERE attempt_id = ?1 AND kind = 'tool' AND tool_call_id = ?4
                   AND result_id IS NULL
                   AND EXISTS (SELECT 1 FROM turn_attempts a
                               JOIN turn_sessions s ON s.conversation_id = a.conversation_id
                               WHERE a.attempt_id = turn_events.attempt_id
                                 AND a.active = 1 AND s.suite_id = ?3)",
                params![target.attempt_id, execution_id, target.suite_id, call_id],
            )
            .map_err(database_error)?;
        Ok(count > 0)
    }

    /// The visible work process of a conversation's attempts, in arrival order.
    pub(super) fn events(
        &self,
        suite_id: &str,
        conversation_id: &str,
    ) -> Result<Vec<EventRow>, String> {
        let mut statement = self
            .connection
            .prepare(
                "SELECT e.attempt_id, e.seq, e.kind, e.text, e.prefix, e.tool_call_id, e.name,
                        e.execution_id, e.operation_id, e.outcome, e.error
                 FROM turn_events e
                 JOIN turn_attempts a ON a.attempt_id = e.attempt_id
                 JOIN turn_sessions s ON s.conversation_id = a.conversation_id
                 WHERE e.conversation_id = ?1 AND s.suite_id = ?2 AND e.hidden = 0
                 ORDER BY a.sequence, e.seq",
            )
            .map_err(database_error)?;
        let rows = statement
            .query_map(params![conversation_id, suite_id], read_event)
            .map_err(database_error)?;
        rows.collect::<Result<_, _>>().map_err(database_error)
    }

    /// The visible work process of the listed attempts, in arrival order.
    pub(super) fn events_of(
        &self,
        suite_id: &str,
        attempt_ids: &[&str],
    ) -> Result<Vec<EventRow>, String> {
        if attempt_ids.is_empty() {
            return Ok(Vec::new());
        }
        let placeholders = vec!["?"; attempt_ids.len()].join(", ");
        let mut statement = self
            .connection
            .prepare(&format!(
                "SELECT e.attempt_id, e.seq, e.kind, e.text, e.prefix, e.tool_call_id, e.name,
                        e.execution_id, e.operation_id, e.outcome, e.error
                 FROM turn_events e
                 JOIN turn_attempts a ON a.attempt_id = e.attempt_id
                 JOIN turn_sessions s ON s.conversation_id = a.conversation_id
                 WHERE e.attempt_id IN ({placeholders}) AND s.suite_id = ? AND e.hidden = 0
                 ORDER BY a.sequence, e.seq"
            ))
            .map_err(database_error)?;
        let mut parameters = attempt_ids
            .iter()
            .map(|id| id as &dyn rusqlite::ToSql)
            .collect::<Vec<_>>();
        parameters.push(&suite_id);
        let rows = statement
            .query_map(parameters.as_slice(), read_event)
            .map_err(database_error)?;
        rows.collect::<Result<_, _>>().map_err(database_error)
    }

    /// Settle an attempt a previous host left open. `leaf` is the newest Pi
    /// entry found for it, which can be later than the recorded cursor.
    pub(super) fn mark_recovered(
        &mut self,
        target: &TurnTarget,
        state: TurnState,
        detail: &str,
        leaf: Option<&str>,
        context_compaction: bool,
    ) -> Result<(), String> {
        let count = self.connection.execute(
            &format!(
                "UPDATE turn_attempts
                 SET state = ?4, detail = ?5, pi_leaf = COALESCE(?6, pi_leaf),
                     context_compaction = MAX(context_compaction, ?7), projection_pending = 1
                 WHERE conversation_id = ?1 AND attempt_id = ?2{ACTIVE_ATTEMPT}"
            ),
            params![target.conversation_id, target.attempt_id, target.suite_id, state_code(state), detail, leaf, context_compaction],
        ).map_err(database_error)?;
        if count != 1 {
            return Err("turn-state-write-conflict".into());
        }
        Ok(())
    }

    pub(super) fn set_projection_pending(
        &mut self,
        target: &TurnTarget,
        pending: bool,
    ) -> Result<(), String> {
        self.connection
            .execute(
                "UPDATE turn_attempts SET projection_pending = ?4
                 WHERE conversation_id = ?1 AND attempt_id = ?2
                   AND EXISTS (SELECT 1 FROM turn_sessions
                               WHERE conversation_id = ?1 AND suite_id = ?3)",
                params![
                    target.conversation_id,
                    target.attempt_id,
                    target.suite_id,
                    pending
                ],
            )
            .map_err(database_error)?;
        Ok(())
    }

    pub(super) fn set_state(
        &mut self,
        target: &TurnTarget,
        expected: TurnState,
        state: TurnState,
        detail: Option<&str>,
    ) -> Result<bool, String> {
        let count = self
            .connection
            .execute(
                "UPDATE turn_attempts SET state = ?1, detail = ?2
             WHERE conversation_id = ?3 AND attempt_id = ?4 AND state = ?5 AND active = 1
               AND EXISTS (SELECT 1 FROM turn_sessions
                           WHERE conversation_id = ?3 AND suite_id = ?6)",
                params![
                    state_code(state),
                    detail,
                    target.conversation_id,
                    target.attempt_id,
                    state_code(expected),
                    target.suite_id
                ],
            )
            .map_err(database_error)?;
        Ok(count == 1)
    }

    pub(super) fn set_task(&mut self, target: &TurnTarget, task_id: &str) -> Result<(), String> {
        let count = self
            .connection
            .execute(
                "UPDATE turn_attempts SET task_id = ?1
                 WHERE conversation_id = ?2 AND attempt_id = ?3 AND active = 1
                   AND (task_id IS NULL OR task_id = ?1)
                   AND EXISTS (SELECT 1 FROM turn_sessions
                               WHERE conversation_id = ?2 AND suite_id = ?4)",
                params![
                    task_id,
                    target.conversation_id,
                    target.attempt_id,
                    target.suite_id
                ],
            )
            .map_err(database_error)?;
        if count == 0 {
            return Err("Chat tool task is not bound to an active attempt".into());
        }
        Ok(())
    }

    pub(super) fn mark_deleting(
        &self,
        suite_id: &str,
        conversation_id: &str,
    ) -> Result<(), String> {
        let count = self.connection.execute(
            "UPDATE turn_sessions SET deleting = 1 WHERE suite_id = ?1 AND conversation_id = ?2
             AND NOT EXISTS (SELECT 1 FROM turn_attempts WHERE conversation_id = ?2 AND active = 1)",
            params![suite_id, conversation_id],
        ).map_err(database_error)?;
        if count != 1 {
            return Err("turn-delete-confirmation-required".into());
        }
        Ok(())
    }

    pub(super) fn pending_deletions(&self) -> Result<Vec<(String, String)>, String> {
        let mut statement = self
            .connection
            .prepare("SELECT suite_id, conversation_id FROM turn_sessions WHERE deleting = 1")
            .map_err(database_error)?;
        let rows = statement
            .query_map([], |row| Ok((row.get(0)?, row.get(1)?)))
            .map_err(database_error)?;
        rows.collect::<Result<_, _>>().map_err(database_error)
    }

    pub(super) fn delete(&mut self, suite_id: &str, conversation_id: &str) -> Result<bool, String> {
        let count = self.connection.execute(
            "DELETE FROM turn_sessions WHERE suite_id = ?1 AND conversation_id = ?2
             AND NOT EXISTS (SELECT 1 FROM turn_attempts WHERE conversation_id = ?2 AND active = 1)",
            params![suite_id, conversation_id],
        ).map_err(database_error)?;
        Ok(count == 1)
    }
}

/// The entry after the newest attempt that finished with a reply. Attempts
/// that failed or were stopped stay in the file, off the effective path.
fn effective_leaf(
    connection: &Connection,
    conversation_id: &str,
) -> Result<Option<String>, String> {
    connection
        .query_row(
            "SELECT pi_leaf FROM turn_attempts
             WHERE conversation_id = ?1 AND state = 'succeeded' AND pi_leaf IS NOT NULL
             ORDER BY sequence DESC LIMIT 1",
            [conversation_id],
            |row| row.get(0),
        )
        .optional()
        .map_err(database_error)
}

fn insert_user_message(
    connection: &Connection,
    input: &TurnSubmission,
    body: Option<&str>,
) -> Result<(String, String), String> {
    connection
        .query_row(
            "INSERT INTO turn_user_messages (conversation_id, message_id, body, created_at, attachments_json)
             VALUES (?1, 'user-' || lower(hex(randomblob(16))), ?2, ?3, ?4)
             RETURNING message_id, created_at",
            params![
                input.conversation_id,
                body,
                chat_timestamp(),
                attachments_json(&input.attachment_records)
            ],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .map_err(database_error)
}

fn add_missing_columns(transaction: &rusqlite::Transaction<'_>) -> Result<(), String> {
    for (table, definition) in COLUMNS {
        let name = definition.split_whitespace().next().unwrap_or_default();
        let present = {
            let mut statement = transaction
                .prepare(&format!("PRAGMA table_info({table})"))
                .map_err(database_error)?;
            let names = statement
                .query_map([], |row| row.get::<_, String>(1))
                .map_err(database_error)?;
            names
                .collect::<Result<Vec<_>, _>>()
                .map_err(database_error)?
        };
        if !present.iter().any(|column| column == name) {
            transaction
                .execute_batch(&format!("ALTER TABLE {table} ADD COLUMN {definition};"))
                .map_err(database_error)?;
        }
    }
    Ok(())
}

fn has_attachments(input: &TurnSubmission) -> bool {
    input.has_attachments || !input.attachment_records.is_empty()
}

fn attachments_json(records: &[HostedAttachmentRecord]) -> Option<String> {
    (!records.is_empty())
        .then(|| serde_json::to_string(records).ok())
        .flatten()
}

fn validate_payload(input: &TurnSubmission) -> Result<(), String> {
    let message = input.message.as_deref();
    let retry = input.retry_attempt_id.as_deref();
    let edit = input.edits_message_id.as_deref();
    let shape = match (message, retry, edit) {
        (Some(body), None, _) if body.len() <= MAX_USER_MESSAGE_BYTES => Ok(()),
        (Some(_), None, _) => Err("Chat user message exceeds 64 KiB"),
        (None, Some(attempt), None) if !attempt.trim().is_empty() => Ok(()),
        _ => Err("Supply a user message or an attempt to retry"),
    };
    shape?;
    if input.first_model_selection.is_some()
        && (retry.is_some() || edit.is_some() || input.companion.is_some())
    {
        return Err("invalid-first-model-selection".into());
    }
    crate::commands::chat_database::hosted::validate_hosted_attachments(
        &input.conversation_id,
        &input.attachment_records,
    )
}

fn replay_submission(
    connection: &Connection,
    input: &TurnSubmission,
) -> Result<Option<TurnSnapshot>, String> {
    let existing = connection.query_row(
        &format!("{SNAPSHOTS} WHERE s.suite_id = ?1 AND a.conversation_id = ?2 AND a.submission_id = ?3"),
        params![input.suite_id, input.conversation_id, input.submission_id],
        |row| Ok((read_snapshot(row)?, row.get::<_, Option<String>>(9)?)),
    ).optional().map_err(database_error)?;
    let Some((snapshot, original_retry)) = existing else {
        return Ok(None);
    };
    if input.retry_attempt_id != original_retry
        || input.first_model_selection != snapshot.first_model_selection
        || input.companion != snapshot.companion
        || input.edits_message_id != snapshot.edits_message_id
        || input
            .message
            .as_ref()
            .is_some_and(|body| *body != snapshot.message)
        || attachments_json(&input.attachment_records) != attachments_json(&snapshot.attachments)
    {
        return Err("Chat submission ID was already used with different input".into());
    }
    Ok(Some(snapshot))
}

fn get_snapshot(
    connection: &Connection,
    target: &TurnTarget,
) -> Result<Option<TurnSnapshot>, String> {
    connection
        .query_row(
            &format!("{SNAPSHOTS} WHERE s.suite_id = ?1 AND s.conversation_id = ?2 AND a.attempt_id = ?3"),
            params![target.suite_id, target.conversation_id, target.attempt_id],
            read_snapshot,
        )
        .optional()
        .map_err(database_error)
}

fn read_event(row: &Row<'_>) -> rusqlite::Result<EventRow> {
    let kind = match row.get::<_, String>(2)?.as_str() {
        "reply" => EventKind::Reply,
        "tool" => EventKind::Tool,
        _ => return Err(rusqlite::Error::InvalidQuery),
    };
    Ok(EventRow {
        attempt_id: row.get(0)?,
        seq: row.get(1)?,
        kind,
        text: row.get(3)?,
        prefix: row.get::<_, i64>(4)? as usize,
        tool_call_id: row.get(5)?,
        name: row.get(6)?,
        execution_id: row.get(7)?,
        operation_id: row.get(8)?,
        outcome: row.get(9)?,
        error: row.get::<_, i64>(10)? == 1,
    })
}

fn read_snapshot(row: &Row<'_>) -> rusqlite::Result<TurnSnapshot> {
    let attachments_json: Option<String> = row.get(18)?;
    let first_configuration_id: Option<String> = row.get(21)?;
    let first_model_id: Option<String> = row.get(22)?;
    Ok(TurnSnapshot {
        target: TurnTarget {
            suite_id: row.get(0)?,
            conversation_id: row.get(1)?,
            attempt_id: row.get(2)?,
        },
        pi_session_id: row.get(3)?,
        submission_id: row.get(4)?,
        message_id: row.get(5)?,
        message: row.get(6)?,
        state: match row.get_ref(7)?.as_str()? {
            "accepted" => TurnState::Accepted,
            "running" => TurnState::Running,
            "stopping" => TurnState::Stopping,
            "stop-failed" => TurnState::StopFailed,
            "succeeded" => TurnState::Succeeded,
            "cancelled" => TurnState::Cancelled,
            "failed" => TurnState::Failed,
            "interrupted" => TurnState::Interrupted,
            _ => return Err(rusqlite::Error::InvalidQuery),
        },
        detail: row.get(8)?,
        task_id: row.get(10)?,
        retry_of: row.get(9)?,
        created_at: row.get(12)?,
        user_created_at: row.get(17)?,
        attachments: match attachments_json {
            Some(json) => serde_json::from_str(&json).map_err(|_| rusqlite::Error::InvalidQuery)?,
            None => Vec::new(),
        },
        first_model_selection: first_configuration_id.zip(first_model_id)
            .map(|(configuration_id, model_id)| ChatModelSelection { configuration_id, model_id }),
        context_compaction: row.get::<_, i64>(23)? == 1,
        companion_day: row.get(24)?,
        companion: row
            .get::<_, Option<String>>(25)?
            .map(|json| serde_json::from_str(&json).map_err(|_| rusqlite::Error::InvalidQuery))
            .transpose()?,
        pi_session_file: row.get(11)?,
        pi_branch_from: row.get(13)?,
        pi_leaf: row.get(15)?,
        projection_pending: row.get::<_, i64>(16)? == 1,
        edits_message_id: row.get(19)?,
        fork_origins: row
            .get::<_, Option<String>>(20)?
            .map(|json| serde_json::from_str(&json).map_err(|_| rusqlite::Error::InvalidQuery))
            .transpose()?,
    })
}

fn state_code(state: TurnState) -> &'static str {
    match state {
        TurnState::Accepted => "accepted",
        TurnState::Running => "running",
        TurnState::Stopping => "stopping",
        TurnState::StopFailed => "stop-failed",
        TurnState::Succeeded => "succeeded",
        TurnState::Cancelled => "cancelled",
        TurnState::Failed => "failed",
        TurnState::Interrupted => "interrupted",
    }
}

fn database_error(error: rusqlite::Error) -> String {
    format!("Chat turn store: {error}")
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::commands::chat_database::hosted::HostedAttachmentRecord;

    fn submission(suite: &str, conversation: &str, id: &str, body: &str) -> TurnSubmission {
        TurnSubmission {
            suite_id: suite.into(),
            conversation_id: conversation.into(),
            submission_id: id.into(),
            message: Some(body.into()),
            retry_attempt_id: None,
            edits_message_id: None,
            has_attachments: false,
            attachment_records: Vec::new(),
            first_model_selection: None,
            companion: None,
        }
    }

    fn accepted(result: TurnAdmission) -> TurnSnapshot {
        let TurnAdmission::Accepted(snapshot) = result else {
            panic!("expected admission");
        };
        snapshot
    }

    fn counts(store: &TurnStore) -> (i64, i64, i64) {
        store
            .connection
            .query_row(
                "SELECT (SELECT count(*) FROM turn_sessions),
                    (SELECT count(*) FROM turn_user_messages),
                    (SELECT count(*) FROM turn_attempts)",
                [],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
            )
            .unwrap()
    }

    fn commit(id: &str, parent: Option<&str>, role: Option<&str>) -> TurnCommit {
        TurnCommit {
            file: "session-file.jsonl".into(),
            kind: if role.is_some() { "message" } else { "custom" }.into(),
            id: id.into(),
            parent_id: parent.map(str::to_owned),
            role: role.map(str::to_owned),
            custom_type: role
                .is_none()
                .then(|| super::super::pi_history::ATTEMPT_ENTRY.to_owned()),
            ..TurnCommit::default()
        }
    }

    /// Drive an attempt through the frames a finished turn reports, then
    /// settle it. Returns the entry the next attempt continues from.
    fn finish(store: &mut TurnStore, turn: &TurnSnapshot, suffix: &str) -> String {
        let (marker, user, reply) = (
            format!("marker-{suffix}"),
            format!("user-{suffix}"),
            format!("reply-{suffix}"),
        );
        for frame in [
            commit(&marker, turn.pi_branch_from.as_deref(), None),
            commit(&user, Some(&marker), Some("user")),
            commit(&reply, Some(&user), Some("assistant")),
        ] {
            store.record_commit(&turn.target, &frame).unwrap();
        }
        assert!(store
            .set_state(
                &turn.target,
                TurnState::Accepted,
                TurnState::Succeeded,
                None
            )
            .unwrap());
        reply
    }

    #[test]
    fn compaction_commit_advances_the_active_chain_and_is_durable_on_reopen() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("turns.sqlite");
        let mut store = TurnStore::open(&path).unwrap();
        let turn = accepted(store.admit(&submission("pet", "a", "send", "Question")).unwrap());
        let marker = commit("marker", None, None);
        store.record_commit(&turn.target, &marker).unwrap();
        store.record_commit(&turn.target, &commit("user", Some("marker"), Some("user"))).unwrap();
        store.record_commit(&turn.target, &TurnCommit {
            file: "session-file.jsonl".into(),
            kind: "compaction".into(),
            id: "compact1".into(),
            parent_id: Some("user".into()),
            ..TurnCommit::default()
        }).unwrap();
        assert!(store.get(&turn.target).unwrap().unwrap().context_compaction);
        store.record_commit(&turn.target, &commit("reply", Some("compact1"), Some("assistant"))).unwrap();
        drop(store);

        let reopened = TurnStore::open(&path).unwrap();
        let restored = reopened.get(&turn.target).unwrap().unwrap();
        assert!(restored.context_compaction);
        assert_eq!(restored.pi_leaf.as_deref(), Some("reply"));
    }

    #[test]
    fn aborted_admission_rolls_back_then_lost_receipt_reuses_committed_records() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("turns.sqlite");
        let mut store = TurnStore::open(&path).unwrap();
        let input = submission("suite", "A", "send", "A's saved body");
        let oversized = TurnSubmission {
            message: Some("界".repeat(MAX_USER_MESSAGE_BYTES / 3 + 1)),
            ..input.clone()
        };
        assert!(store.admit(&oversized).is_err());
        assert!(store.replay(&oversized).is_err());
        assert_eq!(counts(&store), (0, 0, 0));
        store
            .connection
            .execute_batch(
                "CREATE TEMP TRIGGER reject_attempt BEFORE INSERT ON turn_attempts
             BEGIN SELECT RAISE(ABORT, 'fixture write failure'); END;",
            )
            .unwrap();
        assert!(store.admit(&input).is_err());
        assert_eq!(counts(&store), (0, 0, 0));
        assert!(store.active(None).unwrap().is_empty());
        store
            .connection
            .execute_batch("DROP TRIGGER reject_attempt")
            .unwrap();

        let first = accepted(store.admit(&input).unwrap());
        assert_eq!(counts(&store), (1, 1, 1));
        assert!(!first.created_at.is_empty() && !first.user_created_at.is_empty());
        assert_eq!(store.replay(&input).unwrap().unwrap().target, first.target);
        let different_shape = TurnSubmission {
            message: None,
            retry_attempt_id: Some(first.target.attempt_id.clone()),
            ..input.clone()
        };
        assert!(store.replay(&different_shape).is_err());
        let mut other = submission("suite", "A", "other-send", "Keep this draft");
        assert!(matches!(
            store.admit(&other).unwrap(),
            TurnAdmission::Busy(turn) if turn.target.attempt_id == first.target.attempt_id
        ));
        other.submission_id = "send".into();
        assert!(store.admit(&other).is_err());
        assert_eq!(counts(&store), (1, 1, 1));

        drop(store);
        let mut reopened = TurnStore::open(&path).unwrap();
        // The previous host left the attempt open with nothing dispatched.
        let open = reopened.unfinished().unwrap();
        assert_eq!(open.len(), 1);
        assert_eq!(open[0].target, first.target);
        reopened
            .mark_recovered(&first.target, TurnState::Interrupted, "host-exited", None, false)
            .unwrap();
        assert!(reopened.active(None).unwrap().is_empty());
        let owed = reopened.unfinished().unwrap();
        assert_eq!(owed.len(), 1);
        assert!(owed[0].projection_pending);
        let TurnAdmission::Replay(replay) = reopened.admit(&input).unwrap() else {
            panic!("expected replay");
        };
        assert_eq!(replay.target.attempt_id, first.target.attempt_id);
        assert_eq!(replay.message_id, first.message_id);
        assert_eq!(replay.pi_session_id, first.pi_session_id);
        assert_eq!(replay.state, TurnState::Interrupted);
        assert!(replay.projection_pending);
        assert_eq!(counts(&reopened), (1, 1, 1));
        assert!(reopened.active(None).unwrap().is_empty());
        reopened
            .set_projection_pending(&first.target, false)
            .unwrap();
        assert!(reopened.pending_projection(None, None).unwrap().is_empty());
    }

    #[test]
    fn attachment_only_submission_requires_attachments_for_new_attempts() {
        let directory = tempfile::tempdir().unwrap();
        let mut store = TurnStore::open(&directory.path().join("turns.sqlite")).unwrap();
        let mut input = submission("suite", "A", "send", " \n\t");
        assert!(store.replay(&input).unwrap().is_none());
        assert!(store.admit(&input).is_err());
        assert_eq!(counts(&store), (0, 0, 0));

        input.has_attachments = true;
        let first = accepted(store.admit(&input).unwrap());
        assert_eq!(first.message, " \n\t");
        input.has_attachments = false;
        assert_eq!(store.replay(&input).unwrap().unwrap().target, first.target);
        assert!(matches!(
            store.admit(&input).unwrap(),
            TurnAdmission::Replay(_)
        ));
        store
            .set_state(&first.target, TurnState::Accepted, TurnState::Failed, None)
            .unwrap();

        let mut retry = TurnSubmission {
            submission_id: "retry".into(),
            message: None,
            retry_attempt_id: Some(first.target.attempt_id.clone()),
            ..input
        };
        assert!(store.admit(&retry).is_err());
        assert_eq!(counts(&store), (1, 1, 1));
        retry.has_attachments = true;
        let next = accepted(store.admit(&retry).unwrap());
        assert_eq!(next.message_id, first.message_id);
        assert_eq!(next.message, first.message);
        assert_eq!(counts(&store), (1, 1, 2));
        retry.has_attachments = false;
        assert_eq!(store.replay(&retry).unwrap().unwrap().target, next.target);
    }

    fn attachment(id: &str) -> HostedAttachmentRecord {
        HostedAttachmentRecord {
            id: id.into(),
            kind: "image".into(),
            media_type: "image/png".into(),
            display_name: format!("{id}.png"),
            size_bytes: 68,
            width: Some(1),
            height: Some(1),
            storage_ref: format!("chat/attachments/A/{id}.png"),
        }
    }

    #[test]
    fn attachment_records_are_checked_before_admission_and_kept_with_the_message() {
        let directory = tempfile::tempdir().unwrap();
        let mut store = TurnStore::open(&directory.path().join("turns.sqlite")).unwrap();
        let mut input = submission("suite", "A", "send", "");
        // Another conversation's file, a foreign kind and a duplicate id are refused
        // before anything is written.
        input.attachment_records = vec![HostedAttachmentRecord {
            storage_ref: "chat/attachments/B/one.png".into(),
            ..attachment("one")
        }];
        assert!(store.admit(&input).is_err());
        input.attachment_records = vec![HostedAttachmentRecord {
            kind: "file".into(),
            ..attachment("one")
        }];
        assert!(store.admit(&input).is_err());
        input.attachment_records = vec![attachment("one"), attachment("one")];
        assert!(store.admit(&input).is_err());
        input.attachment_records = (1..=5).map(|_| attachment("one")).collect();
        assert!(store.admit(&input).is_err());
        assert_eq!(counts(&store), (0, 0, 0));

        input.attachment_records = vec![attachment("one")];
        let first = accepted(store.admit(&input).unwrap());
        assert_eq!(first.attachments, input.attachment_records);
        // The same submission id with other attachments is not a replay.
        let mut other = input.clone();
        other.attachment_records = vec![attachment("two")];
        assert!(store.replay(&other).is_err());
        other.attachment_records.clear();
        assert!(store.replay(&other).is_err());
        assert_eq!(store.replay(&input).unwrap().unwrap().target, first.target);
    }

    #[test]
    fn retry_reuses_message_and_binding_and_keeps_alternate_conversation_independent() {
        let directory = tempfile::tempdir().unwrap();
        let mut store = TurnStore::open(&directory.path().join("turns.sqlite")).unwrap();
        let input = submission("suite", "A", "send-a", "A's body");
        let first = accepted(store.admit(&input).unwrap());
        let other = accepted(
            store
                .admit(&submission("suite", "B", "send-b", "B's body"))
                .unwrap(),
        );
        assert_ne!(other.pi_session_id, first.pi_session_id);
        store.set_task(&first.target, "task-a").unwrap();
        store.set_task(&first.target, "task-a").unwrap();
        assert!(store.set_task(&first.target, "replacement").is_err());
        assert!(store.set_task(&other.target, "task-a").is_err());
        store.set_task(&other.target, "task-b").unwrap();
        assert_eq!(store.active(Some("suite")).unwrap().len(), 2);
        assert!(!store.delete("suite", "A").unwrap());
        assert!(store
            .admit(&submission("other-suite", "A", "send-c", "C's body"))
            .is_err());
        assert!(store
            .set_state(
                &first.target,
                TurnState::Accepted,
                TurnState::Failed,
                Some("launch-failed")
            )
            .unwrap());

        let retry = TurnSubmission {
            submission_id: "retry-a".into(),
            message: None,
            retry_attempt_id: Some(first.target.attempt_id.clone()),
            ..input
        };
        let next = accepted(store.admit(&retry).unwrap());
        assert_eq!(next.message_id, first.message_id);
        assert_eq!(next.pi_session_id, first.pi_session_id);
        assert_eq!(
            next.retry_of.as_deref(),
            Some(first.target.attempt_id.as_str())
        );
        assert_eq!(next.pi_branch_from, first.pi_branch_from);
        assert_ne!(next.target.attempt_id, first.target.attempt_id);
        assert!(next.task_id.is_none());
        assert_eq!(
            store
                .get(&first.target)
                .unwrap()
                .unwrap()
                .task_id
                .as_deref(),
            Some("task-a"),
        );
        assert_eq!(counts(&store), (2, 2, 3));
        assert!(matches!(
            store.admit(&retry).unwrap(),
            TurnAdmission::Replay(turn) if turn.target.attempt_id == next.target.attempt_id
        ));
        assert!(!store
            .set_state(
                &first.target,
                TurnState::Accepted,
                TurnState::Cancelled,
                None
            )
            .unwrap());
        assert!(store
            .set_state(
                &next.target,
                TurnState::Accepted,
                TurnState::Cancelled,
                None
            )
            .unwrap());
        assert!(store.delete("suite", "A").unwrap());
        assert!(store.conversation("suite", "A").unwrap().is_empty());
        assert_eq!(
            store.get(&other.target).unwrap().unwrap().state,
            TurnState::Accepted
        );
        assert_eq!(counts(&store), (1, 1, 1));
    }

    #[test]
    fn second_host_cannot_recover_the_live_hosts_attempt() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("turns.sqlite");
        let mut store = TurnStore::open(&path).unwrap();
        let turn = accepted(
            store
                .admit(&submission("suite", "A", "send-a", "body"))
                .unwrap(),
        );
        store.set_task(&turn.target, "task-a").unwrap();
        assert!(TurnStore::open(&path).is_err());
        assert_eq!(
            store.get(&turn.target).unwrap().unwrap().state,
            TurnState::Accepted
        );

        drop(store);
        let mut reopened = TurnStore::open(&path).unwrap();
        // The lock still holds when schema initialization visits an existing database.
        assert!(TurnStore::open(&path).is_err());
        reopened
            .mark_recovered(&turn.target, TurnState::Interrupted, "host-exited", None, false)
            .unwrap();
        let interrupted = reopened.get(&turn.target).unwrap().unwrap();
        assert_eq!(interrupted.state, TurnState::Interrupted);
        assert_eq!(interrupted.detail.as_deref(), Some("host-exited"));
        assert_eq!(interrupted.task_id.as_deref(), Some("task-a"));
        assert!(interrupted.projection_pending);
    }

    #[test]
    fn store_from_before_sessions_keeps_its_attempts_and_gains_recovery_columns() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("turns.sqlite");
        let before = Connection::open(&path).unwrap();
        before.execute_batch(SCHEMA).unwrap();
        for sql in [
            "INSERT INTO turn_sessions (conversation_id, suite_id, pi_session_id)
             VALUES ('a', 'pet', 'session-old')",
            "INSERT INTO turn_user_messages (conversation_id, message_id, body)
             VALUES ('a', 'user-old', 'Earlier body')",
            "INSERT INTO turn_attempts (conversation_id, attempt_id, message_id, submission_id, state)
             VALUES ('a', 'turn-old', 'user-old', 'send-old', 'interrupted')",
        ] {
            before.execute(sql, []).unwrap();
        }
        drop(before);

        let mut store = TurnStore::open(&path).unwrap();
        let old = store.conversation("pet", "a").unwrap().remove(0);
        assert_eq!(old.state, TurnState::Interrupted);
        assert_eq!(old.message, "Earlier body");
        assert_eq!(
            (old.created_at.as_str(), old.user_created_at.as_str()),
            ("", "")
        );
        assert_eq!(old.pi_session_file, None);
        assert_eq!(old.pi_branch_from, None);
        assert!(!old.projection_pending);
        let next = accepted(
            store
                .admit(&submission("pet", "a", "send-next", "Continue"))
                .unwrap(),
        );
        // Nothing was ever committed for a conversation hosted before sessions existed.
        assert_eq!(next.pi_branch_from, None);
        assert_eq!(store.conversation("pet", "a").unwrap().len(), 2);
        drop(store);

        // Opening again finds the columns present and leaves the records alone.
        let reopened = TurnStore::open(&path).unwrap();
        assert_eq!(reopened.conversation("pet", "a").unwrap().len(), 2);
        let columns: i64 = reopened
            .connection
            .query_row(
                "SELECT count(*) FROM pragma_table_info('turn_attempts')
                 WHERE name IN ('created_at', 'pi_branch_from', 'pi_marker', 'pi_leaf',
                                'projection_pending', 'edits_message_id')",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(columns, 6);
        let bound: i64 = reopened
            .connection
            .query_row(
                "SELECT count(*) FROM pragma_table_info('turn_sessions') WHERE name = 'pi_session_file'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(bound, 1);
    }

    #[test]
    fn commits_follow_one_chain_and_bind_the_session_file() {
        let directory = tempfile::tempdir().unwrap();
        let mut store = TurnStore::open(&directory.path().join("turns.sqlite")).unwrap();
        let turn = accepted(
            store
                .admit(&submission("pet", "a", "send", "body"))
                .unwrap(),
        );
        assert_eq!(turn.pi_session_file, None);
        // A message cannot arrive before the attempt's marker.
        assert_eq!(
            store
                .record_commit(&turn.target, &commit("user", None, Some("user")))
                .unwrap_err(),
            "pi-session-chain-broken"
        );
        store
            .record_commit(&turn.target, &commit("marker", None, None))
            .unwrap();
        let bound = store.get(&turn.target).unwrap().unwrap();
        assert_eq!(bound.pi_session_file.as_deref(), Some("session-file.jsonl"));
        // A second marker is not part of the attempt.
        assert_eq!(
            store
                .record_commit(&turn.target, &commit("marker-2", None, None))
                .unwrap_err(),
            "pi-session-chain-broken"
        );
        store
            .record_commit(&turn.target, &commit("user", Some("marker"), Some("user")))
            .unwrap();
        // Frames must continue the chain and name the bound file.
        assert_eq!(
            store
                .record_commit(
                    &turn.target,
                    &commit("reply", Some("marker"), Some("assistant"))
                )
                .unwrap_err(),
            "pi-session-chain-broken"
        );
        assert_eq!(
            store
                .record_commit(
                    &turn.target,
                    &TurnCommit {
                        file: "other-file.jsonl".into(),
                        ..commit("reply", Some("user"), Some("assistant"))
                    }
                )
                .unwrap_err(),
            "pi-session-file-conflict"
        );
        store
            .record_commit(
                &turn.target,
                &commit("reply", Some("user"), Some("assistant")),
            )
            .unwrap();
        assert_eq!(
            store.get(&turn.target).unwrap().unwrap().pi_leaf.as_deref(),
            Some("reply")
        );
        // Another attempt cannot continue this chain.
        let other = accepted(
            store
                .admit(&submission("pet", "b", "send", "body"))
                .unwrap(),
        );
        assert_eq!(
            store
                .record_commit(&other.target, &commit("stray", Some("reply"), Some("user")))
                .unwrap_err(),
            "pi-session-chain-broken"
        );
        // Nothing is recorded once the attempt has settled.
        assert!(store
            .set_state(
                &turn.target,
                TurnState::Accepted,
                TurnState::Succeeded,
                None
            )
            .unwrap());
        assert_eq!(
            store
                .record_commit(&turn.target, &commit("late", Some("reply"), Some("user")))
                .unwrap_err(),
            "turn-not-running"
        );
    }

    #[test]
    fn retry_continues_from_the_original_boundary_and_only_replaces_the_latest_attempt() {
        let directory = tempfile::tempdir().unwrap();
        let mut store = TurnStore::open(&directory.path().join("turns.sqlite")).unwrap();
        let first = accepted(
            store
                .admit(&submission("pet", "a", "one", "First"))
                .unwrap(),
        );
        let first_leaf = finish(&mut store, &first, "1");

        let second = accepted(
            store
                .admit(&submission("pet", "a", "two", "Second"))
                .unwrap(),
        );
        assert_eq!(second.pi_branch_from.as_deref(), Some(first_leaf.as_str()));
        // The second turn stops after its message reached the file.
        store
            .record_commit(&second.target, &commit("marker-2", Some(&first_leaf), None))
            .unwrap();
        store
            .record_commit(
                &second.target,
                &commit("user-2", Some("marker-2"), Some("user")),
            )
            .unwrap();
        assert!(store
            .set_state(
                &second.target,
                TurnState::Accepted,
                TurnState::Interrupted,
                Some("host-exited")
            )
            .unwrap());

        let retry = accepted(
            store
                .admit(&TurnSubmission {
                    submission_id: "retry".into(),
                    message: None,
                    retry_attempt_id: Some(second.target.attempt_id.clone()),
                    ..submission("pet", "a", "retry", "Second")
                })
                .unwrap(),
        );
        assert_eq!(retry.message_id, second.message_id);
        assert_eq!(retry.message, "Second");
        assert_ne!(retry.target.attempt_id, second.target.attempt_id);
        assert_eq!(
            retry.retry_of.as_deref(),
            Some(second.target.attempt_id.as_str())
        );
        // The retry starts where the stopped attempt started, not after its half segment.
        assert_eq!(retry.pi_branch_from.as_deref(), Some(first_leaf.as_str()));
        store
            .record_commit(&retry.target, &commit("marker-3", Some(&first_leaf), None))
            .unwrap();
        assert!(store
            .set_state(
                &retry.target,
                TurnState::Accepted,
                TurnState::Cancelled,
                None
            )
            .unwrap());

        // A retry can only replace the newest attempt of the conversation.
        let again = TurnSubmission {
            submission_id: "again".into(),
            message: None,
            retry_attempt_id: Some(second.target.attempt_id.clone()),
            ..submission("pet", "a", "again", "Second")
        };
        assert_eq!(
            store.admit(&again).unwrap_err(),
            "Only the latest chat attempt can be retried"
        );
        // A finished attempt with a newer attempt keeps its place on the path.
        let earlier = TurnSubmission {
            submission_id: "earlier".into(),
            message: None,
            retry_attempt_id: Some(first.target.attempt_id.clone()),
            ..submission("pet", "a", "earlier", "First")
        };
        assert_eq!(
            store.admit(&earlier).unwrap_err(),
            "Only the latest chat attempt can be retried"
        );
        // The failed turn stays on record and off the path the next message continues.
        assert_eq!(store.conversation("pet", "a").unwrap().len(), 3);
        let next = accepted(
            store
                .admit(&submission("pet", "a", "three", "Third"))
                .unwrap(),
        );
        assert_eq!(next.pi_branch_from.as_deref(), Some(first_leaf.as_str()));
    }

    #[test]
    fn regenerating_the_latest_success_preserves_the_original_user_and_branches() {
        let directory = tempfile::tempdir().unwrap();
        let mut store = TurnStore::open(&directory.path().join("turns.sqlite")).unwrap();
        let first = accepted(
            store
                .admit(&submission("pet", "a", "one", "First"))
                .unwrap(),
        );
        let first_leaf = finish(&mut store, &first, "1");
        let second = accepted(
            store
                .admit(&submission("pet", "a", "two", "Second"))
                .unwrap(),
        );
        let second_leaf = finish(&mut store, &second, "2");
        let regen = accepted(
            store
                .admit(&TurnSubmission {
                    message: None,
                    retry_attempt_id: Some(second.target.attempt_id.clone()),
                    ..submission("pet", "a", "regenerate", "Second")
                })
                .unwrap(),
        );
        assert_eq!(regen.message_id, second.message_id);
        assert_eq!(regen.pi_branch_from.as_deref(), Some(first_leaf.as_str()));
        assert_ne!(regen.pi_branch_from.as_deref(), Some(second_leaf.as_str()));
        let regen_leaf = finish(&mut store, &regen, "3");
        let next = accepted(
            store
                .admit(&submission("pet", "a", "next", "Next"))
                .unwrap(),
        );
        assert_eq!(next.pi_branch_from.as_deref(), Some(regen_leaf.as_str()));
    }

    #[test]
    fn editing_an_earlier_message_reopens_where_that_message_started() {
        let directory = tempfile::tempdir().unwrap();
        let mut store = TurnStore::open(&directory.path().join("turns.sqlite")).unwrap();
        let first = accepted(
            store
                .admit(&submission("pet", "a", "one", "First"))
                .unwrap(),
        );
        let first_leaf = finish(&mut store, &first, "1");
        let second = accepted(
            store
                .admit(&submission("pet", "a", "two", "Second"))
                .unwrap(),
        );
        let second_leaf = finish(&mut store, &second, "2");

        let edit = TurnSubmission {
            edits_message_id: Some(second.message_id.clone()),
            ..submission("pet", "a", "edit", "Second, corrected")
        };
        let edited = accepted(store.admit(&edit).unwrap());
        // A new message row: the replaced message and its reply stay on record.
        assert_ne!(edited.message_id, second.message_id);
        assert_eq!(edited.message, "Second, corrected");
        assert_eq!(
            edited.edits_message_id.as_deref(),
            Some(second.message_id.as_str())
        );
        assert_eq!(edited.pi_branch_from.as_deref(), Some(first_leaf.as_str()));
        assert!(edited.retry_of.is_none());
        let edited_leaf = finish(&mut store, &edited, "e");
        let next = accepted(
            store
                .admit(&submission("pet", "a", "three", "Third"))
                .unwrap(),
        );
        assert_eq!(next.pi_branch_from.as_deref(), Some(edited_leaf.as_str()));
        assert_ne!(next.pi_branch_from.as_deref(), Some(second_leaf.as_str()));
        finish(&mut store, &next, "3");

        // The first message starts at the root, and an unknown message is refused.
        let head = accepted(
            store
                .admit(&TurnSubmission {
                    edits_message_id: Some(first.message_id.clone()),
                    ..submission("pet", "a", "edit-head", "First, corrected")
                })
                .unwrap(),
        );
        assert_eq!(head.pi_branch_from, None);
        assert!(store
            .set_state(
                &head.target,
                TurnState::Accepted,
                TurnState::Cancelled,
                None
            )
            .unwrap());
        assert_eq!(
            store
                .admit(&TurnSubmission {
                    edits_message_id: Some("user-missing".into()),
                    ..submission("pet", "a", "edit-missing", "Nothing")
                })
                .unwrap_err(),
            "Chat edit target was not found"
        );
        let mut both = submission("pet", "a", "both", "Ambiguous");
        both.retry_attempt_id = Some(first.target.attempt_id.clone());
        both.edits_message_id = Some(first.message_id.clone());
        assert!(store.admit(&both).is_err());
        assert_eq!(store.conversation("pet", "a").unwrap().len(), 5);
    }
}
