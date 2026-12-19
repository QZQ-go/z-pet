use super::*;
use crate::commands::chat_turns::fork::{CopiedTurn, ForkIntent, ForkPhase, WorkerCursor};

pub(super) const SCHEMA: &str = "
CREATE TABLE IF NOT EXISTS hosted_forks (
    request_id TEXT PRIMARY KEY NOT NULL,
    intent_json TEXT NOT NULL,
    phase INTEGER NOT NULL DEFAULT 0 CHECK (phase IN (0, 1, 2))
);
";

fn read_intent(row: &Row<'_>) -> rusqlite::Result<(ForkIntent, ForkPhase)> {
    let json: String = row.get(0)?;
    let intent = serde_json::from_str(&json).map_err(|_| rusqlite::Error::InvalidQuery)?;
    let phase = match row.get::<_, i64>(1)? {
        0 => ForkPhase::Prepared,
        1 => ForkPhase::Bound,
        2 => ForkPhase::Complete,
        _ => return Err(rusqlite::Error::InvalidQuery),
    };
    Ok((intent, phase))
}

impl TurnStore {
    pub(in crate::commands::chat_turns) fn fork_identity(&self) -> Result<String, String> {
        self.connection
            .query_row("SELECT lower(hex(randomblob(16)))", [], |row| row.get(0))
            .map_err(database_error)
    }

    pub(in crate::commands::chat_turns) fn fork_intent(
        &self,
        request_id: &str,
    ) -> Result<Option<(ForkIntent, ForkPhase)>, String> {
        self.connection
            .query_row(
                "SELECT intent_json, phase FROM hosted_forks WHERE request_id = ?1",
                [request_id],
                read_intent,
            )
            .optional()
            .map_err(database_error)
    }

    pub(in crate::commands::chat_turns) fn pending_forks(
        &self,
    ) -> Result<Vec<(ForkIntent, ForkPhase)>, String> {
        let mut statement = self
            .connection
            .prepare("SELECT intent_json, phase FROM hosted_forks WHERE phase < 2")
            .map_err(database_error)?;
        let rows = statement
            .query_map([], read_intent)
            .map_err(database_error)?;
        rows.collect::<Result<_, _>>().map_err(database_error)
    }

    pub(in crate::commands::chat_turns) fn prepare_fork(
        &self,
        intent: &ForkIntent,
    ) -> Result<(), String> {
        self.connection
            .execute(
                "INSERT INTO hosted_forks (request_id, intent_json) VALUES (?1, ?2)",
                params![
                    intent.request.request_id,
                    serde_json::to_string(intent).map_err(|error| error.to_string())?
                ],
            )
            .map_err(database_error)?;
        Ok(())
    }

    pub(in crate::commands::chat_turns) fn bind_fork(
        &mut self,
        intent: &ForkIntent,
        file: &str,
        copies: &[CopiedTurn],
        cursors: &[WorkerCursor],
    ) -> Result<(), String> {
        let transaction = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(database_error)?;
        let session = &intent.session;
        transaction.execute(
            "INSERT INTO turn_sessions (conversation_id, suite_id, pi_session_id, pi_session_file)
             VALUES (?1, ?2, ?3, ?4)",
            params![session.id, session.suite_id, intent.pi_id, file],
        ).map_err(database_error)?;
        for (copy, cursor) in copies.iter().zip(cursors) {
            transaction.execute(
                "INSERT INTO turn_user_messages (conversation_id, message_id, body, created_at, attachments_json)
                 VALUES (?1, ?2, ?3, ?4, ?5)",
                params![session.id, copy.mapping.message_id, copy.source.message, copy.source.user_created_at,
                    serde_json::to_string(&copy.attachments).map_err(|error| error.to_string())?],
            ).map_err(database_error)?;
            transaction.execute(
                "INSERT INTO turn_attempts (conversation_id, attempt_id, message_id, submission_id,
                    state, created_at, pi_branch_from, pi_marker, pi_leaf, fork_origins_json)
                 VALUES (?1, ?2, ?3, ?4, 'succeeded', ?5, ?6, ?7, ?8, ?9)",
                params![session.id, copy.mapping.attempt_id, copy.mapping.message_id,
                    copy.mapping.submission_id, copy.source.created_at, cursor.branch_from,
                    cursor.marker, cursor.leaf,
                    serde_json::to_string(&copy.origins).map_err(|error| error.to_string())?],
            ).map_err(database_error)?;
            // The fork shows the work process of each copied attempt as it
            // arrived. Operation ids still answer within the source task.
            transaction.execute(
                "INSERT INTO turn_events (attempt_id, seq, conversation_id, kind, text, prefix,
                    tool_call_id, name, execution_id, operation_id, outcome, error, hidden)
                 SELECT ?2, e.seq, ?1, e.kind, e.text, e.prefix,
                    e.tool_call_id, e.name, e.execution_id, e.operation_id, e.outcome, e.error,
                    e.hidden
                 FROM turn_events e WHERE e.attempt_id = ?3 ORDER BY e.seq",
                params![session.id, copy.mapping.attempt_id, copy.source.target.attempt_id],
            ).map_err(database_error)?;
            transaction.execute(
                "UPDATE turn_attempts SET event_seq =
                     (SELECT event_seq FROM turn_attempts WHERE attempt_id = ?1)
                 WHERE attempt_id = ?2",
                params![copy.source.target.attempt_id, copy.mapping.attempt_id],
            ).map_err(database_error)?;
        }
        set_phase(&transaction, intent, 0, 1)?;
        crate::commands::chat_turns::fork::crash_at("host-transaction");
        transaction.commit().map_err(database_error)
    }

    pub(in crate::commands::chat_turns) fn complete_fork(
        &self,
        intent: &ForkIntent,
    ) -> Result<(), String> {
        set_phase(&self.connection, intent, 1, 2)
    }
}

fn set_phase(
    connection: &Connection,
    intent: &ForkIntent,
    old: i64,
    new: i64,
) -> Result<(), String> {
    let updated = connection
        .execute(
            "UPDATE hosted_forks SET phase = ?3 WHERE request_id = ?1 AND phase = ?2",
            params![intent.request.request_id, old, new],
        )
        .map_err(database_error)?;
    if updated != 1 {
        return Err("hosted-fork-phase-conflict".into());
    }
    Ok(())
}
